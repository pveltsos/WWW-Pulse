// Writes Atom feeds of the aggregated items, so that the site can itself be
// followed in a feed reader (one feed for everything, one per topic).
const esc = (s) => String(s ?? '')
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
  // Characters that XML 1.0 does not allow.
  .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '');

export function atomFeed({ config, title, selfPath, items, updated }) {
  const base = config.site.url || '';
  const self = base ? `${base}/${selfPath}` : selfPath;
  const entries = items.map((it) => {
    const by = [it.publisher, it.author].filter(Boolean).join(' · ') || it.sourceName;
    return `  <entry>
    <id>${esc(it.url)}</id>
    <title>${esc(it.title)}</title>
    <link href="${esc(it.url)}"/>
    <updated>${esc(it.date)}</updated>
    <author><name>${esc(by)}</name></author>
${it.topics.map((t) => `    <category term="${esc(t)}"/>`).join('\n')}
${it.summary ? `    <summary>${esc(it.summary)}</summary>\n` : ''}  </entry>`;
  });
  return `<?xml version="1.0" encoding="utf-8"?>
<feed xmlns="http://www.w3.org/2005/Atom">
  <title>${esc(title)}</title>
  <id>${esc(self)}</id>
  <link rel="self" href="${esc(self)}"/>
  ${base ? `<link href="${esc(base)}/"/>` : ''}
  <updated>${esc(updated)}</updated>
  <author><name>${esc(config.site.author || config.site.title.en)}</name></author>
  <generator>WWW-Pulse</generator>
${entries.join('\n')}
</feed>
`;
}
