// Pulse front end: loads data/feed.json and lists the items, in English or
// French, with filters for topic, type, language of the items and search.
// Filters are kept in the address (?topic=dpi&kind=video&lang=fr) so a
// filtered view can be shared.
(() => {
  'use strict';

  const T = {
    en: {
      skip: 'Skip to the news',
      navFollow: 'Follow', navSources: 'Sources',
      langButton: 'FR', langButtonLabel: 'Afficher en français',
      taglineFallback: 'The latest on digital health, open source, digital public goods, AI and digital public infrastructure.',
      topicsLabel: 'Topics', kindsLabel: 'Type', langsLabel: 'Language of the items',
      searchLabel: 'Search titles and summaries', searchPlaceholder: 'Search',
      feedTitle: 'Latest items', loading: 'Loading…', more: 'Show more',
      allTopics: 'All topics',
      kinds: { all: 'All', news: 'News', post: 'Posts', video: 'Videos', paper: 'Research' },
      kind1: { news: 'News', post: 'Post', video: 'Video', paper: 'Research' },
      langs: { all: 'EN + FR', en: 'EN', fr: 'FR' },
      langNames: { en: 'English', fr: 'French' },
      updated: (when) => `Updated ${when}`,
      count: (n, total) => n === total ? `${n} items` : `${n} of ${total} items`,
      empty: 'Nothing matches these filters. Try another topic, or clear the search.',
      error: 'The news could not be loaded. Please try again in a moment.',
      today: 'Today', yesterday: 'Yesterday',
      followTitle: 'Follow in a feed reader',
      followText: 'Each topic has its own Atom feed.',
      allFeed: 'All topics',
      aboutTitle: 'About',
      aboutText: 'Pulse gathers what is new in digital health, open source, digital public goods (DPGs), artificial intelligence and digital public infrastructure (DPI), from the publishers\' own feeds, Google News, YouTube and OpenAlex. It is updated several times a day. Each item links to the original. Curated by <a href="https://philippe.veltsos.com" target="_blank" rel="noopener">Philippe Veltsos<span class="visually-hidden"> (opens in a new window)</span></a>.',
      sourcesTitle: 'Sources', sourcesShow: 'Show all sources',
      sourcesSummary: (ok, all) => `${ok} of ${all} sources answered at the last update.`,
      sourceFailed: 'not reachable', sourceOff: 'switched off',
      via: (s) => `via ${s}`,
      footBy: (y) => `© ${y} Philippe Veltsos`,
      footCode: 'Source code',
      footData: 'Data from the publishers\' own feeds, Google News, YouTube and OpenAlex.',
      tagTitle: (t) => `Show only ${t}`,
      newWindow: '(opens in a new window)',
      cloudNote: 'Trending in the last 14 days. Click a word to search for it.',
      cloudWord: (w, n, topic) => `${w}: ${n} items${topic ? ` · ${topic}` : ''}. Click to search.`,
      docTitle: 'Pulse: digital health, open source, DPGs, AI and DPI',
    },
    fr: {
      skip: 'Aller aux actualités',
      navFollow: 'Suivre', navSources: 'Sources',
      langButton: 'EN', langButtonLabel: 'Show in English',
      taglineFallback: 'L\'actualité de la santé numérique, du logiciel libre, des biens publics numériques, de l\'IA et des infrastructures publiques numériques.',
      topicsLabel: 'Thèmes', kindsLabel: 'Type', langsLabel: 'Langue des contenus',
      searchLabel: 'Rechercher dans les titres et résumés', searchPlaceholder: 'Rechercher',
      feedTitle: 'Derniers contenus', loading: 'Chargement…', more: 'Afficher plus',
      allTopics: 'Tous les thèmes',
      kinds: { all: 'Tout', news: 'Actualités', post: 'Billets', video: 'Vidéos', paper: 'Recherche' },
      kind1: { news: 'Actualité', post: 'Billet', video: 'Vidéo', paper: 'Recherche' },
      langs: { all: 'EN + FR', en: 'EN', fr: 'FR' },
      langNames: { en: 'anglais', fr: 'français' },
      updated: (when) => `Mis à jour ${when}`,
      count: (n, total) => n === total ? `${n} contenus` : `${n} contenus sur ${total}`,
      empty: 'Aucun contenu ne correspond à ces filtres. Essayez un autre thème ou effacez la recherche.',
      error: 'Impossible de charger les actualités. Réessayez dans un instant.',
      today: 'Aujourd\'hui', yesterday: 'Hier',
      followTitle: 'Suivre dans un lecteur de flux',
      followText: 'Chaque thème a son propre flux Atom.',
      allFeed: 'Tous les thèmes',
      aboutTitle: 'À propos',
      aboutText: 'Pulse rassemble l\'actualité de la santé numérique, du logiciel libre, des biens publics numériques (BPN), de l\'intelligence artificielle et des infrastructures publiques numériques (IPN), à partir des flux des éditeurs, de Google Actualités, de YouTube et d\'OpenAlex. Il est mis à jour plusieurs fois par jour. Chaque contenu renvoie à l\'original. Sélection de <a href="https://philippe.veltsos.com" target="_blank" rel="noopener">Philippe Veltsos<span class="visually-hidden"> (s\'ouvre dans une nouvelle fenêtre)</span></a>.',
      sourcesTitle: 'Sources', sourcesShow: 'Afficher toutes les sources',
      sourcesSummary: (ok, all) => `${ok} sources sur ${all} ont répondu lors de la dernière mise à jour.`,
      sourceFailed: 'injoignable', sourceOff: 'désactivée',
      via: (s) => `via ${s}`,
      footBy: (y) => `© ${y} Philippe Veltsos`,
      footCode: 'Code source',
      footData: 'Données issues des flux des éditeurs, de Google Actualités, de YouTube et d\'OpenAlex.',
      tagTitle: (t) => `Afficher seulement : ${t}`,
      newWindow: '(s\'ouvre dans une nouvelle fenêtre)',
      cloudNote: 'Tendances des 14 derniers jours. Cliquez sur un mot pour le rechercher.',
      cloudWord: (w, n, topic) => `${w} : ${n} contenus${topic ? ` · ${topic}` : ''}. Cliquez pour rechercher.`,
      docTitle: 'Pulse : santé numérique, logiciel libre, BPN, IA et IPN',
    },
  };

  const KINDS = ['all', 'news', 'post', 'video', 'paper'];
  const LANGS = ['all', 'en', 'fr'];
  const PAGE = 40;
  const ICONS = {
    news: '<path d="M4 5h13v14H6a2 2 0 0 1-2-2z"/><path d="M17 9h3v8a2 2 0 0 1-2 2"/><path d="M7 9h7M7 13h7M7 16h4"/>',
    post: '<path d="M14 3H6a1 1 0 0 0-1 1v16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V8z"/><path d="M14 3v5h5M8 13h8M8 17h5"/>',
    video: '<rect x="3" y="5" width="18" height="14" rx="3"/><path d="m10 9 5 3-5 3z"/>',
    paper: '<path d="M12 4 2 9l10 5 10-5z"/><path d="M6 11v5c3 2 9 2 12 0v-5"/>',
  };
  const RSS = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 19h.01M5 12a7 7 0 0 1 7 7M5 5a14 14 0 0 1 14 14"/></svg>';

  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const safeUrl = (u) => { try { const x = new URL(u); return /^https?:$/.test(x.protocol) ? x.href : null; } catch { return null; } };
  const fold = (s) => String(s).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

  // --- State ---------------------------------------------------------------
  const params = new URLSearchParams(location.search);
  let ui = params.get('lang') || params.get('ui');
  if (!['en', 'fr'].includes(ui)) {
    try { ui = localStorage.getItem('lang'); } catch {}
    if (!['en', 'fr'].includes(ui)) ui = (navigator.language || '').toLowerCase().startsWith('fr') ? 'fr' : 'en';
  }
  const state = {
    topic: params.get('topic') || 'all',
    kind: KINDS.includes(params.get('kind')) ? params.get('kind') : 'all',
    lang: LANGS.includes(params.get('content')) ? params.get('content') : 'all',
    q: params.get('q') || '',
    shown: PAGE,
  };
  let data = null;
  let sourceNames = new Map();
  let topicById = new Map();

  function saveState() {
    const p = new URLSearchParams();
    p.set('lang', ui);
    if (state.topic !== 'all') p.set('topic', state.topic);
    if (state.kind !== 'all') p.set('kind', state.kind);
    if (state.lang !== 'all') p.set('content', state.lang);
    if (state.q) p.set('q', state.q);
    history.replaceState(null, '', `${location.pathname}?${p}${location.hash}`);
  }

  // --- Static texts ----------------------------------------------------------
  function applyTexts() {
    const t = T[ui];
    document.documentElement.lang = ui;
    document.title = t.docTitle;
    for (const el of document.querySelectorAll('[data-i18n]')) {
      const v = t[el.dataset.i18n];
      if (typeof v === 'string') el.textContent = v;
    }
    for (const el of document.querySelectorAll('[data-i18n-html]')) el.innerHTML = t[el.dataset.i18nHtml];
    for (const el of document.querySelectorAll('[data-i18n-placeholder]')) el.placeholder = t[el.dataset.i18nPlaceholder];
    const btn = $('lang');
    btn.textContent = t.langButton;
    btn.setAttribute('aria-label', t.langButtonLabel);
    btn.lang = ui === 'en' ? 'fr' : 'en';
    $('foot-by').textContent = t.footBy(new Date().getFullYear());
    if (data) {
      renderLinks();
      $('site-title').textContent = data.site.title[ui];
      if (data.site.tagline[ui]) $('tagline').textContent = data.site.tagline[ui];
    }
  }

  // Menu of links to the other sites, from site.links in config/pulse.yml.
  const OUT = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 17 17 7M9 7h8v8"/></svg>';
  function renderLinks() {
    const links = (data.site.links || []).filter((l) => safeUrl(l.url));
    const html = links.map((l) => l.new_window === false
      ? `<li><a href="${esc(safeUrl(l.url))}">${esc(l.label[ui])}</a></li>`
      : `<li><a href="${esc(safeUrl(l.url))}" target="_blank" rel="noopener">${esc(l.label[ui])}${OUT}<span class="visually-hidden"> ${esc(T[ui].newWindow)}</span></a></li>`).join('');
    for (const id of ['links', 'foot-links']) {
      $(id).innerHTML = html;
      $(id).hidden = !links.length;
    }
  }

  function relative(iso) {
    const diff = (Date.parse(iso) - Date.now()) / 1000;
    const rtf = new Intl.RelativeTimeFormat(ui, { numeric: 'auto' });
    const abs = Math.abs(diff);
    if (abs < 3600) return rtf.format(Math.round(diff / 60), 'minute');
    if (abs < 86400) return rtf.format(Math.round(diff / 3600), 'hour');
    return rtf.format(Math.round(diff / 86400), 'day');
  }

  function dayLabel(iso) {
    const d = new Date(iso);
    const start = (x) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
    const days = Math.round((start(new Date()) - start(d)) / 86400e3);
    if (days <= 0) return T[ui].today;
    if (days === 1) return T[ui].yesterday;
    return new Intl.DateTimeFormat(ui, { weekday: 'long', day: 'numeric', month: 'long', year: d.getFullYear() === new Date().getFullYear() ? undefined : 'numeric' }).format(d);
  }

  // --- Controls --------------------------------------------------------------
  function renderControls() {
    const t = T[ui];
    const label = $('topics-label').outerHTML;
    const total = data.items.length;
    const chips = [`<button class="chip" type="button" data-topic="all" aria-pressed="${state.topic === 'all'}">${esc(t.allTopics)} <span class="n">${total}</span></button>`]
      .concat(data.topics.map((tp) => `<button class="chip" type="button" data-topic="${esc(tp.id)}" aria-pressed="${state.topic === tp.id}" style="--c:${esc(tp.color || '')}"><span class="dot"></span>${esc(tp.label[ui])} <span class="n">${tp.count}</span></button>`));
    $('topics').innerHTML = label + chips.join('');

    const kindsPresent = new Set(data.items.map((i) => i.kind));
    $('kinds').innerHTML = $('kinds-label').outerHTML + KINDS.filter((k) => k === 'all' || kindsPresent.has(k))
      .map((k) => `<button type="button" data-kind="${k}" aria-pressed="${state.kind === k}">${esc(t.kinds[k])}</button>`).join('');
    $('langs').innerHTML = $('langs-label').outerHTML + LANGS
      .map((l) => `<button type="button" data-lang="${l}" aria-pressed="${state.lang === l}"${l === 'all' ? '' : ` title="${esc(t.langNames[l])}"`}>${esc(t.langs[l])}</button>`).join('');
    $('q').value = state.q;
  }

  function renderSide() {
    const t = T[ui];
    $('feeds').innerHTML = [`<li><a href="feeds/all.xml">${RSS}${esc(t.allFeed)}</a></li>`]
      .concat(data.topics.map((tp) => `<li><a href="feeds/${esc(tp.id)}.xml">${RSS}${esc(tp.label[ui])}</a></li>`)).join('');
    const active = data.sources.filter((s) => s.ok !== null);
    $('sources-summary').textContent = t.sourcesSummary(active.filter((s) => s.ok).length, active.length);
    $('source-list').innerHTML = [...data.sources].sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id)).map((s) => {
      const st = s.ok === null ? t.sourceOff : s.ok ? String(s.items) : t.sourceFailed;
      return `<li><span>${esc(s.name)}${s.type === 'googlenews' || s.type === 'openalex' ? ` <span class="small">(${esc(s.id)})</span>` : ''}</span><span class="st${s.ok === false ? ' bad' : ''}">${esc(st)}</span></li>`;
    }).join('');
  }

  // --- Items -----------------------------------------------------------------
  function filtered() {
    const words = fold(state.q).split(/\s+/).filter(Boolean);
    return data.items.filter((it) =>
      (state.topic === 'all' || it.topics.includes(state.topic)) &&
      (state.kind === 'all' || it.kind === state.kind) &&
      (state.lang === 'all' || it.lang === state.lang) &&
      (!words.length || words.every((w) => it._text.includes(w))));
  }

  function itemHtml(it) {
    const t = T[ui];
    const url = safeUrl(it.url);
    if (!url) return '';
    const source = sourceNames.get(it.source) || '';
    const who = it.publisher || source;
    const via = it.publisher && source && source !== it.publisher ? `<span>${esc(t.via(source))}</span>` : '';
    const author = it.author && it.kind !== 'news' ? `<span>${esc(it.author)}</span>` : '';
    const langTag = it.lang !== ui ? `<span class="langtag" title="${esc(t.langNames[it.lang])}">${esc(it.lang.toUpperCase())}</span>` : '';
    const tags = it.topics.map((id) => topicById.get(id)).filter(Boolean)
      .map((tp) => `<button type="button" class="tag" data-topic="${esc(tp.id)}" style="--c:${esc(tp.color || '')}" title="${esc(t.tagTitle(tp.label[ui]))}">${esc(tp.label[ui])}</button>`).join('');
    const img = safeUrl(it.image);
    const thumb = img ? `<a class="thumb${it.kind === 'video' ? ' video' : ''}" href="${esc(url)}" tabindex="-1" aria-hidden="true" rel="noopener"><img src="${esc(img)}" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer" onerror="this.parentNode.remove()"></a>` : '';
    return `<li class="item"><div>
      <span class="kind"><svg viewBox="0 0 24 24" aria-hidden="true">${ICONS[it.kind] || ICONS.post}</svg>${esc(t.kind1[it.kind] || it.kind)}</span>
      <h3><a href="${esc(url)}" rel="noopener" hreflang="${esc(it.lang)}">${esc(it.title)}</a></h3>
      ${it.summary ? `<p class="sum" lang="${esc(it.lang)}">${esc(it.summary)}</p>` : ''}
      <div class="meta"><span class="who">${esc(who)}</span>${via}${author}${langTag}<span class="tags">${tags}</span></div>
    </div>${thumb}</li>`;
  }

  function renderItems() {
    const t = T[ui];
    const list = filtered();
    $('count').textContent = t.count(list.length, data.items.length);
    if (!list.length) {
      $('list').innerHTML = `<p class="empty">${esc(t.empty)}</p>`;
      $('more').hidden = true;
      return;
    }
    const groups = [];
    for (const it of list.slice(0, state.shown)) {
      const label = dayLabel(it.date);
      if (!groups.length || groups[groups.length - 1].label !== label) groups.push({ label, items: [] });
      groups[groups.length - 1].items.push(it);
    }
    $('list').innerHTML = groups.map((g) => `<h3 class="day">${esc(g.label)}</h3><ul class="items">${g.items.map(itemHtml).join('')}</ul>`).join('');
    $('more').hidden = list.length <= state.shown;
  }

  function renderAll() {
    applyTexts();
    if (!data) return;
    $('updated').textContent = T[ui].updated(relative(data.generated));
    $('updated').title = new Date(data.generated).toLocaleString(ui);
    renderControls();
    renderSide();
    renderItems();
    renderCloud();
  }

  // --- Word cloud ------------------------------------------------------------
  // Trending terms of the items matching the topic, type and language
  // filters (not the search, which the cloud itself sets).
  let cloudWidth = 0;
  function renderCloud() {
    const box = $('cloud');
    if (!data || !window.PulseCloud) return;
    cloudWidth = box.clientWidth;
    const items = data.items.filter((it) =>
      (state.topic === 'all' || it.topics.includes(state.topic)) &&
      (state.kind === 'all' || it.kind === state.kind) &&
      (state.lang === 'all' || it.lang === state.lang));
    const wide = cloudWidth >= 520;
    const terms = window.PulseCloud.extractTerms(items, data.topics, {
      now: Date.parse(data.generated), max: wide ? 45 : 26, colorItems: data.items,
    });
    const t = T[ui];
    const active = fold(state.q);
    window.PulseCloud.layout(box, terms, {
      minSize: 19, maxSize: wide ? 48 : 34, gap: wide ? 8 : 6,
      make: (term, size, i) => {
        const tp = topicById.get(term.topic);
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'cloud-word';
        b.dataset.term = term.text;
        b.setAttribute('aria-pressed', String(active === fold(term.text)));
        b.title = t.cloudWord(term.text, term.count, tp ? tp.label[ui] : '');
        b.setAttribute('aria-label', b.title);
        b.style.setProperty('--s', `${size}px`);
        if (tp?.color) b.style.setProperty('--c', tp.color);
        b.style.setProperty('--in', `${Math.min(i * 35, 1200)}ms`);
        // Each word drifts a little, at its own pace.
        const r = (n) => ((Math.sin((i + 1) * n) + 1) / 2);
        b.style.setProperty('--dur', `${5 + r(1.7) * 4}s`);
        b.style.setProperty('--dl', `-${r(2.3) * 5}s`);
        b.style.setProperty('--dx', `${(r(3.1) - 0.5) * 6}px`);
        b.style.setProperty('--dy', `${(r(4.7) - 0.5) * 6}px`);
        const span = document.createElement('span');
        span.textContent = term.text;
        b.appendChild(span);
        return b;
      },
    });
    markCloud();
  }

  // Shows which word, if any, is the current search.
  function markCloud() {
    const active = fold(state.q);
    let any = false;
    for (const b of $('cloud').querySelectorAll('.cloud-word')) {
      const on = !!active && fold(b.dataset.term) === active;
      b.setAttribute('aria-pressed', String(on));
      any = any || on;
    }
    $('cloud').classList.toggle('has-active', any);
  }

  // --- Events ----------------------------------------------------------------
  function setFilter(change) {
    Object.assign(state, change, { shown: PAGE });
    saveState();
    renderControls();
    renderItems();
    if (!('q' in change)) renderCloud();
    else markCloud();
  }

  $('cloud').addEventListener('click', (e) => {
    const word = e.target.closest('.cloud-word');
    if (!word) return;
    const on = word.getAttribute('aria-pressed') === 'true';
    $('q').value = on ? '' : word.dataset.term;
    setFilter({ q: on ? '' : word.dataset.term });
    if (!on) $('bar').scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' });
  });

  let resizeTimer;
  window.addEventListener('resize', () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => { if ($('cloud').clientWidth !== cloudWidth) renderCloud(); }, 200);
  });
  if (document.fonts?.ready) document.fonts.ready.then(() => renderCloud());

  document.addEventListener('click', (e) => {
    const topic = e.target.closest('[data-topic]');
    if (topic) {
      const id = topic.dataset.topic;
      setFilter({ topic: topic.classList.contains('chip') && state.topic === id ? 'all' : id });
      if (topic.classList.contains('tag')) $('bar').scrollIntoView({ block: 'start' });
      return;
    }
    const kind = e.target.closest('[data-kind]');
    if (kind) return setFilter({ kind: kind.dataset.kind });
    const lang = e.target.closest('[data-lang]');
    if (lang) return setFilter({ lang: lang.dataset.lang });
  });

  let timer;
  $('q').addEventListener('input', (e) => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      state.q = e.target.value.trim();
      state.shown = PAGE;
      saveState();
      renderItems();
      markCloud();
    }, 150);
  });

  $('more').addEventListener('click', () => {
    state.shown += PAGE;
    renderItems();
  });

  $('lang').addEventListener('click', () => {
    ui = ui === 'en' ? 'fr' : 'en';
    try { localStorage.setItem('lang', ui); } catch {}
    saveState();
    renderAll();
  });

  // --- Start -----------------------------------------------------------------
  applyTexts();
  fetch('data/feed.json', { cache: 'no-cache' })
    .then((r) => { if (!r.ok) throw new Error(r.status); return r.json(); })
    .then((d) => {
      data = d;
      for (const it of data.items) it._text = fold(`${it.title} ${it.summary || ''} ${it.publisher || ''} ${it.author || ''}`);
      sourceNames = new Map(data.sources.map((s) => [s.id, s.name]));
      topicById = new Map(data.topics.map((tp) => [tp.id, tp]));
      if (state.topic !== 'all' && !topicById.has(state.topic)) state.topic = 'all';
      saveState();
      renderAll();
    })
    .catch(() => { $('list').innerHTML = `<p class="empty">${esc(T[ui].error)}</p>`; });
})();
