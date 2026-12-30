// Word cloud of what is trending in the items' titles.
//
// extractTerms() picks the most frequent words and two-word phrases in
// recent titles, leaving out common words and the topic names themselves
// ("digital", "health", "AI"…), and gives each term the topic it appears in
// most. layout() places the terms on a spiral, largest first.
// Loaded in the page as window.PulseCloud; tests load it with node:vm.
(function (root) {
  'use strict';

  const fold = (s) => String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

  // Common words (English and French), words common to all news, and the
  // words of the topic names.
  const STOP = new Set(`
    a about above after again against all also am an and any are as at be because been before being below between both
    but by can could did do does doing down during each few for from further had has have having he her here hers him his
    how i if in into is it its itself just me more most my no nor not now of off on once only or other our out over own
    same she should so some such than that the their them then there these they this those through to too under until up
    very was we were what when where which while who whom why will with would you your yours via vs amid across within
    without into onto upon per get gets got make makes made take takes new news says said say report reports reported
    first last next one two three year years day days week weeks month months today time times way ways us
    here's what's how's it's here’s what’s it’s don't can't won't don’t can’t won’t
    big top best key more less many much latest update updates launch launches launched announces announced
    use uses used using help helps set sets may might still back part call calls plan plans see sees look looks ahead
    toward towards need needs want wants find finds show shows high low world global release releases released
    could would should will can just even like near now well yet ever really around among first second third
    million millions billion billions milliard milliards
    review reviews explained explainer exclusive watch live video podcast opinion analysis
    le la les un une des du de d l et ou au aux en pour par sur avec dans est sont son sa ses leur leurs ce cette ces
    qui que quoi dont où ne pas plus moins comme mais ou donc car si se s y à a été être fait faire entre vers chez
    sans sous après avant depuis pendant contre lors tout tous toute toutes très bien aussi encore déjà nouveau nouvelle
    nouveaux nouvelles an ans jour jours semaine mois année années quand comment pourquoi selon c qu il elle ils elles
    on nous vous je tu lui eux vos votre notre nos mes ses ça cela ceci ainsi chaque va vont sera seront ont avoir
    peut peuvent veut veulent doit doivent faut fois enfin voici voilà lance lancé lancée annonce annoncé selon
    tout toute alors afin trop peu beaucoup même mêmes autre autres
    digital digitale numérique numériques health healthcare santé open source sources public publics publique publiques
    good goods bien biens infrastructure infrastructures artificial intelligence intelligence artificielle ai ia ais
    dpi dpg dpgs ipn bpn software logiciel logiciels libre libres
  `.split(/\s+/).filter(Boolean).map(fold));

  // Words too common to show alone, but kept in a phrase with a word that is
  // not ("Hugging Face", "Global South").
  const WEAK = new Set(['face', 'faces', 'global', 'world', 'open']);
  for (const w of WEAK) STOP.add(w);

  const WORD = /[\p{L}\p{N}](?:[\p{L}\p{N}]|['’.\-](?=[\p{L}\p{N}]))*/gu;

  // Title -> list of { key, surface, stop }. Stop words stay in the list
  // (as stop: true) so that phrases never jump over them.
  function tokens(title) {
    const out = [];
    for (let m of String(title).match(WORD) || []) {
      m = m.replace(/^(?:l|d|qu|n|s|c|j)['’](?=\p{L})/iu, ''); // l'IA -> IA
      m = m.replace(/['’]s$/i, ''); // India's -> India
      const key = fold(m);
      const parts = key.split(/[-'’.]/).filter(Boolean);
      const stop = STOP.has(key) || (parts.length > 1 && parts.every((p) => STOP.has(p) || p.length < 2)) ||
        key.length < 2 || /^[\d.\-]+$/.test(key) || /^\d{4}s?$/.test(key);
      out.push({ key, surface: m, stop, weak: WEAK.has(key) });
    }
    return out;
  }

  // "open weight" and "open-weight" are one term: two words are joined when
  // their hyphenated form is used elsewhere.
  function joinHyphenated(toks, hyphenated) {
    const out = [];
    for (let i = 0; i < toks.length; i++) {
      const a = toks[i];
      const b = toks[i + 1];
      if (b && hyphenated.has(a.key + '-' + b.key)) {
        out.push({ key: a.key + '-' + b.key, surface: a.surface + '-' + b.surface, stop: false, weak: false });
        i++;
      } else out.push(a);
    }
    return out;
  }

  // The usual way a term is written: capitalised or in capitals if that is
  // how titles mostly write it, otherwise lower case.
  function display(surfaces) {
    // A word that titles also write in lower case is a common word, shown in
    // lower case even if Title Case headlines capitalise it more often.
    const lower = [...surfaces.keys()].find((x) => x === x.toLowerCase() && /\p{L}/u.test(x));
    if (lower) return lower;
    let best = null;
    let bestN = -1;
    for (const [s, n] of surfaces) if (n > bestN) { best = s; bestN = n; }
    if (best === best.toUpperCase() && best.length > 4) {
      // Headlines in capitals: fall back to the most common other spelling.
      const other = [...surfaces].filter(([s]) => s !== s.toUpperCase()).sort((a, b) => b[1] - a[1])[0];
      if (other) best = other[0];
    }
    return best;
  }

  function extractTerms(items, topics, opts = {}) {
    const max = opts.max || 40;
    const days = opts.days || 14;
    const now = opts.now || Date.now();
    let recent = items.filter((it) => now - Date.parse(it.date) <= days * 86400e3);
    if (recent.length < 60) recent = items.slice(0, 200);

    const topicIds = topics.map((t) => t.id);
    const topicSize = Object.fromEntries(topicIds.map((id) => [id, 0]));
    for (const it of opts.colorItems || recent) for (const t of it.topics) if (t in topicSize) topicSize[t]++;

    const stats = new Map(); // key -> { count, surfaces, topics, words }
    const add = (key, surface, it, words) => {
      let s = stats.get(key);
      if (!s) stats.set(key, (s = { key, count: 0, surfaces: new Map(), topics: {}, words }));
      s.count++;
      s.surfaces.set(surface, (s.surfaces.get(surface) || 0) + 1);
      for (const t of it.topics) s.topics[t] = (s.topics[t] || 0) + 1;
    };

    const tokenized = recent.map((it) => [it, tokens(it.title)]);
    const hyphenated = new Set();
    for (const [, toks] of tokenized) for (const t of toks) if (!t.stop && t.key.includes('-')) hyphenated.add(t.key);

    for (const [it, raw] of tokenized) {
      const toks = joinHyphenated(raw, hyphenated);
      const seen = new Set(); // count each term once per item
      for (let i = 0; i < toks.length; i++) {
        const a = toks[i];
        if (a.stop && !a.weak) continue;
        if (!a.stop && !seen.has(a.key)) { seen.add(a.key); add(a.key, a.surface, it, 1); }
        const b = toks[i + 1];
        // A phrase: two words that are not filler, or one and a weak word.
        const ok = b && (!b.stop || b.weak) && !(a.stop && b.stop);
        if (ok && a.key !== b.key) {
          const key = a.key + ' ' + b.key;
          if (!seen.has(key)) { seen.add(key); add(key, a.surface + ' ' + b.surface, it, 2); }
        }
      }
    }

    // Singular and plural are one term ("model" / "models"), shown in the
    // more frequent form. Not when only one is capitalised ("Windows").
    const capital = (st) => /^\p{Lu}/u.test(display(st.surfaces));
    const alias = new Map();
    for (const st of [...stats.values()]) {
      const single = st.key.endsWith('s') && st.key.length > 3 ? stats.get(st.key.slice(0, -1)) : null;
      if (!single || single.words !== st.words || capital(single) !== capital(st)) continue;
      const [keep, drop] = single.count >= st.count ? [single, st] : [st, single];
      keep.count = Math.max(keep.count, drop.count) + Math.round(Math.min(keep.count, drop.count) / 2);
      for (const [k, v] of drop.surfaces) keep.surfaces.set(k, (keep.surfaces.get(k) || 0) + v);
      for (const [t, v] of Object.entries(drop.topics)) keep.topics[t] = (keep.topics[t] || 0) + v;
      stats.delete(drop.key);
      alias.set(drop.key, keep.key);
    }

    // Phrases seen at least 3 times replace their words when they account
    // for most of the words' uses ("Vinod Khosla" rather than "Vinod" and
    // "Khosla").
    const phrases = [...stats.values()].filter((s) => s.words === 2 && s.count >= 3);
    for (const p of phrases) {
      for (const w of p.key.split(' ')) {
        const single = stats.get(w) || stats.get(alias.get(w));
        if (single && p.count >= 0.6 * single.count) single.hidden = true;
      }
    }

    const terms = [...stats.values()]
      .filter((s) => !s.hidden && s.count >= 2 && (s.words === 1 || s.count >= 3))
      .sort((a, b) => b.count - a.count || a.key.localeCompare(b.key))
      .slice(0, max)
      .map((s) => {
        // Topic: where the term is most present relative to the topic's size,
        // so that the largest topic does not colour every word.
        let topic = null;
        let score = -1;
        for (const id of topicIds) {
          const n = s.topics[id] || 0;
          const v = n / Math.sqrt(topicSize[id] || 1);
          if (n && v > score) { score = v; topic = id; }
        }
        return { key: s.key, text: display(s.surfaces), count: s.count, topic };
      });
    return terms;
  }

  // Places one element per term on an elliptical spiral, biggest first.
  // Terms that do not fit are left out. Returns the number placed.
  function layout(box, terms, opts) {
    const W = box.clientWidth;
    const H = box.clientHeight;
    box.textContent = '';
    if (!terms.length || W < 50) return 0;
    const counts = terms.map((t) => t.count);
    const hi = Math.max(...counts);
    const lo = Math.min(...counts);
    const placed = [];
    const pad = opts.gap ?? 6;
    let n = 0;
    terms.forEach((term, i) => {
      const ratio = hi === lo ? 1 : (term.count - lo) / (hi - lo);
      const size = Math.round(opts.minSize + (opts.maxSize - opts.minSize) * Math.sqrt(ratio));
      const el = opts.make(term, size, i);
      el.style.position = 'absolute';
      el.style.visibility = 'hidden';
      box.appendChild(el);
      const w = el.offsetWidth;
      const h = el.offsetHeight;
      const stretch = W / H;
      for (let t = 0; t < 600; t += 0.12) {
        const r = 3 * t;
        const x = W / 2 + r * Math.cos(t + i) * stretch - w / 2;
        const y = H / 2 + r * Math.sin(t + i) - h / 2;
        if (x < 0 || y < 0 || x + w > W || y + h > H) {
          if (r * Math.min(1, stretch) > Math.max(W, H)) break;
          continue;
        }
        const hit = placed.some((p) => x < p.x + p.w + pad && x + w + pad > p.x && y < p.y + p.h + pad && y + h + pad > p.y);
        if (!hit) {
          placed.push({ x, y, w, h });
          el.style.left = `${Math.round(x)}px`;
          el.style.top = `${Math.round(y)}px`;
          el.style.visibility = '';
          n++;
          return;
        }
      }
      el.remove();
    });
    return n;
  }

  root.PulseCloud = { extractTerms, layout, tokens, STOP };
})(typeof window !== 'undefined' ? window : globalThis);
