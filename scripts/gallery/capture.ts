import { chromium, type Page } from 'playwright';
import { mkdtemp, mkdir, readFile, writeFile, copyFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { groups, screens, type Screen } from '../../website/catalog';
import { fixture, date } from './fixtures';
import en from '../../src/client/src/i18n/locales/en.json';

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
        if (pathname === '/api/bots/harbor/avatar')
          return route.fulfill({ path: path.join(import.meta.dir, 'harbor.webp') });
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
    // Capture losslessly in memory. Encode both sizes from the original pixels.
    const image = await page.screenshot({ fullPage: !modal, animations: 'disabled' });
    const { full, preview } = await page.evaluate(async (encoded) => {
      const bitmap = await createImageBitmap(
        await (await fetch('data:image/png;base64,' + encoded)).blob(),
      );
      const canvas = document.createElement('canvas');
      const context = canvas.getContext('2d')!;
      function encode(width: number, sourceHeight: number, quality: number) {
        canvas.width = width;
        canvas.height = Math.round((sourceHeight * width) / bitmap.width);
        context.drawImage(
          bitmap,
          0,
          0,
          bitmap.width,
          sourceHeight,
          0,
          0,
          canvas.width,
          canvas.height,
        );
        const data = canvas.toDataURL('image/webp', quality);
        if (!data.startsWith('data:image/webp;base64,')) throw Error('WebP encoding failed');
        return data.split(',')[1];
      }
      // A WebP edge cannot exceed 16,383 pixels. Fit long settings pages without cropping.
      const maxEdge = 16383;
      const scale = Math.min(1, maxEdge / Math.max(bitmap.width, bitmap.height));
      const full = encode(Math.max(1, Math.floor(bitmap.width * scale)), bitmap.height, 0.9);
      const preview = encode(
        Math.min(bitmap.width, 540),
        Math.min(bitmap.height, bitmap.width * 1.5),
        0.82,
      );
      bitmap.close();
      return { full, preview };
    }, image.toString('base64'));
    await writeFile(path.join(staging, screen.id + '.webp'), Buffer.from(full, 'base64'));
    await writeFile(
      path.join(staging, 'preview', screen.id + '.webp'),
      Buffer.from(preview, 'base64'),
    );
    console.log('Captured ' + screen.id);
  } finally {
    await context.close();
  }
}
async function prepare(page: Page, screen: Screen) {
  if (screen.id === 'ai-assistant') {
    const usage = page.locator('.MuiCard-root').filter({ hasText: en.aiDocs.title });
    await usage.getByText(en.aiDocs.groupUsage, { exact: true }).waitFor();
    await usage.getByRole('button', { name: en.aiDocs.refreshUsage, exact: true }).waitFor();
    await usage.getByRole('columnheader', { name: en.aiDocs.missingTokens, exact: true }).waitFor();
    if (/\p{Script=Cyrillic}/u.test(await usage.innerText()))
      throw Error('Unexpected Russian text in the English AI usage panel');
    const switches = page.locator('main .MuiSwitch-root input[aria-describedby]:visible');
    await switches.first().waitFor();
    const spaced = await switches.evaluateAll(
      (inputs) =>
        inputs.length >= 3 &&
        inputs.every((input) => {
          const label = (input as HTMLInputElement).labels?.[0];
          const help = document.getElementById(input.getAttribute('aria-describedby') ?? '');
          const row = label?.parentElement?.parentElement;
          if (!row || !label || !help) return false;
          const above = row.previousElementSibling?.getBoundingClientRect().bottom;
          const below = row.nextElementSibling?.getBoundingClientRect().top;
          return (
            (above === undefined || label.getBoundingClientRect().top - above >= 10) &&
            (below === undefined || below - help.getBoundingClientRect().bottom >= 10) &&
            row.scrollWidth <= row.clientWidth + 1
          );
        }),
    );
    if (!spaced) throw Error('Crowded assistant switch rows or missing labels');
  }
  if (screen.id === 'telegram-tools') {
    await page.getByRole('button', { name: 'Telegram tools', exact: true }).click();
    await page.getByRole('button', { name: 'Reply', exact: true }).first().click();
    await page
      .getByRole('dialog')
      .locator('textarea:visible')
      .first()
      .fill('Yes! We will share the slides and the recording here after the session.');
  }
  if (screen.id === 'fleet') {
    // Show a loaded bot photo and the default icon side by side.
    const photo = page.locator('main a[href="/bots/harbor"] img[src="/api/bots/harbor/avatar"]');
    await photo.evaluate((image: HTMLImageElement) => image.decode());
    await page.locator('main a[href="/bots/atlas"] .MuiAvatar-root > svg').waitFor();
  }
  if (screen.id === 'dashboard') {
    // Measure the rendered insets so MUI's outlined icon margins cannot crowd the border again.
    const features = page.locator('main .MuiChip-clickable');
    await features.first().waitFor();
    const crowded = await features.evaluateAll((chips) =>
      chips.some((chip) => {
        const icon = chip.querySelector('.MuiChip-icon')?.getBoundingClientRect();
        const label = chip.querySelector('.MuiChip-label');
        if (!icon || !label) return true;
        const box = chip.getBoundingClientRect();
        const text = label.getBoundingClientRect();
        const padding = getComputedStyle(label);
        const left = icon.left - box.left;
        const right = box.right - text.right + parseFloat(padding.paddingRight);
        const gap = text.left - icon.right + parseFloat(padding.paddingLeft);
        return (
          left < 6 ||
          Math.abs(left - right) > 1 ||
          gap < 4 ||
          label.scrollWidth > label.clientWidth + 1
        );
      }),
    );
    if (crowded) throw Error('Active feature chip spacing or label overflow');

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
    'schedule-editor': 'Schedule post',
    'drip-editor': 'Create message series',
    'menu-editor': 'Add',
    'giveaway-editor': 'Create giveaway',
    'mini-form': 'Workshop registration',
    'mini-shop': 'Field shop',
  };
  if (screen.id === 'quick-reply') {
    await page.getByRole('dialog').getByRole('button', { name: 'Use an example' }).click();
  }
  if (screen.id === 'module-help') {
    await page.getByRole('button', { name: /^How to use / }).click();
    await page.getByRole('dialog').getByRole('tabpanel').waitFor();
  }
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
    await page.getByRole('dialog').getByRole('button', { name: 'Select all', exact: true }).click();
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
    'asset-picker': 'Media library',
    'member-record': 'Edit Morgan',
    'scan-wizard': 'Add account',
  };
  if (extra[screen.id])
    await page.getByRole('button', { name: extra[screen.id], exact: true }).first().click();
  if (screen.id === 'asset-picker') {
    const dialog = page.getByRole('dialog');
    for (const name of ['Workshop handbook', 'Field notes.pdf'])
      await dialog.getByRole('button', { name, exact: true }).click();
  }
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
  await mkdir(path.join(staging, 'preview'));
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
      path.join(staging, 'preview', screen.id + '.webp'),
      path.join(output, 'preview', screen.id + '.webp'),
    );
  for (const screen of pending)
    await copyFile(path.join(staging, screen.id + '.webp'), path.join(output, screen.id + '.webp'));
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
              '.webp)',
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
