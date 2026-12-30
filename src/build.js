// The engine: reads every source, turns entries into items, tags them,
// merges them with the previous run, removes duplicates and writes the data
// file and the Atom feeds that the static site uses.
import { mkdir, writeFile, readFile, cp } from 'node:fs/promises';
import { join, dirname } from 'node:path';
import { readSource, defaultContext } from './sources.js';
import { compileTopics, tagItem } from './tagger.js';
import { atomFeed } from './atom.js';
import { hashId, isHttpUrl, titleKey, truncate, urlKey, toIsoDate } from './text.js';

const DAY = 86400e3;

// Runs `fn` over `list` with at most `limit` calls at a time.
async function pool(list, limit, fn) {
  const results = new Array(list.length);
  let next = 0;
  const workers = Array.from({ length: Math.min(limit, list.length) }, async () => {
    while (next < list.length) {
      const i = next++;
      results[i] = await fn(list[i], i);
    }
  });
  await Promise.all(workers);
  return results;
}

// Reads all enabled sources. Never throws: a failing source is reported in
// its status and the others go on.
export async function collect(config, ctx, log = () => {}) {
  const enabled = config.sources.filter((s) => s.enabled);
  const results = await pool(enabled, config.settings.concurrency, async (source) => {
    const started = Date.now();
    try {
      const entries = await readSource(source, ctx);
      log(`ok    ${source.id.padEnd(28)} ${String(entries.length).padStart(3)} entries  ${Date.now() - started}ms`);
      return { source, entries, error: null };
    } catch (e) {
      log(`FAIL  ${source.id.padEnd(28)} ${e.message}`);
      return { source, entries: [], error: e.message || String(e) };
    }
  });
  return results;
}

// Entry -> item, or null when the entry is unusable or not on topic.
export function toItem(entry, source, compiled, settings, now) {
  const title = (entry.title || '').trim();
  const url = (entry.url || '').trim();
  if (!title || !isHttpUrl(url)) return null;
  let date = toIsoDate(entry.date);
  if (date && Date.parse(date) > now + DAY) date = new Date(now).toISOString();
  const item = {
    id: hashId(urlKey(url)),
    title: truncate(title, 300),
    url,
    date,
    summary: truncate(entry.summary || '', settings.summary_length),
    image: isHttpUrl(entry.image) ? entry.image : null,
    author: truncate(entry.author || '', 120) || null,
    publisher: entry.publisher || null,
    source: source.id,
    kind: source.kind,
    lang: source.lang,
  };
  if (entry.paperType) item.paperType = entry.paperType;
  const topics = tagItem(compiled, source, item);
  if (!topics) return null;
  item.topics = topics;
  return item;
}

// Keeps one item per story. Items are compared by canonical URL and by
// title; when two match, the one from a direct source wins over Google News,
// and the topics of both are kept.
export function dedupe(items, sourcesById) {
  const rank = (it) => (sourcesById.get(it.source)?.type === 'googlenews' ? 1 : 0);
  const sorted = [...items].sort((a, b) => rank(a) - rank(b) || (Date.parse(a.date) || 0) - (Date.parse(b.date) || 0));
  const byUrl = new Map();
  const byTitle = new Map();
  const kept = [];
  for (const it of sorted) {
    const uk = urlKey(it.url);
    const tk = titleKey(it.title);
    const twin = byUrl.get(uk) || (tk.length >= 24 ? byTitle.get(tk) : undefined);
    if (twin) {
      twin.topics = [...new Set([...twin.topics, ...it.topics])];
      if (!twin.image && it.image) twin.image = it.image;
      if (!twin.summary && it.summary) twin.summary = it.summary;
      continue;
    }
    byUrl.set(uk, it);
    if (tk.length >= 24) byTitle.set(tk, it);
    kept.push(it);
  }
  return kept;
}

// Keeps the newest `max` items, plus, for each topic, its newest `perTopic`
// items, so that a busy topic (AI) cannot push a quiet one (DPGs) off the
// site. `sorted` is newest first.
export function limit(sorted, max, perTopic = 0) {
  const seen = new Map();
  return sorted.filter((it, i) => {
    let keep = i < max;
    for (const t of it.topics) {
      const n = (seen.get(t) || 0) + 1;
      seen.set(t, n);
      if (n <= perTopic) keep = true;
    }
    return keep;
  });
}

