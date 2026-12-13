// Reads RSS 2.0, RSS 1.0 (RDF) and Atom documents, including YouTube's Atom
// feeds and Google News RSS, into plain entries:
//   { title, url, date, summary, image, author, publisher }
import { XMLParser } from 'fast-xml-parser';
import { stripHtml, toIsoDate, isHttpUrl } from './text.js';

const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '@_',
  textNodeName: '#text',
  cdataPropName: false,
  processEntities: true,
  htmlEntities: true,
  trimValues: true,
  parseTagValue: false,
  removeNSPrefix: false,
});

const list = (v) => (v == null ? [] : Array.isArray(v) ? v : [v]);

function text(v) {
  if (v == null) return '';
  if (typeof v === 'string' || typeof v === 'number') return String(v);
  if (Array.isArray(v)) return text(v[0]);
  if (typeof v === 'object') return text(v['#text'] ?? '');
  return '';
}

export function parseFeed(xml) {
  const doc = parser.parse(xml);
  if (doc.rss) return parseRss(list(doc.rss.channel)[0] || {});
  if (doc['rdf:RDF']) return parseRdf(doc['rdf:RDF']);
  if (doc.feed) return parseAtom(doc.feed);
  throw new Error('not an RSS or Atom feed');
}

function pickImage(node) {
  const media = node['media:group'] || node;
  for (const t of list(media['media:thumbnail'])) if (isHttpUrl(t?.['@_url'])) return t['@_url'];
  for (const c of list(media['media:content'])) {
    const url = c?.['@_url'];
    const type = c?.['@_type'] || '';
    const medium = c?.['@_medium'] || '';
    if (isHttpUrl(url) && (medium === 'image' || type.startsWith('image/') || /\.(jpe?g|png|webp|gif)(\?|$)/i.test(url))) return url;
  }
  for (const e of list(node.enclosure)) {
    if (isHttpUrl(e?.['@_url']) && String(e['@_type'] || '').startsWith('image/')) return e['@_url'];
  }
  return null;
}

function parseRss(channel) {
  return list(channel.item).map((it) => {
    const source = it.source;
    return {
      title: stripHtml(text(it.title)),
      url: text(it.link) || (typeof it.guid === 'object' && it.guid['@_isPermaLink'] !== 'false' ? text(it.guid) : ''),
      date: toIsoDate(text(it.pubDate) || text(it['dc:date']) || text(it.updated)),
      summary: stripHtml(text(it.description) || text(it['content:encoded'])),
      image: pickImage(it),
      author: stripHtml(text(it['dc:creator']) || text(it.author)),
      publisher: source ? stripHtml(text(source)) : '',
    };
  });
}

function parseRdf(rdf) {
  return list(rdf.item).map((it) => ({
    title: stripHtml(text(it.title)),
    url: text(it.link) || it['@_rdf:about'] || '',
    date: toIsoDate(text(it['dc:date'])),
    summary: stripHtml(text(it.description)),
    image: null,
    author: stripHtml(text(it['dc:creator'])),
    publisher: '',
  }));
}

function atomLink(entry) {
  const links = list(entry.link);
  const alt = links.find((l) => typeof l === 'object' && (!l['@_rel'] || l['@_rel'] === 'alternate'));
  if (alt) return alt['@_href'];
  const first = links[0];
  return typeof first === 'object' ? first['@_href'] : text(first);
}

function parseAtom(feed) {
  return list(feed.entry).map((e) => {
    const group = e['media:group'] || {};
    const summary = text(e.summary) || text(group['media:description']) || text(e.content);
    return {
      title: stripHtml(text(e.title)),
      url: atomLink(e) || '',
      date: toIsoDate(text(e.published) || text(e.updated)),
      summary: stripHtml(summary),
      image: pickImage(e),
      author: stripHtml(list(e.author).map((a) => text(a?.name)).filter(Boolean).join(', ')),
      publisher: '',
    };
  });
}
