import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { mkdtempSync, readFileSync as read } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

import { parseFeed } from '../src/feed-parser.js';
import { parseConfig, loadConfig } from '../src/config.js';
import { compileTopics, matchTopics, tagItem } from '../src/tagger.js';
import { collect, assemble, dedupe, writeSite, limit } from '../src/build.js';
import { findChannelId, googleNewsUrl, openAlexUrl, rebuildAbstract, throttle } from '../src/sources.js';
import { feedLinks } from '../src/discover.js';
import { stripHtml, urlKey, truncate, titleKey } from '../src/text.js';

const here = dirname(fileURLToPath(import.meta.url));
const fixture = (name) => readFileSync(join(here, 'fixtures', name), 'utf8');
const NOW = Date.parse('2026-12-13T12:00:00Z');

const CONFIG_YAML = `
site:
  title: { en: Pulse, fr: Pulse }
  tagline: { en: News, fr: Actualités }
  url: https://pulse.example.org
settings:
  max_age_days: 30
topics:
  - id: digital-health
    label: { en: Digital health, fr: Santé numérique }
    keywords: [digital health, DHIS2, FHIR, HL7]
  - id: foss
    label: { en: Open source, fr: Logiciel libre }
    keywords: [open source, logiciel libre]
  - id: dpg
    label: { en: Digital public goods, fr: Biens publics numériques }
    keywords: [digital public goods, digital public good]
  - id: ai
    label: { en: AI, fr: IA }
    keywords: [artificial intelligence, AI, IA]
  - id: dpi
    label: { en: DPI, fr: IPN }
    keywords: [digital public infrastructure, DPI]
sources:
  - { id: blog, name: Example Health Blog, type: rss, url: "https://www.example.org/feed", kind: post, lang: en, topics: [digital-health], match: keywords }
  - { id: linuxfr, name: LinuxFr.org, type: rss, url: "https://linuxfr.org/news.atom", kind: news, lang: fr, topics: [foss] }
  - { id: yt, name: DHIS2 (YouTube), type: youtube, channel_id: UCabcdefghijklmnopqrstuv, lang: en, topics: [digital-health] }
  - { id: gn, name: Google News, type: googlenews, query: DHIS2, lang: en, topics: [digital-health] }
  - { id: oa, name: OpenAlex, type: openalex, query: '"digital public infrastructure"', lang: en, topics: [dpi] }
  - { id: off, name: Switched off, type: rss, url: "https://off.example/feed", lang: en, topics: [foss], enabled: false }
`;

// A fake network that answers from the fixtures.
function fakeContext(config, failing = []) {
  const routes = {
    'https://www.example.org/feed': 'rss.xml',
    'https://linuxfr.org/news.atom': 'atom.xml',
    'youtube.com/feeds': 'youtube.xml',
    'news.google.com': 'googlenews.xml',
    'api.openalex.org': 'openalex.json',
  };
  const answer = async (url) => {
    for (const f of failing) if (url.includes(f)) throw new Error('HTTP 404 Not Found');
    for (const [k, file] of Object.entries(routes)) if (url.includes(k)) return fixture(file);
    throw new Error(`no fixture for ${url}`);
  };
  return {
    settings: config.settings,
    now: NOW,
    fetchText: answer,
    fetchJson: async (url) => JSON.parse(await answer(url)),
  };
}

test('text helpers', () => {
  assert.equal(stripHtml('<p>A &amp; <b>B</b></p><script>x()</script>'), 'A & B');
  assert.equal(stripHtml('&lt;p&gt;double &amp;amp; escaped&lt;/p&gt;'), 'double & escaped');
  assert.equal(urlKey('https://www.Example.org/a/?utm_source=x&b=2&a=1'), 'example.org/a?a=1&b=2');
  assert.equal(urlKey('http://example.org/a'), urlKey('https://www.example.org/a/'));
  assert.equal(truncate('one two three four', 10), 'one two…');
  assert.equal(titleKey('Santé : l’IA arrive!'), 'sante l ia arrive');
});

