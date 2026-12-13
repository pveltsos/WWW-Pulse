// Finds the feeds a website offers, and the channel id behind a YouTube
// handle, to help add sources to config/pulse.yml.
//
//   node bin/pulse.js discover https://example.org @SomeChannel
import { parseFeed } from './feed-parser.js';
import { findChannelId } from './sources.js';

const COMMON_PATHS = ['/feed/', '/rss.xml', '/feed.xml', '/atom.xml', '/index.xml', '/rss/', '/blog/feed/', '/blog/rss.xml', '/news/feed/', '/en/feed/'];

// <link rel="alternate" type="application/rss+xml" href="..."> tags.
export function feedLinks(html, base) {
  const found = [];
  for (const tag of html.match(/<link\b[^>]*>/gi) || []) {
    const attr = (name) => (tag.match(new RegExp(`${name}\\s*=\\s*["']([^"']+)["']`, 'i')) || [])[1];
    const rel = (attr('rel') || '').toLowerCase();
    const type = (attr('type') || '').toLowerCase();
    const href = attr('href');
    if (!href || !rel.split(/\s+/).includes('alternate')) continue;
    if (!/(rss|atom)\+xml|application\/xml|text\/xml/.test(type)) continue;
    try {
      found.push({ url: new URL(href.replace(/&amp;/g, '&'), base).href, title: attr('title') || '' });
    } catch {}
  }
  return found;
}

async function tryFeed(url, ctx) {
  try {
    const entries = parseFeed(await ctx.fetchText(url, { accept: 'application/rss+xml, application/atom+xml, application/xml, text/xml, */*;q=0.5', retries: 0 }));
    const latest = entries.map((e) => e.date).filter(Boolean).sort().pop();
    return { url, ok: true, entries: entries.length, latest: latest?.slice(0, 10) || '?', sample: entries[0]?.title || '' };
  } catch (e) {
    return { url, ok: false, error: e.message };
  }
}

export async function discover(target, ctx, log = console.log) {
  if (target.startsWith('@') || /youtube\.com\//.test(target)) {
    const url = target.startsWith('@') ? `https://www.youtube.com/${target}` : target;
    try {
      const id = findChannelId(await ctx.fetchText(url, { accept: 'text/html', retries: 0 }));
      if (!id) return log(`NONE  ${target}: no channel id found`);
      const feed = await tryFeed(`https://www.youtube.com/feeds/videos.xml?channel_id=${id}`, ctx);
      log(`YT    ${target}  channel_id: ${id}  ${feed.ok ? `${feed.entries} videos, latest ${feed.latest}: ${feed.sample}` : feed.error}`);
    } catch (e) {
      log(`FAIL  ${target}: ${e.message}`);
    }
    return;
  }

  let html = '';
  let base = target;
  try {
    html = await ctx.fetchText(target, { accept: 'text/html', retries: 0 });
  } catch (e) {
    log(`FAIL  ${target}: ${e.message}`);
  }
  // The address itself may already be a feed.
  if (/^\s*<\?xml|<rss[\s>]|<feed[\s>]/i.test(html.slice(0, 500))) {
    const f = await tryFeed(target, ctx);
    log(f.ok ? `FEED  ${f.url}  ${f.entries} entries, latest ${f.latest}: ${f.sample}` : `FAIL  ${f.url}: ${f.error}`);
    return;
  }
  const candidates = new Map();
  for (const l of feedLinks(html, base)) candidates.set(l.url, l.title);
  // Comment feeds are rarely wanted.
  for (const url of [...candidates.keys()]) if (/comments/i.test(url)) candidates.delete(url);
  if (!candidates.size) {
    const origin = new URL(target).origin;
    const path = new URL(target).pathname.replace(/\/$/, '');
    for (const p of COMMON_PATHS) {
      candidates.set(origin + p, '(guessed)');
      if (path) candidates.set(origin + path + p.replace(/^\/(blog|news|en)\//, '/'), '(guessed)');
    }
  }
  let any = false;
  for (const [url, title] of candidates) {
    const f = await tryFeed(url, ctx);
    if (f.ok) {
      any = true;
      log(`FEED  ${f.url}  ${title ? `"${title}" ` : ''}${f.entries} entries, latest ${f.latest}: ${f.sample}`);
    }
  }
  if (!any) log(`NONE  ${target}: no working feed found (try a Google News source with site:${new URL(target).hostname.replace(/^www\./, '')})`);
}
