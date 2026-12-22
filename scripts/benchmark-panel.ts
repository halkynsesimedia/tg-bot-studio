import { chromium } from 'playwright';
import { join, resolve, basename } from 'node:path';
import { readFileSync, readdirSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { entrySize } from './check-bundles';

// Compare one or more production builds on the same isolated fixture. No real session,
// project data, Telegram client or remote API is used. Chromium contexts never share a cache.
const rounds = Math.max(1, Math.min(30, Number(process.env.BENCH_ROUNDS) || 7));
const dirs = (process.argv.length > 2 ? process.argv.slice(2) : ['dist/client']).map((p) =>
  resolve(p),
);
const latencyMs = 35;
const bytesPerSecond = 1_000_000;
const demo = {
  id: 'bench',
  name: 'Bench Studio',
  username: 'fixture',
  is_active: 0,
  status: 'inactive',
  subscribers: 0,
  activeModules: 0,
  miniApps: 0,
  dailyVolume: 0,
};
function api(url: string) {
  if (url === '/api/auth/me') return new Response(null, { status: 401 });
  const data: Record<string, unknown> = {
    '/api/auth/login': { token: 'benchmark-fixture' },
    '/api/auth/security-status': { isDefaultJwtSecret: false, isDefaultMasterKey: false },
    '/api/bots': [demo],
    '/api/bots/bench/settings': { timezone: 'UTC' },
    '/api/bots/bench/support/attention': null,
    '/api/bots/bench/health/alerts': { enabled: false, chatId: '' },
    '/api/bots/bench/analytics': { totalUsers: 0, activeLast7d: 0, daily: [] },
  };
  return Response.json({ success: true, data: url in data ? data[url] : [] });
}
function fixture(dir: string) {
  const files = new Map<string, { data: Uint8Array<ArrayBuffer>; mime: string }>();
  for (const name of [
    'index.html',
    ...readdirSync(join(dir, 'assets'))
      .filter((n) => /\.(js|css|woff2)$/.test(n))
      .map((n) => 'assets/' + n),
  ]) {
    const mime = name.endsWith('.js')
      ? 'text/javascript'
      : name.endsWith('.css')
        ? 'text/css'
        : name.endsWith('.woff2')
          ? 'font/woff2'
          : 'text/html';
    files.set('/' + name, { mime, data: gzipSync(readFileSync(join(dir, name)), { level: 6 }) });
  }
  return Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
    fetch(request) {
      const path = new URL(request.url).pathname;
      if (path.startsWith('/api/')) return api(path);
      const file = files.get(path.startsWith('/assets/') ? path : '/index.html');
      return file
        ? new Response(file.data, {
            headers: {
              'content-type': file.mime,
              'content-encoding': 'gzip',
              'cache-control': 'no-store',
            },
          })
        : new Response(null, { status: 404 });
    },
  });
}
function stats(rows: number[]) {
  const s = [...rows].sort((a, b) => a - b);
  return {
    median: Math.round(s[Math.floor(s.length / 2)]),
    p95: Math.round(s[Math.ceil(s.length * 0.95) - 1]),
  };
}
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH || undefined,
  args: ['--renderer-process-limit=1', '--disable-gpu'],
});
const servers = dirs.map(fixture);
const results = dirs.map(
  () =>
    [] as {
      login: number;
      bot: number;
      loginJs: number;
      totalJs: number;
      requests: number;
      calls: number;
    }[],
);
try {
  for (let round = 0; round < rounds; round++) {
    for (let step = 0; step < dirs.length; step++) {
      const i = (round + step) % dirs.length;
      const context = await browser.newContext({
        locale: 'en-US',
        viewport: { width: 1280, height: 800 },
      });
      const page = await context.newPage();
      const errors: string[] = [];
      let requests = 0,
        calls = 0;
      page.on('request', (request) => {
        requests++;
        if (new URL(request.url()).pathname.startsWith('/api/')) calls++;
      });
      page.on('pageerror', (e) => errors.push(e.message));
      try {
        const cdp = await context.newCDPSession(page);
        await cdp.send('Network.enable');
        await cdp.send('Network.emulateNetworkConditions', {
          offline: false,
          latency: latencyMs,
          downloadThroughput: bytesPerSecond,
          uploadThroughput: bytesPerSecond,
        });
        await page.goto(String(servers[i].url) + 'bots/bench', { waitUntil: 'commit' });
        const waitForPaint = async (selector: string) =>
          page.evaluate(async (selector) => {
            const start = performance.now();
            while (
              !Array.from(document.querySelectorAll(selector)).some(
                (el) => selector !== 'h1' || el.textContent === 'Bench Studio',
              )
            ) {
              if (performance.now() - start > 8000)
                throw new Error('Missing fixture element ' + selector);
              await new Promise(requestAnimationFrame);
            }
            await new Promise(requestAnimationFrame);
            const js = performance
              .getEntriesByType('resource')
              .filter((r) => r.name.endsWith('.js')) as PerformanceResourceTiming[];
            return {
              time: performance.now(),
              bytes: js.reduce((sum, r) => sum + r.encodedBodySize, 0),
            };
          }, selector);
        const login = await waitForPaint('input[type="password"]');
        await page.locator('input[type="password"]').fill('fixture');
        const submitted = await page.evaluate(() => {
          const now = performance.now();
          document.querySelector('form')!.requestSubmit();
          return now;
        });
        const bot = await waitForPaint('h1');
        if (errors.length) throw new Error(errors.join(', '));
        results[i].push({
          login: login.time,
          bot: bot.time - submitted,
          loginJs: login.bytes,
          totalJs: bot.bytes,
          requests,
          calls,
        });
      } catch (error) {
        console.error(
          'Fixture failed',
          basename(dirs[i]),
          page.url(),
          errors,
          (await page.locator('body').innerText()).slice(0, 260),
        );
        throw error;
      } finally {
        await context.close();
      }
    }
  }
  console.log(
    JSON.stringify(
      {
        rounds,
        latencyMs,
        bytesPerSecond,
        chromium: browser.version(),
        builds: dirs.map((dir, i) => ({
          name: basename(dir),
          ...entrySize(dir),
          login: stats(results[i].map((r) => r.login)),
          bot: stats(results[i].map((r) => r.bot)),
          total: stats(results[i].map((r) => r.bot + r.login)),
          loginJs: results[i][0].loginJs,
          totalJs: results[i][0].totalJs,
          requests: stats(results[i].map((r) => r.requests)),
          apiRequests: stats(results[i].map((r) => r.calls)),
        })),
      },
      null,
      2,
    ),
  );
} finally {
  for (const server of servers) server.stop(true);
  await browser.close();
}
