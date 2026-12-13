// Text and URL helpers shared by the parsers, the tagger and deduplication.

const NAMED_ENTITIES = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ',
  hellip: '…', mdash: '—', ndash: '–', lsquo: '‘', rsquo: '’',
  ldquo: '“', rdquo: '”', laquo: '«', raquo: '»', eacute: 'é',
  egrave: 'è', agrave: 'à', ccedil: 'ç', ecirc: 'ê', ocirc: 'ô',
  copy: '©', reg: '®', trade: '™', middot: '·', bull: '•',
};

export function decodeEntities(s) {
  return String(s).replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) => {
    if (e[0] === '#') {
      const code = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      try { return String.fromCodePoint(code); } catch { return m; }
    }
    return NAMED_ENTITIES[e.toLowerCase()] ?? m;
  });
}

// Turns an HTML fragment into one line of plain text.
export function stripHtml(html) {
  if (html == null) return '';
  let s = String(html);
  // Some feeds escape their HTML twice; decode once so the tags can be removed.
  if (/&lt;\/?[a-z]/i.test(s)) s = decodeEntities(s);
  s = s
    .replace(/<(script|style)[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<br\s*\/?>|<\/(p|div|li|h\d)>/gi, ' ')
    .replace(/<[^>]+>/g, ' ');
  return decodeEntities(s).replace(/\s+/g, ' ').trim();
}

export function truncate(s, max) {
  if (!s || s.length <= max) return s || '';
  const cut = s.slice(0, max);
  const space = cut.lastIndexOf(' ');
  return (space > max * 0.6 ? cut.slice(0, space) : cut).replace(/[\s,.;:–—-]+$/, '') + '…';
}

// Lower case, accents removed: "Santé" -> "sante".
export function fold(s) {
  return String(s).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
}

// Used to spot the same story published under several links.
export function titleKey(title) {
  return fold(title).replace(/[^a-z0-9]+/g, ' ').trim();
}

const TRACKING_PARAMS = /^(utm_|fbclid$|gclid$|mc_cid$|mc_eid$|ref$|ref_src$|cmpid$|ocid$|oc$|feature$)/i;

// Canonical form of a URL, so that http/https, www., trailing slashes and
// tracking parameters do not make one article look like two.
export function urlKey(url) {
  try {
    const u = new URL(url);
    const params = [...u.searchParams.keys()];
    for (const p of params) if (TRACKING_PARAMS.test(p)) u.searchParams.delete(p);
    u.searchParams.sort();
    const host = u.hostname.replace(/^www\./, '').toLowerCase();
    const path = u.pathname.replace(/\/+$/, '');
    const query = u.searchParams.toString();
    return host + path + (query ? '?' + query : '');
  } catch {
    return String(url).trim().toLowerCase();
  }
}

// Short stable id (FNV-1a, base 36).
export function hashId(s) {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(36);
}

export function isHttpUrl(s) {
  try {
    const u = new URL(s);
    return u.protocol === 'https:' || u.protocol === 'http:';
  } catch {
    return false;
  }
}

export function toIsoDate(value) {
  if (!value) return null;
  const d = new Date(typeof value === 'string' ? value.trim() : value);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}