// Combines this run's results with the items of the previous run, so the
// site keeps a history longer than what each feed shows at a time.
export function assemble(config, results, previous, now = Date.now()) {
  const compiled = compileTopics(config.topics);
  const sourcesById = new Map(config.sources.map((s) => [s.id, s]));
  const prevItems = Array.isArray(previous?.items) ? previous.items : [];
  const prevById = new Map(prevItems.map((it) => [it.id, it]));
  const prevStatus = new Map((previous?.sources || []).map((s) => [s.id, s]));
  const nowIso = new Date(now).toISOString();

  const fresh = [];
  const status = [];
  for (const { source, entries, error } of results) {
    let count = 0;
    for (const entry of entries.slice(0, config.settings.per_source_limit)) {
      const item = toItem(entry, source, compiled, config.settings, now);
      if (!item) continue;
      const before = prevById.get(item.id);
      // Entries without a date keep the date they were first seen.
      item.date = item.date || before?.date || nowIso;
      fresh.push(item);
      count++;
    }
    const last = prevStatus.get(source.id);
    status.push({
      id: source.id,
      name: source.name,
      type: source.type,
      kind: source.kind,
      lang: source.lang,
      ok: !error,
      error: error || null,
      items: count,
      lastSuccess: error ? last?.lastSuccess ?? null : nowIso,
    });
  }

  // Previous items whose source still exists and is enabled are kept, and
  // tagged again so that keyword changes apply to the whole history.
  const carried = [];
  const freshIds = new Set(fresh.map((i) => i.id));
  for (const old of prevItems) {
    const source = sourcesById.get(old.source);
    if (!source || !source.enabled || freshIds.has(old.id)) continue;
    const topics = tagItem(compiled, source, old);
    if (!topics) continue;
    carried.push({ ...old, kind: source.kind, lang: source.lang, topics });
  }

  const cutoff = now - config.settings.max_age_days * DAY;
  const sorted = dedupe([...fresh, ...carried], sourcesById)
    .filter((it) => Date.parse(it.date) >= cutoff)
    .sort((a, b) => Date.parse(b.date) - Date.parse(a.date) || a.title.localeCompare(b.title));
  const items = limit(sorted, config.settings.max_items, config.settings.min_items_per_topic);

  const counts = Object.fromEntries(config.topics.map((t) => [t.id, 0]));
  for (const it of items) for (const t of it.topics) counts[t] = (counts[t] || 0) + 1;

  return {
    generated: nowIso,
    site: config.site,
    topics: config.topics.map((t) => ({ id: t.id, label: t.label, color: t.color, count: counts[t.id] || 0 })),
    sources: status.concat(
      config.sources.filter((s) => !s.enabled).map((s) => ({
        id: s.id, name: s.name, type: s.type, kind: s.kind, lang: s.lang, ok: null, error: 'disabled', items: 0, lastSuccess: null,
      })),
    ),
    items,
  };
}

export async function loadPrevious(location, log = () => {}) {
  if (!location) return null;
  try {
    const text = /^https?:\/\//.test(location)
      ? await (await fetch(location, { signal: AbortSignal.timeout(20000) })).text()
      : await readFile(location, 'utf8');
    const data = JSON.parse(text);
    log(`previous data: ${data.items?.length ?? 0} items from ${location}`);
    return data;
  } catch (e) {
    log(`previous data not loaded (${e.message}); starting fresh`);
    return null;
  }
}

// Writes the site: static files from site/, then data/feed.json and feeds/.
export async function writeSite({ config, data, outDir, siteDir }) {
  await mkdir(outDir, { recursive: true });
  if (siteDir) await cp(siteDir, outDir, { recursive: true });
  await mkdir(join(outDir, 'data'), { recursive: true });
  await mkdir(join(outDir, 'feeds'), { recursive: true });
  await writeFile(join(outDir, 'data', 'feed.json'), JSON.stringify(data));

  const names = new Map(data.sources.map((s) => [s.id, s.name]));
  const withName = data.items.map((it) => ({ ...it, sourceName: names.get(it.source) }));
  const feeds = [{ path: 'feeds/all.xml', title: config.site.title.en, items: withName }];
  for (const t of config.topics) {
    feeds.push({
      path: `feeds/${t.id}.xml`,
      title: `${config.site.title.en} — ${t.label.en}`,
      items: withName.filter((it) => it.topics.includes(t.id)),
    });
  }
  for (const f of feeds) {
    const file = join(outDir, f.path);
    await mkdir(dirname(file), { recursive: true });
    await writeFile(file, atomFeed({ config, title: f.title, selfPath: f.path, items: f.items.slice(0, 60), updated: data.generated }));
  }
  return feeds.map((f) => f.path);
}

export async function build({ config, outDir, siteDir, previous, ctx, log = console.log }) {
  const context = ctx || defaultContext(config.settings);
  const results = await collect(config, context, log);
  const data = assemble(config, results, previous, context.now);
  await writeSite({ config, data, outDir, siteDir });
  return data;
}
