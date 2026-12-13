#!/usr/bin/env node
// Command line for the aggregator.
//
//   node bin/pulse.js build [--out public] [--previous URL|FILE]
//   node bin/pulse.js check [--source ID]
//   node bin/pulse.js serve [--out public] [--port 8080]
//   node bin/pulse.js discover https://example.org @YouTubeHandle ...
import { fileURLToPath } from 'node:url';
import { dirname, join, resolve, extname, normalize, sep } from 'node:path';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { loadConfig } from '../src/config.js';
import { build, loadPrevious, collect, assemble } from '../src/build.js';
import { defaultContext } from '../src/sources.js';
import { discover } from '../src/discover.js';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');

function args(argv) {
  const out = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--')) {
      const [k, v] = a.slice(2).split('=');
      out[k] = v ?? (argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[++i] : true);
    } else out._.push(a);
  }
  return out;
}

async function main() {
  const opts = args(process.argv.slice(2));
  const command = opts._[0] || 'build';
  const configPath = resolve(opts.config || join(root, 'config', 'pulse.yml'));

  let config;
  try {
    config = await loadConfig(configPath);
  } catch (e) {
    console.error(e.message);
    process.exit(2);
  }

  if (command === 'build') {
    const outDir = resolve(opts.out || join(root, 'public'));
    const previous = await loadPrevious(opts.previous || process.env.PULSE_PREVIOUS, console.log);
    const data = await build({ config, outDir, siteDir: join(root, 'site'), previous });
    const failed = data.sources.filter((s) => s.ok === false);
    console.log(`\n${data.items.length} items written to ${outDir}`);
    for (const t of data.topics) console.log(`  ${t.label.en.padEnd(32)} ${t.count}`);
    if (failed.length) console.log(`\n${failed.length} source(s) failed: ${failed.map((s) => s.id).join(', ')}`);
    if (data.items.length === 0) {
      console.error('No items at all: refusing to publish an empty site.');
      process.exit(1);
    }
    return;
  }

  if (command === 'check') {
    console.log(`config OK: ${config.topics.length} topics, ${config.sources.length} sources\n`);
    const only = opts.source ? config.sources.filter((s) => s.id === opts.source) : config.sources;
    if (!only.length) {
      console.error(`no source with id "${opts.source}"`);
      process.exit(2);
    }
    const ctx = { ...defaultContext(config.settings), note: (m) => console.log(`note  ${m}`) };
    const results = await collect({ ...config, sources: only }, ctx, console.log);
    const data = assemble({ ...config, sources: only }, results, null, ctx.now);
    console.log('\nItems kept per source (after topic filtering and age limit):');
    for (const s of data.sources) {
      const mine = data.items.filter((it) => it.source === s.id);
      console.log(`  ${s.id.padEnd(28)} ${s.ok === false ? 'FAILED  ' + s.error : String(mine.length).padStart(3)}`);
      if (opts.source) for (const it of mine.slice(0, 10)) console.log(`      ${it.date.slice(0, 10)}  [${it.topics.join(', ')}]  ${it.title}`);
    }
    const failed = data.sources.filter((s) => s.ok === false).length;
    if (failed && opts.strict) process.exit(1);
    return;
  }

  if (command === 'discover') {
    const targets = opts._.slice(1);
    if (!targets.length) {
      console.error('give one or more website addresses or YouTube handles, e.g. discover https://example.org @SomeChannel');
      process.exit(2);
    }
    const ctx = defaultContext(config.settings);
    for (const t of targets) await discover(t, ctx);
    return;
  }

  if (command === 'serve') {
    const outDir = resolve(opts.out || join(root, 'public'));
    const port = Number(opts.port || 8080);
    const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.xml': 'application/atom+xml', '.svg': 'image/svg+xml' };
    createServer(async (req, res) => {
      const path = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname)).replace(/^([/\\])+/, '');
      const file = join(outDir, path.endsWith(sep) || path === '' ? join(path, 'index.html') : path);
      if (!file.startsWith(outDir)) return res.writeHead(403).end();
      try {
        const body = await readFile(file);
        res.writeHead(200, { 'Content-Type': types[extname(file)] || 'application/octet-stream' }).end(body);
      } catch {
        res.writeHead(404).end('not found');
      }
    }).listen(port, () => console.log(`serving ${outDir} at http://localhost:${port}/`));
    return;
  }

  console.error(`unknown command "${command}" (use build, check, discover or serve)`);
  process.exit(2);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
