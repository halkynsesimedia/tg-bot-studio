import { chromium, type Page } from 'playwright';
import { mkdtemp, mkdir, readFile, writeFile, copyFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { groups, screens, type Screen } from '../../website/catalog';
import { fixture, date } from './fixtures';

const root = path.resolve(import.meta.dir, '../..');
const output = path.join(root, 'website/public/screens');
const staging = await mkdtemp(path.join(tmpdir(), 'studio-gallery-'));
const origin = 'https://studio.example';
const selected = process.argv.slice(2);
const pending = screens.filter((screen) => !selected.length || selected.includes(screen.id));
if (selected.some((id) => !screens.some((s) => s.id === id))) throw Error('Unknown screen id');
const browser = await chromium.launch({
  args: ['--renderer-process-limit=1', '--disable-gpu'],
  executablePath: process.env.CHROMIUM_PATH || undefined,
});

async function capture(screen: Screen) {
  const viewport = screen.mobile ? { width: 412, height: 860 } : { width: 1420, height: 900 };
  const context = await browser.newContext({
    viewport,
    locale: 'en-US',
    timezoneId: 'UTC',
    reducedMotion: 'reduce',
    serviceWorkers: 'block',
  });
  try {
    const errors = new Set<string>();
    await context.addInitScript(() => {
      if (location.origin !== 'https://studio.example') return;
      localStorage.setItem('studio_language', 'en');
      if (location.pathname.startsWith('/tma/') || location.search.includes('tg_admin')) {
        Object.assign(window, {
          Telegram: {
            WebApp: {
              initData: 'gallery-fixture',
              initDataUnsafe: { user: { id: 101, first_name: 'Morgan', username: 'morgan_reed' } },
              themeParams: {},
              colorScheme: 'light',
              ready() {},
              expand() {},
            },
          },
        });
      }
    });
    await context.route('**/*', async (route) => {
      const url = new URL(route.request().url());
      const pathname = url.pathname;
      if (url.hostname === 'telegram.org')
        return route.fulfill({ contentType: 'text/javascript', body: '' });
      if (url.hostname === 'reading.example')
        return route.fulfill({
          contentType: 'text/html',
          body: '<html lang="en"><body style="background:#eee8d8;color:#243c34;padding:24px;font:18px Georgia"><small>ATLAS WORKSHOP</small><h1>The reading room</h1><hr><h2>Field notes</h2><p>Weekly observations from our community of makers.</p><h3>Inside the workshop</h3><p>Discover the materials, sketches and conversations behind our latest projects.</p></body></html>',
        });
      if (url.origin !== origin) return route.abort();
      try {
        if (pathname.endsWith('/avatar') || pathname.endsWith('/chat-avatar'))
          return route.fulfill({ status: 404, body: '' });
        if (pathname.endsWith('/stream'))
          return route.fulfill({ contentType: 'text/event-stream', body: ': ready\n\n' });
        if (pathname.startsWith('/api/')) {
          if (screen.id === 'login' && pathname === '/api/auth/me')
            return route.fulfill({ status: 401, json: { success: false } });
          const data = fixture(url);
          if (data === undefined) throw Error('No fixture for ' + pathname);
          return route.fulfill({ json: { success: true, data } });
        }
        const tma = pathname.startsWith('/tma/');
        const file = pathname.match(/\/assets\/[\w.-]+$/)?.[0] || '/index.html';
        return await route.fulfill({
          path: path.join(root, 'dist', tma ? 'client-tma' : 'client', file),
        });
      } catch (e) {
        errors.add(String(e));
        return route.fulfill({ status: 500, body: 'Missing fixture' });
      }
    });
    const page = await context.newPage();
    page.setDefaultTimeout(20000);
    page.on('pageerror', (err) => errors.add(err.message));
    page.on('console', (msg) => {
      if (msg.text().includes('Dashboard render error:')) errors.add(msg.text().slice(0, 240));
    });
    await page.clock.setFixedTime(new Date(date));
    await page.goto(origin + screen.path, { waitUntil: 'networkidle' });
    await page.locator('h1,h2,h3,main').first().waitFor({ state: 'attached' });
    await prepare(page, screen);
    await page.waitForLoadState('networkidle');
    await page.evaluate(() => document.fonts.ready);
    if (errors.size) throw Error([...errors].join('\n'));
    if (new URL(page.url()).pathname !== new URL(screen.path, origin).pathname)
      throw Error('Unexpected redirect: ' + page.url());
    const modal = await page.getByRole('dialog').count();
    if (!modal && !screen.mobile) {
      // The desktop shell scrolls its main pane rather than the document.
      await page.addStyleTag({
        content:
          '#main-content {height:auto!important;min-height:100vh;overflow:visible!important}',
      });
    }
    const image = await page.screenshot({
      path: path.join(staging, screen.id + '.jpg'),
      fullPage: !modal,
      quality: 85,
      animations: 'disabled',
    });
    // Keep the gallery index light on phones; full images are always available on detail pages.
    const preview = await page.evaluate(async (encoded) => {
      const bitmap = await createImageBitmap(
        await (await fetch('data:image/jpeg;base64,' + encoded)).blob(),
      );
      const width = Math.min(bitmap.width, 540);
      const sourceHeight = Math.min(bitmap.height, bitmap.width * 1.5);
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = Math.round((sourceHeight * width) / bitmap.width);
      canvas
        .getContext('2d')!
        .drawImage(bitmap, 0, 0, bitmap.width, sourceHeight, 0, 0, canvas.width, canvas.height);
      return canvas.toDataURL('image/webp', 0.82).split(',')[1];
    }, image.toString('base64'));
    await writeFile(path.join(staging, screen.id + '.webp'), Buffer.from(preview, 'base64'));
    console.log('Captured ' + screen.id);
  } finally {
    await context.close();
  }
}
async function prepare(page: Page, screen: Screen) {
  if (screen.id === 'dashboard') {
    const sidebar = page.getByRole('navigation', { name: 'Primary', exact: true });
    const search = sidebar.getByRole('textbox', { name: 'Search modules…' });
    for (const [key, name] of [
      ['scheduler', 'Channel Post Scheduler'],
      ['night-mode', 'Night mode'],
    ]) {
      await search.fill(key);
      await sidebar
        .getByRole('button', { name: 'Pin ' + name + ' to workspace', exact: true })
        .click();
      await search.clear();
    }
  }
  const buttons: Record<string, string> = {
    'add-bot': 'Add Bot',
    diagnostics: 'Bot Diagnostics & Health',
    presets: 'Apply Preset',
    simulator: 'Live Bot Simulator',
    'module-help': 'Help',
    'schedule-editor': 'Schedule post',
    'drip-editor': 'Create message series',
    'menu-editor': 'Add',
    'giveaway-editor': 'Create giveaway',
    'mini-form': 'Workshop registration',
    'mini-shop': 'Field shop',
  };
  if (buttons[screen.id])
    await page.getByRole('button', { name: buttons[screen.id], exact: true }).first().click();
  if (screen.id === 'clone' || screen.id === 'bot-templates') {
    await page.getByRole('button', { name: 'More actions' }).click();
    await page
      .getByRole('menuitem', {
        name: screen.id === 'clone' ? 'Clone Bot' : 'Templates',
        exact: true,
      })
      .click();
  }
  if (screen.id === 'schedule-editor') {
    const picker = page.getByRole('dialog').getByRole('combobox', { name: 'Groups and channels' });
    await picker.click();
    await page.getByRole('option', { name: /Workshop Commons/ }).click();
    await page.getByRole('option', { name: /Atlas Bulletin/ }).click();
    await page.keyboard.press('Escape');
  }
  const examples: Record<string, [string, string][]> = {
    'form-builder': [['Name', 'Summer workshop registration']],
    'schedule-editor': [
      ['Message text', 'Our next workshop begins Thursday at 10. Bring your field notebook.'],
    ],
    'giveaway-editor': [
      ['Title', 'Summer notebook draw'],
      ['Prize details', 'Two field notebooks from the Atlas team.'],
    ],
    'drip-editor': [['Campaign name', 'Your first week at Atlas']],
    'menu-editor': [
      ['Title', 'Community reading room'],
      ['URL', 'https://atlas.example/reading-room'],
    ],
  };
  for (const [label, value] of examples[screen.id] || [])
    await page.getByRole('dialog').getByRole('textbox', { name: label, exact: true }).fill(value);
  if (screen.id === 'mini-form') await page.getByRole('tab', { name: /form/i }).click();
  if (screen.id === 'inbound-hooks' || screen.id === 'delivery-log')
    await page
      .getByRole('tab', { name: screen.id === 'inbound-hooks' ? 'Inbound' : 'Delivery log' })
      .click();
  const extra: Record<string, string> = {
    'operator-menu': 'Search modules and options',
    'operator-preferences': 'Personalize interface',
    'asset-picker': 'Add asset',
    'member-record': 'Edit Morgan',
    'scan-wizard': 'Add account',
  };
  if (extra[screen.id])
    await page.getByRole('button', { name: extra[screen.id], exact: true }).first().click();
  if (screen.id === 'broadcast-review') {
    await page
      .getByRole('textbox', { name: 'Message text', exact: true })
      .fill('Registration for Thursday’s workshop is open. Reserve your place in the member app.');
    await page.getByRole('button', { name: 'Review announcement' }).click();
  }
  if (screen.id === 'app-product') await page.getByText('Field notebook', { exact: true }).click();
  if (screen.id === 'app-cart') {
    await page.getByRole('button', { name: 'Add', exact: true }).first().click();
    await page.getByRole('button', { name: 'View cart' }).click();
  }
  if (screen.id === 'flow-canvas')
    await page.getByText('Workshop orientation', { exact: true }).click();
  if (screen.id === 'app-standings')
    await page.getByRole('button', { name: 'Chat standings' }).click();
}
try {
  const failures = [];
  for (const screen of pending) {
    try {
      await capture(screen);
    } catch (err) {
      failures.push(screen.id + ': ' + err);
      console.error(failures.at(-1));
    }
  }
  if (failures.length) throw Error(failures.join('\n'));
  await mkdir(output, { recursive: true });
  await mkdir(path.join(output, 'preview'), { recursive: true });
  for (const screen of pending)
    await copyFile(
      path.join(staging, screen.id + '.webp'),
      path.join(output, 'preview', screen.id + '.webp'),
    );
  for (const screen of pending)
    await copyFile(path.join(staging, screen.id + '.jpg'), path.join(output, screen.id + '.jpg'));
  const readmePath = path.join(root, 'README.md');
  const readme = await readFile(readmePath, 'utf8');
  const marker = /<!-- studio-gallery:start -->[\s\S]*?<!-- studio-gallery:end -->/;
  if (!marker.test(readme)) throw Error('Missing README gallery markers');
  const gallery = Object.entries(groups)
    .map(([key, title]) => {
      const group = screens.filter((s) => s.group === key);
      return (
        '<details>\n<summary>' +
        title +
        ' (' +
        group.length +
        ')</summary>\n\n' +
        group
          .map(
            (s) =>
              '#### ' +
              s.title +
              '\n\n' +
              s.description +
              '\n\n![' +
              s.title +
              '](website/public/screens/' +
              s.id +
              '.jpg)',
          )
          .join('\n\n') +
        '\n\n</details>'
      );
    })
    .join('\n\n');
  await writeFile(
    readmePath,
    readme.replace(
      marker,
      '<!-- studio-gallery:start -->\n' + gallery + '\n<!-- studio-gallery:end -->',
    ),
  );
} finally {
  await browser.close();
  await rm(staging, { recursive: true, force: true });
}
