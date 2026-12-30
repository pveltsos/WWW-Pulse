// One reader per source type. Each returns plain entries
//   { title, url, date, summary, image, author, publisher }
// which build.js turns into items.
import { fetchText } from './http.js';
import { parseFeed } from './feed-parser.js';
import { truncate } from './text.js';

export async function readSource(source, ctx) {
  switch (source.type) {
    case 'rss': return readRss(source, ctx);
    case 'youtube': return readYouTube(source, ctx);
    case 'googlenews': return readGoogleNews(source, ctx);
    case 'openalex': return readOpenAlex(source, ctx);
    default: throw new Error(`unknown source type ${source.type}`);
  }
}

const FEED_ACCEPT = 'application/rss+xml, application/atom+xml, application/xml;q=0.9, text/xml;q=0.8, */*;q=0.5';

async function readRss(source, ctx) {
  const xml = await ctx.fetchText(source.url, { accept: FEED_ACCEPT });
  return parseFeed(xml);
}

// --- YouTube ---------------------------------------------------------------

export function youtubeFeedUrl(source) {
  if (source.playlist_id) return `https://www.youtube.com/feeds/videos.xml?playlist_id=${encodeURIComponent(source.playlist_id)}`;
  return `https://www.youtube.com/feeds/videos.xml?channel_id=${encodeURIComponent(source.channel_id)}`;
}

export function findChannelId(html) {
  const patterns = [
    /<link rel="canonical" href="https:\/\/www\.youtube\.com\/channel\/(UC[\w-]{22})"/,
    /<meta itemprop="(?:identifier|channelId)" content="(UC[\w-]{22})"/,
    /"externalId":"(UC[\w-]{22})"/,
    /"channelId":"(UC[\w-]{22})"/,
  ];
  for (const p of patterns) {
    const m = html.match(p);
    if (m) return m[1];
  }
  return null;
}

export async function resolveYouTubeHandle(handle, ctx) {
  const html = await ctx.fetchText(`https://www.youtube.com/${encodeURIComponent(handle).replace('%40', '@')}`, { accept: 'text/html' });
  const id = findChannelId(html);
  if (!id) throw new Error(`could not find the channel id for ${handle}; set channel_id instead`);
  return id;
}

async function readYouTube(source, ctx) {
  let s = source;
  if (!s.channel_id && !s.playlist_id) {
    const channel_id = await resolveYouTubeHandle(s.handle, ctx);
    ctx.note?.(`${s.id}: ${s.handle} is channel_id ${channel_id}`);
    s = { ...s, channel_id };
  }
  const entries = parseFeed(await ctx.fetchText(youtubeFeedUrl(s), { accept: FEED_ACCEPT }));
  // Shorts carry no description and are rarely what this site is about.
  return entries.filter((e) => !/\/shorts\//.test(e.url));
}

// --- Google News -----------------------------------------------------------

export function googleNewsUrl(source) {
  const locale = source.lang === 'fr'
    ? 'hl=fr&gl=FR&ceid=FR:fr'
    : 'hl=en-US&gl=US&ceid=US:en';
  return `https://news.google.com/rss/search?q=${encodeURIComponent(source.query)}&${locale}`;
}

async function readGoogleNews(source, ctx) {
  const entries = parseFeed(await ctx.fetchText(googleNewsUrl(source), { accept: FEED_ACCEPT }));
  return entries.map((e) => {
    let title = e.title;
    const suffix = e.publisher ? ` - ${e.publisher}` : null;
    if (suffix && title.endsWith(suffix)) title = title.slice(0, -suffix.length);
    // The description only repeats the title and the publisher.
    return { ...e, title, summary: '' };
  });
}

// --- OpenAlex (research papers) -------------------------------------------

export function openAlexUrl(source, { since, until, perPage }) {
  // title_and_abstract.search is far more precise than `search`, which also
  // looks in full texts. Commas separate filters, so none may be in the query.
  const query = source.query.replace(/,/g, ' ');
  const params = new URLSearchParams({
    filter: `title_and_abstract.search:${query},from_publication_date:${since},to_publication_date:${until}`,
    sort: 'publication_date:desc',
    'per-page': String(Math.min(perPage, 100)),
    select: 'id,display_name,publication_date,doi,primary_location,type,authorships,abstract_inverted_index',
  });
  if (process.env.OPENALEX_API_KEY) params.set('api_key', process.env.OPENALEX_API_KEY);
  if (process.env.OPENALEX_EMAIL) params.set('mailto', process.env.OPENALEX_EMAIL);
  return `https://api.openalex.org/works?${params}`;
}

export function rebuildAbstract(index) {
  if (!index || typeof index !== 'object') return '';
  const words = [];
  for (const [word, positions] of Object.entries(index)) for (const p of positions) words[p] = word;
  return words.filter(Boolean).join(' ');
}

export function openAlexEntry(w) {
  const loc = w.primary_location || {};
  const names = (w.authorships || []).map((a) => a?.author?.display_name).filter(Boolean);
  const author = names.length > 3 ? `${names.slice(0, 3).join(', ')} et al.` : names.join(', ');
  return {
    title: w.display_name || '',
    url: w.doi || loc.landing_page_url || w.id,
    date: w.publication_date ? `${w.publication_date}T00:00:00.000Z` : null,
    summary: truncate(rebuildAbstract(w.abstract_inverted_index), 1200),
    image: null,
    author,
    publisher: loc.source?.display_name || '',
    paperType: w.type || '',
  };
}

async function readOpenAlex(source, ctx) {
  const day = (d) => d.toISOString().slice(0, 10);
  const until = new Date(ctx.now);
  const since = new Date(ctx.now - Math.min(ctx.settings.max_age_days, 90) * 86400e3);
  const data = await ctx.fetchJson(openAlexUrl(source, {
    since: day(since), until: day(until), perPage: ctx.settings.per_source_limit,
  }));
  return (data.results || []).map(openAlexEntry);
}

// Some hosts refuse bursts of requests (Google News and YouTube answer 503). Requests
// to these hosts are sent one at a time, with a pause between them.
export const SLOW_HOSTS = { 'news.google.com': 2500, 'www.youtube.com': 1500 };

export function throttle(fetcher, gaps = SLOW_HOSTS, sleep = (ms) => new Promise((r) => setTimeout(r, ms))) {
  const queues = new Map();
  return (url, o) => {
    let host = '';
    try { host = new URL(url).hostname; } catch {}
    const gap = gaps[host];
    if (!gap) return fetcher(url, o);
    const previous = queues.get(host) || Promise.resolve();
    const run = previous.then(() => fetcher(url, o));
    // The next request waits for this one to end, then for the gap.
    queues.set(host, run.catch(() => {}).then(() => sleep(gap)));
    return run;
  };
}

export function defaultContext(settings, now = Date.now()) {
  const opts = { timeoutSeconds: settings.timeout_seconds };
  const patient = (url) => /^https:\/\/(news\.google\.com|www\.youtube\.com)\//.test(url);
  const text = throttle((url, o) => fetchText(url, { ...opts, ...(patient(url) ? { retries: 2, retryDelay: 8000 } : {}), ...o }));
  return {
    settings,
    now,
    fetchText: text,
    fetchJson: async (url, o) => JSON.parse(await text(url, { ...o, accept: 'application/json' })),
  };
}
