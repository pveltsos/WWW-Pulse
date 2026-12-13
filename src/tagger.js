// Tags items with topics by looking for each topic's keywords in the title
// and summary.
//
// Rules (also described in config/pulse.yml):
//   - whole words only: "AI" does not match "said"
//   - case and accents are ignored, except for keywords written in CAPITALS
//     (AI, DPI, IA), which only match in capitals
//   - a space in a keyword also matches a dash: "open source" = "open-source"
import { fold } from './text.js';

const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const stripAccents = (s) => String(s).normalize('NFD').replace(/[̀-ͯ]/g, '');

function isCapitals(k) {
  return /\p{Lu}/u.test(k) && k === k.toUpperCase();
}

function compileKeyword(keyword) {
  const caseSensitive = isCapitals(keyword);
  const base = caseSensitive ? stripAccents(keyword) : fold(keyword);
  const body = base.trim().split(/[\s-]+/).map(escape).join('[\\s\\-\\u2010-\\u2014]+');
  const re = new RegExp(`(?<![\\p{L}\\p{N}])${body}(?![\\p{L}\\p{N}])`, 'u');
  return { re, caseSensitive };
}

export function compileTopics(topics) {
  return topics.map((t) => ({ id: t.id, matchers: t.keywords.map(compileKeyword) }));
}

// Returns the ids of the topics whose keywords appear in the text.
export function matchTopics(compiled, text) {
  const plain = stripAccents(text);
  const folded = plain.toLowerCase();
  const found = [];
  for (const t of compiled) {
    if (t.matchers.some((m) => m.re.test(m.caseSensitive ? plain : folded))) found.push(t.id);
  }
  return found;
}

// Decides whether an item from `source` is kept, and which topics it gets.
// Returns null when the item should be dropped.
export function tagItem(compiled, source, item) {
  const matched = matchTopics(compiled, `${item.title} ${item.summary || ''}`);
  if (source.match === 'keywords') {
    if (!matched.some((t) => source.topics.includes(t))) return null;
    return order(compiled, matched);
  }
  return order(compiled, [...new Set([...source.topics, ...matched])]);
}

// Topics in the order of the config file.
function order(compiled, ids) {
  return compiled.map((t) => t.id).filter((id) => ids.includes(id));
}
