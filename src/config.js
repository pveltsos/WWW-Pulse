// Loads config/pulse.yml and checks it, so that a typo is reported with the
// line that needs fixing instead of silently producing an empty site.
import { readFile } from 'node:fs/promises';
import yaml from 'js-yaml';

export const SOURCE_TYPES = ['rss', 'youtube', 'googlenews', 'openalex'];
export const KINDS = ['news', 'post', 'video', 'paper'];
export const LANGS = ['en', 'fr'];

const DEFAULT_SETTINGS = {
  max_age_days: 120,
  max_items: 900,
  min_items_per_topic: 150,
  per_source_limit: 40,
  summary_length: 280,
  timeout_seconds: 20,
  concurrency: 6,
};

const ID = /^[a-z0-9][a-z0-9-]*$/;

export async function loadConfig(path) {
  const text = await readFile(path, 'utf8');
  return parseConfig(text);
}

export function parseConfig(text) {
  const raw = yaml.load(text) || {};
  const errors = [];
  const err = (m) => errors.push(m);

  const bilingual = (v, where) => {
    if (typeof v === 'string') return { en: v, fr: v };
    if (!v || typeof v !== 'object' || !v.en) {
      err(`${where}: give an English text (en:) and, ideally, a French one (fr:)`);
      return { en: '', fr: '' };
    }
    return { en: String(v.en), fr: String(v.fr ?? v.en) };
  };

  const site = raw.site || {};
  const config = {
    site: {
      title: bilingual(site.title ?? 'Pulse', 'site.title'),
      tagline: bilingual(site.tagline ?? '', 'site.tagline'),
      url: site.url ? String(site.url).replace(/\/+$/, '') : '',
      author: site.author ? String(site.author) : '',
      author_url: site.author_url ? String(site.author_url) : '',
      links: [],
    },
    settings: { ...DEFAULT_SETTINGS },
    topics: [],
    sources: [],
  };

  if (site.links != null && !Array.isArray(site.links)) err('site.links: must be a list');
  (Array.isArray(site.links) ? site.links : []).forEach((l, i) => {
    const where = `site.links[${i}]`;
    if (!/^https?:\/\//.test(l?.url || '')) return err(`${where}: url must start with https://`);
    config.site.links.push({ label: bilingual(l.label, `${where}.label`), url: String(l.url), new_window: l.new_window !== false });
  });

  for (const [k, v] of Object.entries(raw.settings || {})) {
    if (!(k in DEFAULT_SETTINGS)) err(`settings.${k}: unknown setting (known: ${Object.keys(DEFAULT_SETTINGS).join(', ')})`);
    else if (typeof v !== 'number' || v <= 0) err(`settings.${k}: must be a positive number`);
    else config.settings[k] = v;
  }

  const topicIds = new Set();
  (raw.topics || []).forEach((t, i) => {
    const where = `topics[${i}]${t?.id ? ` (${t.id})` : ''}`;
    if (!t || !ID.test(String(t.id ?? ''))) return err(`${where}: id must use lower-case letters, digits and dashes`);
    if (topicIds.has(t.id)) return err(`${where}: id "${t.id}" is used twice`);
    topicIds.add(t.id);
    const keywords = Array.isArray(t.keywords) ? t.keywords.map(String).filter(Boolean) : [];
    if (t.keywords != null && !Array.isArray(t.keywords)) err(`${where}: keywords must be a list`);
    config.topics.push({
      id: t.id,
      label: bilingual(t.label ?? t.id, `${where}.label`),
      color: typeof t.color === 'string' && /^#[0-9a-f]{3,8}$/i.test(t.color) ? t.color : null,
      keywords,
    });
  });
  if (!config.topics.length) err('topics: add at least one topic');

  const sourceIds = new Set();
  (raw.sources || []).forEach((s, i) => {
    const where = `sources[${i}]${s?.id ? ` (${s.id})` : ''}`;
    if (!s || !ID.test(String(s.id ?? ''))) return err(`${where}: id must use lower-case letters, digits and dashes`);
    if (sourceIds.has(s.id)) return err(`${where}: id "${s.id}" is used twice`);
    sourceIds.add(s.id);
    if (!SOURCE_TYPES.includes(s.type)) return err(`${where}: type must be one of ${SOURCE_TYPES.join(', ')}`);

    const src = {
      id: s.id,
      name: String(s.name || s.id),
      type: s.type,
      kind: s.kind ?? defaultKind(s.type),
      lang: s.lang ?? 'en',
      topics: Array.isArray(s.topics) ? s.topics.map(String) : [],
      match: s.match ?? 'all',
      exclude: Array.isArray(s.exclude) ? s.exclude.map(String).filter(Boolean) : [],
      enabled: s.enabled !== false,
    };
    if (s.exclude != null && !Array.isArray(s.exclude)) err(`${where}: exclude must be a list`);
    if (!KINDS.includes(src.kind)) err(`${where}: kind must be one of ${KINDS.join(', ')}`);
    if (!LANGS.includes(src.lang)) err(`${where}: lang must be one of ${LANGS.join(', ')}`);
    if (!['all', 'keywords'].includes(src.match)) err(`${where}: match must be "all" or "keywords"`);
    if (!src.topics.length) err(`${where}: list at least one topic`);
    for (const t of src.topics) if (!topicIds.has(t)) err(`${where}: unknown topic "${t}"`);

    if (s.type === 'rss') {
      if (!/^https?:\/\//.test(s.url || '')) err(`${where}: rss sources need a url starting with https://`);
      src.url = s.url;
    } else if (s.type === 'youtube') {
      if (s.channel_id) {
        if (!/^UC[\w-]{22}$/.test(s.channel_id)) err(`${where}: channel_id looks wrong (it starts with UC and has 24 characters)`);
        src.channel_id = s.channel_id;
      } else if (s.handle) {
        src.handle = String(s.handle).startsWith('@') ? String(s.handle) : '@' + s.handle;
      } else if (s.playlist_id) {
        src.playlist_id = String(s.playlist_id);
      } else err(`${where}: youtube sources need channel_id, handle or playlist_id`);
    } else {
      if (!s.query) err(`${where}: ${s.type} sources need a query`);
      src.query = String(s.query ?? '');
    }
    config.sources.push(src);
  });
  if (!config.sources.length) err('sources: add at least one source');

  if (errors.length) {
    const e = new Error('config/pulse.yml has problems:\n  - ' + errors.join('\n  - '));
    e.configErrors = errors;
    throw e;
  }
  return config;
}

function defaultKind(type) {
  return { youtube: 'video', openalex: 'paper', googlenews: 'news' }[type] ?? 'post';
}
