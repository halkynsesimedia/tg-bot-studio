import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';

/** Sum the local entry modules and static preloads requested by index.html.
 * The remotely hosted Telegram SDK is outside the application's build. */
export function entrySize(dir: string, base = '/') {
  const html = readFileSync(join(dir, 'index.html'), 'utf8');
  const assets = new Set<string>();
  for (const [tag] of html.matchAll(/<(?:script|link)\b[^>]*>/gi)) {
    if (!/^(?:<script\b|<link\b[^>]*\brel=["']modulepreload["'])/i.test(tag)) continue;
    const file = tag.match(/\b(?:src|href)=["']([^"']+)["']/i)?.[1]?.split(/[?#]/)[0];
    if (!file || /^(?:https?:)?\/\//i.test(file)) continue;
    if (!file.startsWith(base + 'assets/') || file.includes('..') || !file.endsWith('.js'))
      throw new Error('Unexpected local script URL ' + file);
    assets.add(file.slice(base.length));
  }
  if (!assets.size) throw new Error('No local scripts found in ' + dir);
  let raw = 0,
    gzip = 0;
  for (const asset of assets) {
    const bytes = readFileSync(join(dir, asset));
    raw += bytes.length;
    gzip += gzipSync(bytes, { level: 6 }).byteLength;
  }
  return { files: assets.size, raw, gzip };
}

export function budget(dir: string, baseline: number, base = '/') {
  const result = entrySize(dir, base);
  const limit = Math.floor((baseline * 105) / 100);
  return { ...result, baseline, limit, pass: result.gzip <= limit };
}

if (import.meta.main) {
  const stats = {
    dashboard: budget('dist/client', 344442),
    miniApp: budget('dist/client-tma', 77488, '/tma/'),
  };
  console.log(JSON.stringify(stats, null, 2));
  if (Object.values(stats).some((row) => !row.pass)) process.exitCode = 1;
}