test('parses RSS, Atom and YouTube feeds', () => {
  const rss = parseFeed(fixture('rss.xml'));
  assert.equal(rss.length, 3);
  assert.equal(rss[0].title, 'DHIS2 & FHIR: a new release');
  assert.equal(rss[0].summary, 'The open-source platform adds HL7 FHIR support.');
  assert.equal(rss[0].author, 'Jane Doe');
  assert.equal(rss[0].image, 'https://www.example.org/img/fhir.jpg');
  assert.equal(rss[0].date, '2026-12-11T09:30:00.000Z');

  const atom = parseFeed(fixture('atom.xml'));
  assert.equal(atom[0].url, 'https://linuxfr.org/news/libreoffice');
  assert.equal(atom[0].summary, "Une nouvelle version, avec de l'IA en option.");
  assert.equal(atom[0].date, '2026-12-09T07:00:00.000Z');

  const yt = parseFeed(fixture('youtube.xml'));
  assert.equal(yt[0].image, 'https://i2.ytimg.com/vi/abc123/hqdefault.jpg');
  assert.equal(yt[0].summary, 'How countries use DHIS2.');

  assert.throws(() => parseFeed('<html><body>nope</body></html>'), /not an RSS or Atom feed/);
});

test('keyword matching: whole words, accents, capitals', () => {
  const compiled = compileTopics(parseConfig(CONFIG_YAML).topics);
  assert.deepEqual(matchTopics(compiled, 'New AI rules'), ['ai']);
  assert.deepEqual(matchTopics(compiled, 'He said the email was fine'), []);
  assert.deepEqual(matchTopics(compiled, 'Ai Weiwei exhibition'), [], 'capital keywords only match in capitals');
  assert.deepEqual(matchTopics(compiled, "L'IA générative"), ['ai']);
  assert.deepEqual(matchTopics(compiled, 'Le LOGICIEL LIBRE gagne'), ['foss'], 'other keywords ignore case');
  assert.deepEqual(matchTopics(compiled, 'An open-source tool'), ['foss'], 'a space also matches a dash');
  assert.deepEqual(matchTopics(compiled, 'Digital Public Goods Alliance'), ['dpg']);
  assert.deepEqual(matchTopics(compiled, 'DPI-led growth in India'), ['dpi']);
});

test('match: keywords drops off-topic items; match: all keeps them', () => {
  const config = parseConfig(CONFIG_YAML);
  const compiled = compileTopics(config.topics);
  const strict = config.sources.find((s) => s.id === 'blog');
  const loose = config.sources.find((s) => s.id === 'linuxfr');
  assert.equal(tagItem(compiled, strict, { title: 'Kaiser nurses plan a strike', summary: '' }), null);
  assert.deepEqual(tagItem(compiled, strict, { title: 'FHIR and open source', summary: '' }), ['digital-health', 'foss']);
  assert.deepEqual(tagItem(compiled, loose, { title: 'Une fête', summary: '' }), ['foss']);
  const noJobs = { ...loose, exclude: ['Senior', 'job offer'] };
  assert.equal(tagItem(compiled, noJobs, { title: 'Senior Program Manager – Open source', summary: '' }), null);
  assert.equal(tagItem(compiled, noJobs, { title: 'A JOB OFFER in open source', summary: '' }), null);
  assert.deepEqual(tagItem(compiled, noJobs, { title: 'Seniors learn open source', summary: '' }), ['foss'], 'whole words only');
});

test('config errors are reported clearly', () => {
  assert.throws(() => parseConfig(`
topics:
  - { id: Bad Id, label: x }
sources:
  - { id: s1, type: ftp, topics: [x] }
`), (e) => {
    assert.match(e.message, /id must use lower-case/);
    assert.match(e.message, /type must be one of/);
    return true;
  });
  assert.throws(() => parseConfig(CONFIG_YAML.replace('topics: [dpi]', 'topics: [nope]')), /unknown topic "nope"/);
  assert.throws(() => parseConfig(CONFIG_YAML.replace('max_age_days: 30', 'max_age_dayz: 30')), /unknown setting/);
  assert.throws(() => parseConfig(CONFIG_YAML.replace('  url: https://pulse.example.org', '  url: https://pulse.example.org\n  links:\n    - { label: x, url: "javascript:alert(1)" }')), /url must start with https/);
  const linked = parseConfig(CONFIG_YAML.replace('  url: https://pulse.example.org', '  url: https://pulse.example.org\n  links:\n    - { label: { en: Family, fr: Famille }, url: "https://www.example.org" }'));
  assert.deepEqual(linked.site.links, [{ label: { en: 'Family', fr: 'Famille' }, url: 'https://www.example.org', new_window: true }]);
});

test('the shipped config/pulse.yml is valid', async () => {
  const config = await loadConfig(join(here, '..', 'config', 'pulse.yml'));
  assert.ok(config.topics.length >= 5);
  assert.ok(config.sources.length >= 10);
});

test('source URLs', () => {
  assert.equal(
    googleNewsUrl({ query: '"santé numérique" when:7d', lang: 'fr' }),
    'https://news.google.com/rss/search?q=%22sant%C3%A9%20num%C3%A9rique%22%20when%3A7d&hl=fr&gl=FR&ceid=FR:fr',
  );
  const oa = new URL(openAlexUrl({ query: 'a, b' }, { since: '2026-10-01', until: '2026-12-13', perPage: 25 }));
  assert.equal(oa.searchParams.get('filter'), 'title_and_abstract.search:a  b,from_publication_date:2026-10-01,to_publication_date:2026-12-13');
  assert.equal(rebuildAbstract({ world: [1], hello: [0] }), 'hello world');
  assert.equal(findChannelId('<link rel="canonical" href="https://www.youtube.com/channel/UCabcdefghijklmnopqrstuv">'), 'UCabcdefghijklmnopqrstuv');
  assert.equal(findChannelId('<html></html>'), null);
});

test('full run: collect, tag, dedupe, merge with previous run', async () => {
  const config = parseConfig(CONFIG_YAML);
  const logs = [];
  const results = await collect(config, fakeContext(config), (m) => logs.push(m));
  assert.equal(results.length, 5, 'disabled sources are not read');
  const data = assemble(config, results, null, NOW);

  const titles = data.items.map((i) => i.title);
  // Off-topic item from a `match: keywords` source is gone, so is the one without a link.
  assert.ok(!titles.includes('Kaiser nurses plan a strike'));
  assert.ok(!titles.includes('No link here'));
  // The Google News copy of the blog post is merged into the original.
  assert.equal(titles.filter((t) => t.startsWith('DHIS2 & FHIR')).length, 1);
  const post = data.items.find((i) => i.title.startsWith('DHIS2 & FHIR'));
  assert.equal(post.source, 'blog');
  assert.deepEqual(post.topics, ['digital-health', 'foss']);
  // Google News: the publisher is moved out of the title.
  const kenya = data.items.find((i) => i.title === 'Kenya joins the Digital Public Goods Alliance');
  assert.equal(kenya.publisher, 'Tech Africa');
  assert.deepEqual(kenya.topics, ['digital-health', 'dpg']);
  // YouTube shorts are skipped; videos keep their thumbnail.
  const videos = data.items.filter((i) => i.kind === 'video');
  assert.equal(videos.length, 1);
  assert.ok(videos[0].image);
  // OpenAlex paper.
  const paper = data.items.find((i) => i.kind === 'paper');
  assert.equal(paper.url, 'https://doi.org/10.1000/xyz');
  assert.equal(paper.author, 'A One, B Two, C Three et al.');
  assert.equal(paper.summary, 'Countries build DPI for health.');
  // French item tagged by keyword too.
  const fr = data.items.find((i) => i.lang === 'fr');
  assert.deepEqual(fr.topics, ['foss', 'ai']);
  // Sorted newest first.
  const dates = data.items.map((i) => Date.parse(i.date));
  assert.deepEqual(dates, [...dates].sort((a, b) => b - a));
  // Statuses, including the disabled source.
  assert.equal(data.sources.find((s) => s.id === 'off').error, 'disabled');
  assert.ok(data.sources.filter((s) => s.ok).every((s) => s.lastSuccess));

  // Second run: the blog fails, its items survive from the previous run,
  // and its last success date is kept.
  const later = NOW + 3600e3;
  const results2 = await collect(config, { ...fakeContext(config, ['example.org/feed']), now: later });
  const data2 = assemble(config, results2, data, later);
  const blog = data2.sources.find((s) => s.id === 'blog');
  assert.equal(blog.ok, false);
  assert.equal(blog.lastSuccess, data.sources.find((s) => s.id === 'blog').lastSuccess);
  assert.ok(data2.items.some((i) => i.source === 'blog'), 'items of a failing source are kept');
  assert.equal(data2.items.length, data.items.length);

  // Items older than max_age_days are dropped.
  const muchLater = NOW + 40 * 86400e3;
  const data3 = assemble(config, [], data, muchLater);
  assert.equal(data3.items.length, 0);

  // A source removed from the config takes its items with it.
  const fewer = parseConfig(CONFIG_YAML.replace(/  - \{ id: linuxfr.*\n/, ''));
  const data4 = assemble(fewer, [], data, NOW);
  assert.ok(!data4.items.some((i) => i.source === 'linuxfr'));
});

test('dedupe prefers direct sources and merges topics', () => {
  const sources = new Map([['a', { type: 'rss' }], ['g', { type: 'googlenews' }]]);
  const items = dedupe([
    { title: 'A rather long identical headline here', url: 'https://news.google.com/x', source: 'g', topics: ['ai'], date: '2026-12-10T00:00:00Z' },
    { title: 'A rather long identical headline here', url: 'https://site.example/x', source: 'a', topics: ['dpi'], date: '2026-12-10T00:00:00Z' },
  ], sources);
  assert.equal(items.length, 1);
  assert.equal(items[0].source, 'a');
  assert.deepEqual(items[0].topics.sort(), ['ai', 'dpi']);
});

test('writes data and Atom feeds', async () => {
  const config = parseConfig(CONFIG_YAML);
  const results = await collect(config, fakeContext(config));
  const data = assemble(config, results, null, NOW);
  const out = mkdtempSync(join(tmpdir(), 'pulse-'));
  const files = await writeSite({ config, data, outDir: out });
  assert.ok(files.includes('feeds/all.xml') && files.includes('feeds/dpi.xml'));
  const json = JSON.parse(read(join(out, 'data', 'feed.json'), 'utf8'));
  assert.equal(json.items.length, data.items.length);
  const atom = read(join(out, 'feeds', 'all.xml'), 'utf8');
  assert.match(atom, /<link rel="self" href="https:\/\/pulse\.example\.org\/feeds\/all\.xml"\/>/);
  assert.match(atom, /DHIS2 &amp; FHIR/);
  // The Atom output must itself be readable by a feed parser.
  assert.equal(parseFeed(atom).length, data.items.length);
});

test('finds feed links in a web page', () => {
  const html = `<head>
    <link rel="alternate" type="application/rss+xml" title="News" href="/feed/">
    <link type="application/atom+xml" href="https://example.org/atom.xml" rel="alternate">
    <link rel="stylesheet" href="/style.css">
    <link rel="alternate" hreflang="fr" href="/fr/">
  </head>`;
  assert.deepEqual(feedLinks(html, 'https://example.org/blog/'), [
    { url: 'https://example.org/feed/', title: 'News' },
    { url: 'https://example.org/atom.xml', title: '' },
  ]);
});

test('requests to slow hosts are sent one at a time, with a gap', async () => {
  const log = [];
  let active = 0;
  const fetcher = async (url) => {
    active++;
    log.push({ url, active });
    await new Promise((r) => setTimeout(r, 5));
    active--;
    if (url.endsWith('fail')) throw new Error('503');
    return url;
  };
  const gaps = [];
  const t = throttle(fetcher, { 'slow.example': 20 }, async (ms) => { gaps.push(ms); });
  const results = await Promise.allSettled([
    t('https://slow.example/a'), t('https://slow.example/fail'), t('https://slow.example/c'), t('https://fast.example/x'),
  ]);
  assert.deepEqual(results.map((r) => r.status), ['fulfilled', 'rejected', 'fulfilled', 'fulfilled']);
  assert.ok(log.filter((l) => l.url.includes('slow')).every((l) => l.active <= 2), 'slow host never overlaps itself');
  assert.equal(gaps.length >= 2, true, 'waits between requests, even after a failure');
});

test('a busy topic cannot push a quiet one off the site', () => {
  const items = [];
  for (let i = 0; i < 10; i++) items.push({ id: 'ai' + i, topics: ['ai'] });
  items.push({ id: 'dpg-old', topics: ['dpg'] }, { id: 'dpg-older', topics: ['dpg'] }, { id: 'dpg-oldest', topics: ['dpg'] });
  const kept = limit(items, 5, 2).map((i) => i.id);
  assert.deepEqual(kept, ['ai0', 'ai1', 'ai2', 'ai3', 'ai4', 'dpg-old', 'dpg-older']);
  assert.equal(limit(items, 5).length, 5, 'without a per-topic minimum, the cap is strict');
});

test('near-duplicate titles are merged, look-alike items are not', () => {
  const sources = new Map([['gn', { type: 'googlenews' }], ['who', { type: 'rss' }]]);
  const day = (d) => `2026-12-${String(d).padStart(2, '0')}T10:00:00Z`;
  const item = (id, title, publisher, d = 20, source = 'gn') =>
    ({ id, title, publisher, source, url: `https://news.google.com/${id}`, topics: ['ai'], date: day(d) });
  const kept = (items) => dedupe(items, sources).map((i) => i.id).sort();

  // A title cut short: the full title is kept.
  const cut = dedupe([
    item('a', 'OpenAI Investor Vinod Khosla Sounds Alarm on AI in Healthcare, Wants FDA Safety Checks Before Wider Adopt', 'Benzinga'),
    item('b', 'OpenAI Investor Vinod Khosla Sounds Alarm on AI in Healthcare, Wants FDA Safety Checks Before Wider Adoption', 'TradingView'),
  ], sources);
  assert.equal(cut.length, 1);
  assert.match(cut[0].title, /Wider Adoption$/);

  // 80% of the words in common.
  assert.deepEqual(kept([
    item('a', 'Kenya joins Digital Public Goods Alliance and 50-in-5 campaign', 'HapaKenya'),
    item('b', 'Kenya joins global digital public goods alliance and 50-in-5 campaign', 'Kenya News Agency'),
  ]).length, 1);

  // The same story reworded by another outlet.
  assert.equal(kept([
    item('a', 'Meta Muse Glimmer 1.5 open-weight model', 'Startup Fortune'),
    item('b', 'Meta launches Muse Glimmer 1.5 open-weight 30B model that runs locally on Mac', 'Online Tech Tips'),
  ]).length, 1);

  // Same short title from the same publisher.
  assert.equal(kept([item('a', 'Executive Summit 2026', 'Siemens'), item('b', 'Executive Summit 2026', 'Siemens')]).length, 1);

  // Kept apart: templated titles from one publisher.
  assert.equal(kept([
    item('a', 'Requirements: Issue Verifiable Digital Health Certificate - Testing (Experimental)', 'WHO', 20, 'who'),
    item('b', 'Requirements: Receive Verifiable Digital Health Certificate - Testing (Experimental)', 'WHO', 20, 'who'),
    item('c', 'Requirements: Utilize a Verifiable Digital Health Certificate - Testing (Experimental)', 'WHO', 20, 'who'),
  ]).length, 3);
  // Kept apart: a generic short title from two publishers.
  assert.equal(kept([item('a', 'Digital Health', 'CABI'), item('b', 'Digital Health', 'WHO Africa')]).length, 2);
  // Kept apart: similar news about different countries.
  assert.equal(kept([
    item('a', 'Kenya joins the Digital Public Goods Alliance', 'X'),
    item('b', 'Kazakhstan joins the Digital Public Goods Alliance', 'Y'),
  ]).length, 2);
  // Kept apart: the same title more than a week apart (a new edition).
  assert.equal(kept([
    item('a', 'Weekly digest: open source in health this week', 'X', 1),
    item('b', 'Weekly digest: open source in health this week', 'X', 20),
  ]).length, 2);
});

test('word cloud: trending terms, without filler, coloured by topic', async () => {
  const { readFile } = await import('node:fs/promises');
  const vm = await import('node:vm');
  const ctx = {};
  vm.createContext(ctx);
  vm.runInContext(await readFile(new URL('../site/cloud.js', import.meta.url), 'utf8'), ctx);
  const { extractTerms } = ctx.PulseCloud;
  const topics = [{ id: 'ai' }, { id: 'dpg' }, { id: 'foss' }];
  const now = Date.parse('2026-12-30T12:00:00Z');
  const it = (title, topics, daysAgo = 1) => ({ title, topics, date: new Date(now - daysAgo * 864e5).toISOString() });
  const items = [
    it('Mistral releases open-weight models built with Nvidia', ['ai', 'foss']),
    it('Mistral open weight models: what you need to know', ['ai', 'foss']),
    it('Les modèles de Mistral face à la concurrence', ['ai']),
    it('Hugging Face hosts new Mistral model', ['foss']),
    it('Hugging Face raises funds', ['foss']),
    it('Hugging Face and the open-weight race', ['foss']),
    it('Kenya joins the Digital Public Goods Alliance', ['dpg']),
    it('DHIS2 adopted by Kenya ministry', ['dpg']),
    it('Old story about Mistral', ['ai'], 40),
  ];
  const terms = extractTerms(items, topics, { now, max: 20 });
  const texts = terms.map((t) => t.text);
  const byText = Object.fromEntries(terms.map((t) => [t.text, t]));
  assert.ok(texts.includes('Mistral'));
  assert.equal(byText.Mistral.count, 5); // the 40-day-old item still counts: under 60 recent items
  assert.ok(texts.includes('open-weight'), '"open weight" and "open-weight" are one term');
  assert.equal(byText['open-weight'].count, 3);
  assert.ok(texts.includes('models'), 'singular and plural are one term');
  assert.ok(!texts.includes('model'));
  assert.ok(texts.includes('Hugging Face'), 'a phrase replaces its words');
  assert.ok(!texts.includes('Hugging') && !texts.includes('face'));
  assert.equal(byText.Kenya.topic, 'dpg');
  for (const filler of ['the', 'new', 'à', 'la', 'digital', 'public', 'goods', 'open', 'with', 'know']) {
    assert.ok(!texts.map((t) => t.toLowerCase()).includes(filler), `${filler} is left out`);
  }
});
