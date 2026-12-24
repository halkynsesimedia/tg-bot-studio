import { verifyPanel } from './panel-regressions';
import { generateValidInitData } from '../src/server/__tests__/helpers/tma-fixture';
import { chromium } from 'playwright';
import { Database } from 'bun:sqlite';
import { randomBytes } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { strict as assert } from 'node:assert';
import en from '../src/client/src/i18n/locales/en.json';
import modulesEn from '../src/client/src/i18n/locales/modules.en.json';
import modulesTr from '../src/client/src/i18n/locales/modules.tr.json';
import tr from '../src/client/src/i18n/locales/tr.json';

// Boot the compiled release against a new SQLite database. The only bot is disabled.
// All browser requests stay on loopback. Release checks are replaced with a local fixture.
const dir = mkdtempSync(join(tmpdir(), 'studio-smoke-'));
const dbPath = join(dir, 'smoke.sqlite');
const host = '127.0.0.1';
const probe = Bun.serve({ port: 0, hostname: host, fetch: () => new Response() });
const port = probe.port;
await probe.stop(true);
const origin = `http://${host}:${port}`;
const key = randomBytes(32).toString('base64url');
const env = {
  PATH: process.env.PATH,
  HOME: process.env.HOME,
  TMPDIR: dir,
  NODE_ENV: 'production',
  DB_PATH: dbPath,
  DATA_DIR: dir,
  DISABLE_NIGHTLY_BACKUP: '1',
  ADMIN_MASTER_KEY: key,
  JWT_SECRET: randomBytes(48).toString('hex'),
  APP_URL: origin,
  TELEGRAM_BOT_API_ROOT: origin,
  LISTEN_HOST: host,
  PORT: String(port),
};
const binary = process.execPath;
const root = '/api/bots/smoke';
const safe = (s: string) =>
  s.replaceAll(key, '[redacted]').replaceAll(env.JWT_SECRET, '[redacted]');
let app: ReturnType<typeof Bun.spawn> | undefined;
let browser: Awaited<ReturnType<typeof chromium.launch>> | undefined;
let phase = 'migrations';
try {
  for (let i = 0; i < 2; i++) {
    const migrate = Bun.spawnSync(
      [binary, '--no-env-file', 'dist/server/database/startup-migrations.js'],
      { env, stdout: 'pipe', stderr: 'pipe' },
    );
    if (migrate.exitCode) throw new Error(safe(migrate.stderr.toString().slice(-700)));
  }
  const sql = new Database(dbPath);
  try {
    sql.exec(`INSERT INTO bots(id,name,token,is_active) VALUES ('smoke','Smoke Studio','fixture-offline',0);
    INSERT INTO bot_groups(bot_id,chat_id,title,type) VALUES ('smoke',-10042,'Reading Club','supergroup');
    INSERT INTO bot_modules(bot_id,module_key,is_enabled,config_json) VALUES ('smoke','webhooks',1,'{}'),('smoke','broadcast',1,'{}'),('smoke','moderation',1,'{}'),('smoke','scheduler',1,'{}'),('smoke','night-mode',1,'{}'),('smoke','locks',1,'{}');
    INSERT INTO mini_apps(id,bot_id,name,slug,title,template_type,config_json) VALUES
      ('help','smoke','Help QA','help','Support QA','support','{}'),
      ('store','smoke','Store QA','store','Store QA','ecommerce','{"products":[{"id":"sku","title":"QA book","price":7}]}'),
      ('survey','smoke','Survey QA','survey','Offline survey','forms','{"fields":[{"id":"name","label":"Name","type":"text"}]}');
    INSERT INTO form_submissions(id,app_id,telegram_id,answers_json,created_at)
      VALUES('submission','survey',17,'{"Name":"Ada Example"}',datetime('now'));
    INSERT INTO stars_payments(bot_id,charge_id,order_id,telegram_id,total_amount,currency,state,reason)
      VALUES('smoke','fixture-receipt','offline-order',17,7,'XTR','review','ORDER_MISMATCH'),
      ('smoke','from-history','recovered-order',17,7,'XTR','review','HISTORY_REVIEW'),
      ('smoke','already-refunded','blocked-order',17,7,'XTR','review','REFUND_SEEN');
    INSERT INTO bot_users(bot_id,telegram_id,first_name) VALUES ('smoke',1001,'Announcement tester');
    INSERT INTO broadcast_reviews(id,bot_id,result_ids) VALUES ('snap','smoke','["variant-a","variant-b"]');
    INSERT INTO broadcasts(id,bot_id,target_type,message_text,status,review_id,delivery_version,experiment_id,variant_label,variant_count,variant_index,split_percent,phase,created_at) VALUES
    ('variant-a','smoke','all','First QA variant','done','snap',2,'ab','A',2,0,20,'test',datetime('now')),
    ('variant-b','smoke','all','Second QA variant','done','snap',2,'ab','B',2,1,20,'test',datetime('now'));
    `);
  } finally {
    sql.close();
  }
  phase = 'server startup';
  app = Bun.spawn([binary, '--no-env-file', 'dist/server/main.js'], {
    env,
    stdin: 'ignore',
    stdout: 'ignore',
    stderr: 'pipe',
  });
  const errors = new Response(app.stderr as ReadableStream).text();
  let healthy = false;
  for (let attempt = 0; attempt < 150; attempt++) {
    if (app.exitCode !== null) throw new Error(safe((await errors).slice(-1500)));
    if (
      await fetch(origin + '/api/health', { signal: AbortSignal.timeout(1000) })
        .then((r) => r.ok)
        .catch(() => false)
    ) {
      healthy = true;
      break;
    }
    await Bun.sleep(100);
  }
  assert.ok(healthy, 'Health probe did not become ready');
  phase = 'session';
  browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH || undefined,
    args: ['--renderer-process-limit=1', '--disable-gpu'],
  });
  const ctx = await browser.newContext({ locale: 'en-US', viewport: { width: 1280, height: 840 } });
  const page = await ctx.newPage();
  page.setDefaultTimeout(8000);
  const issues: string[] = [];
  page.on('pageerror', (e) => issues.push(e.name));
  page.on('response', (response) => {
    if (response.status() >= 500)
      issues.push('HTTP ' + response.status() + ' ' + new URL(response.url()).pathname);
  });
  await ctx.route('**/*', async (route) => {
    const url = new URL(route.request().url());
    if (url.origin !== origin) return route.abort();
    if (url.pathname.endsWith('/avatar')) return route.fulfill({ status: 404, body: '' });
    if (url.pathname.startsWith(root + '/connections/') && url.pathname.endsWith('/profile'))
      return route.fulfill({ json: { success: true, data: { profile: null } } });
    if (url.pathname === '/api/updates')
      return route.fulfill({
        json: { success: true, data: { status: 'current', currentVersion: '1.0.6' } },
      });
    return route.continue();
  });
  await page.goto(origin + '/bots/smoke/m/webhooks', { waitUntil: 'domcontentloaded' });
  await page.locator('input[type=password]').fill(key);
  await page.locator('button[type=submit]').click();
  phase = 'webhook create';
  await page.getByLabel(en.webhooks.targetUrl).fill('https://example.org/receiver?private=fixture');
  phase = 'panel routes and drafts';
  await verifyPanel(await ctx.newPage(), origin);
  phase = 'webhook create';
  await page.getByText(en.guide.moreSettings, { exact: true }).first().click();
  await page.getByLabel(en.webhooks.eventsLabel).fill('order_paid');
  const created = page.waitForResponse(
    (r) => r.url() === origin + root + '/webhooks/endpoints' && r.request().method() === 'POST',
  );
  await page.getByRole('button', { name: en.actions.create, exact: true }).click();
  const response = await created;
  assert.ok(response.ok(), 'Create returned HTTP ' + response.status());
  assert.equal(response.headers()['cache-control'], 'no-store');
  const dialog = page.getByRole('dialog');
  const issued = await dialog.locator('code').innerText();
  assert.ok(issued.length >= 32);
  await dialog.getByRole('button', { name: en.actions.close, exact: true }).click();
  phase = 'webhook reload';
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.getByText('https://example.org', { exact: true }).waitFor();
  const body = await page.locator('body').innerText();
  assert.ok(
    !body.includes(issued) && !body.includes('private=fixture'),
    'List disclosed a private field',
  );
  const endpoint = await ctx.request.get(origin + root + '/webhooks/endpoints');
  assert.equal(endpoint.status(), 200);
  const list = await endpoint.json();
  assert.equal(list.data.length, 1);
  assert.equal(list.data[0].hasSecret, true);
  assert.deepEqual(list.data[0].events, ['order_paid']);
  assert.ok(
    !JSON.stringify(list).includes(issued) && !JSON.stringify(list).includes('private=fixture'),
  );
  phase = 'key rotation';
  await page.getByRole('button', { name: en.webhooks.rotate }).first().click();
  await dialog.getByRole('button', { name: en.webhooks.rotate }).click();
  const rotated = await dialog.locator('code').innerText();
  assert.ok(rotated.length >= 32 && rotated !== issued);
  await dialog.getByRole('button', { name: en.actions.close, exact: true }).click();
  phase = 'broadcast mapping';
  await page.goto(origin + '/bots/smoke/m/broadcast', { waitUntil: 'domcontentloaded' });
  await page.getByText('First QA variant', { exact: true }).waitFor();
  await page.getByText('Second QA variant', { exact: true }).waitFor();
  assert.equal(await page.getByRole('button', { name: en.broadcast.chooseWinner }).count(), 1);
  phase = 'winner and resume';
  const choose = page.waitForResponse(
    (r) => r.url().endsWith('/experiments/ab/choose-winner') && r.request().method() === 'POST',
  );
  await page.getByRole('button', { name: en.broadcast.chooseWinner }).click();
  assert.ok((await choose).ok(), 'Winner request failed');
  // Inactive bot forces a safe interruption without hitting Telegram.
  const resume = page.getByRole('button', { name: en.broadcast.resume, exact: true });
  await resume.waitFor();
  await page.reload({ waitUntil: 'domcontentloaded' });
  await resume.waitFor();
  assert.equal(await page.getByRole('button', { name: en.broadcast.chooseWinner }).count(), 0);
  const history = await ctx.request.get(origin + root + '/broadcasts?page=1');
  const {
    data: { items },
  } = await history.json();
  assert.equal(items.length, 3);
  assert.equal(items.filter((r: { phase: string }) => r.phase === 'final').length, 1);
  assert.ok(
    items.some((r: { canResume: boolean; phase: string }) => r.phase === 'final' && r.canResume),
  );
  const repeat = await ctx.request.post(
    origin + root + '/broadcasts/experiments/ab/choose-winner',
    { data: {} },
  );
  assert.equal(repeat.status(), 409);
  phase = 'media-only announcement scheduling and cancellation';
  await page
    .getByRole('button', { name: en.mediaLibrary.pickerTitle, exact: true })
    .first()
    .click();
  await page
    .locator('[role=dialog] input[type=file][multiple]')
    .first()
    .setInputFiles({
      name: 'workshop.gif',
      mimeType: 'image/gif',
      buffer: Buffer.from('R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==', 'base64'),
    });
  const library = page.getByRole('dialog').last();
  await library.getByRole('button', { name: 'workshop.gif', exact: true, pressed: true }).waitFor();
  await library.getByRole('button', { name: en.files.attach, exact: true }).click();
  await page.locator('main').getByText('workshop.gif', { exact: true }).waitFor();
  const libraryRows = (await (await ctx.request.get(origin + root + '/media')).json()).data;
  for (const name of ['support.gif', 'workshop.gif'])
    assert.equal(
      libraryRows.filter(
        (f: { name: string; source: string }) => f.name === name && f.source === 'upload',
      ).length,
      1,
    );

  await page.getByText(en.announce.delivery, { exact: true }).click();
  await page.getByLabel(en.support.silent, { exact: true }).check();
  await page.locator('main input[type=datetime-local]').fill('2099-01-01T18:00');
  await page.getByRole('button', { name: en.guide.review, exact: true }).click();
  await dialog.getByText(en.support.kind.animation + ' · workshop.gif', { exact: true }).waitFor();
  const creating = page.waitForResponse(
    (r) => r.url() === origin + root + '/broadcasts' && r.request().method() === 'POST',
  );
  await dialog.getByRole('button', { name: en.announce.confirm, exact: true }).click();
  const scheduledResponse = await creating;
  assert.ok(
    scheduledResponse.ok(),
    'Scheduled announcement rejected ' + scheduledResponse.status(),
  );
  const announcement = (await scheduledResponse.json()).data;
  assert.equal(announcement.status, 'scheduled');
  assert.equal(announcement.contentKind, 'animation');
  const delivery = page.locator('#delivery-' + announcement.id);
  await delivery.getByRole('button', { name: en.actions.cancel, exact: true }).click();
  await delivery.getByText(en.features.cancelled, { exact: true }).waitFor();
  phase = 'form download';
  await page.goto(origin + '/bots/smoke/mini-apps', { waitUntil: 'domcontentloaded' });
  await page.getByRole('button', { name: 'Survey QA', exact: true }).click();
  await page.getByText('Ada Example', { exact: false }).first().waitFor();
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: en.reliability.export, exact: true }).click();
  const csv = await download;
  assert.equal(csv.suggestedFilename(), 'survey.csv');
  assert.ok((await Bun.file(await csv.path()).text()).includes('Ada Example'));
  phase = 'payment review';
  await page.getByRole('button', { name: en.reliability.payments, exact: true }).click();
  await page.getByRole('dialog').getByText('fixture-receipt').waitFor();
  const reviewAction = { name: en.reliability.reconcile, exact: true };
  const refunded = page.getByRole('row').filter({ hasText: 'already-refunded' });
  await refunded.getByText(en.reliability.refund, { exact: true }).waitFor();
  assert.equal(await refunded.getByRole('button').count(), 0);
  await page
    .getByRole('row')
    .filter({ hasText: 'from-history' })
    .getByRole('button', reviewAction)
    .click();
  await page.getByRole('dialog', { name: en.reliability.reconcile }).waitFor();
  await page.keyboard.press('Escape');
  await page.getByRole('dialog', { name: en.reliability.reconcile }).waitFor({ state: 'hidden' });
  const offline = page.waitForResponse((r) => r.url().endsWith('/payments/review'));
  await page.getByRole('button', { name: en.reliability.scanHistory, exact: true }).click();
  assert.equal((await offline).status(), 400);
  await page
    .getByRole('row')
    .filter({ hasText: 'fixture-receipt' })
    .getByRole('button', reviewAction)
    .click();
  await page.getByText(en.reliability.mismatch, { exact: true }).waitFor();
  await page
    .getByRole('dialog')
    .getByRole('button', { name: en.actions.close, exact: true })
    .click();
  phase = 'signed Mini App form and support';
  const mini = await browser.newContext({ locale: 'en-US', viewport: { width: 390, height: 844 } });
  const member = { id: 41, first_name: 'Ada', last_name: 'Visitor', language_code: 'en' };
  const initData = generateValidInitData(
    { auth_date: String(Math.floor(Date.now() / 1000)), user: JSON.stringify(member) },
    'fixture-offline',
  );
  await mini.addInitScript(
    ({ member, initData }) => {
      Object.assign(window, {
        Telegram: {
          WebApp: {
            initData,
            initDataUnsafe: { user: member },
            themeParams: {},
            expand() {},
            ready() {},
            openInvoice(_url: string, callback: (s: string) => void) {
              callback('pending');
            },
          },
        },
      });
    },
    { member, initData },
  );
  let checkoutCount = 0;
  let paid = false;
  await mini.route('**/*', async (route) => {
    const url = new URL(route.request().url());
    if (url.origin !== origin) return route.abort();
    if (url.pathname === '/api/tma/store/checkout') {
      checkoutCount++;
      return route.fulfill({
        json: {
          success: true,
          data: { orderId: 'offline-sale', invoiceLink: 'https://example.org/invoice' },
        },
      });
    }
    if (url.pathname === '/api/tma/store/order/offline-sale') {
      return route.fulfill({
        json: { success: true, data: { status: paid ? 'paid' : 'pending_payment' } },
      });
    }
    return route.continue();
  });
  const view = await mini.newPage();
  view.setDefaultTimeout(8000);
  view.on('pageerror', (e) => issues.push(e.name));
  await view.goto(origin + '/tma/survey', { waitUntil: 'domcontentloaded' });
  await view.getByLabel('Name').fill('Local visitor');
  const formSent = view.waitForResponse((r) => r.url().endsWith('/survey/form-submit'));
  await view.getByRole('button', { name: 'Submit', exact: true }).click();
  assert.ok((await formSent).ok(), 'Signed form failed');
  const recorded = await ctx.request.get(origin + root + '/mini-apps/survey/forms?page=0');
  const application = await recorded.json();
  assert.equal(application.data.total, 2);
  assert.ok(
    application.data.rows.some(
      (row: { telegramId: number; answers: { Name: string } }) =>
        row.telegramId === member.id && row.answers.Name === 'Local visitor',
    ),
  );
  await view.goto(origin + '/tma/help', { waitUntil: 'domcontentloaded' });
  await view.locator('textarea').fill('Question from the Mini App');
  const supportSent = view.waitForResponse((r) => r.url().endsWith('/help/support'));
  await view.getByRole('button', { name: 'Send request', exact: true }).click();
  assert.ok((await supportSent).ok(), 'Signed support message failed');
  const conversation = (await (await ctx.request.get(origin + root + '/support/threads')).json())
    .data[0];
  assert.equal(conversation.telegram_id, member.id);
  assert.equal(conversation.sender_name, 'Ada Visitor');
  assert.equal(conversation.last_message, 'Question from the Mini App');

  assert.equal(conversation.unread, true);
  const mark = await ctx.request.post(origin + root + '/support/threads/action', {
    data: {
      action: 'read',
      threads: [{ telegramId: member.id, latestId: conversation.latest_id }],
    },
  });
  assert.ok(mark.ok(), 'Failed to mark the support thread read');
  const [seen] = (await (await ctx.request.get(origin + root + '/support/threads')).json()).data;
  assert.ok(seen.read_at && !seen.unread && seen.unanswered_count === 1);

  phase = 'Mini App invoice recovery';
  await view.goto(origin + '/tma/store', { waitUntil: 'domcontentloaded' });
  await view.getByRole('button', { name: 'Add', exact: true }).click();
  await view.getByRole('button', { name: 'View cart', exact: true }).click();
  const waiting = view.waitForResponse((r) => r.url().endsWith('/order/offline-sale'));
  await view.getByRole('button', { name: 'Checkout', exact: true }).click();
  assert.ok((await waiting).ok());
  await view.getByText('offline-sale').waitFor();
  await view.reload({ waitUntil: 'domcontentloaded' });
  await view.getByText('offline-sale').waitFor();
  paid = true;
  await view.getByRole('button', { name: 'Check payment', exact: true }).click();
  await view.getByText(/payment received/i).waitFor();
  assert.equal(checkoutCount, 1);
  assert.equal(await view.evaluate(() => localStorage.getItem('studio:pending:store:41')), null);
  await mini.close();
  phase = 'bot overview desktop and mobile';
  await page.goto(origin + '/');
  const overview = page.getByRole('list', { name: en.nav.overview, exact: true });
  const card = overview.locator('a[href="/bots/smoke"]');
  await card.getByText('Smoke Studio', { exact: true }).waitFor();
  for (const width of [1280, 390]) {
    await page.setViewportSize({ width, height: 844 });
    for (const label of [
      en.bots.subscribers,
      en.bots.volume24h,
      en.bots.activeModules,
      en.bots.miniApps,
    ])
      await card.getByText(label, { exact: true }).waitFor();
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 2));
    assert.ok(await card.evaluate((el) => el.scrollWidth <= el.clientWidth + 1));
  }
  await card.click();
  await page.waitForURL(origin + '/bots/smoke');
  phase = 'workspace fixed links and pin controls';
  await page.setViewportSize({ width: 1280, height: 844 });
  const sidebar = page.getByRole('navigation', { name: en.nav.primary, exact: true });
  const shortcuts = sidebar.getByRole('list', { name: en.nav.studio, exact: true });
  const linksInWorkspace = () =>
    shortcuts.getByRole('link').evaluateAll((items) => items.map((el) => el.getAttribute('href')));
  const permanent = ['/', '/bots/smoke', '/bots/smoke/modules'];
  await shortcuts.locator('a[href="/bots/smoke/modules"]').waitFor();
  assert.deepEqual(await linksInWorkspace(), permanent);
  assert.equal(await shortcuts.getByRole('button').count(), 0);
  const group = sidebar.getByRole('button', { name: /messages and replies/i });
  await group.click();
  const messages = sidebar.getByRole('list', { name: en.features.groups.messages, exact: true });
  const broadcastName = modulesEn.broadcast.name;
  const pin = (name: string) => en.nav.pin.replace('{{name}}', name);
  const unpin = (name: string) => en.nav.unpin.replace('{{name}}', name);
  const broadcastButton = messages.getByRole('button', { name: pin(broadcastName), exact: true });
  await broadcastButton.focus();
  await broadcastButton.press('Enter');
  const broadcastRoute = '/bots/smoke/m/broadcast';
  const schedulerRoute = '/bots/smoke/m/scheduler';
  await shortcuts.locator('a[href="' + broadcastRoute + '"]').waitFor();
  assert.equal(page.url(), origin + '/bots/smoke');
  assert.equal(
    await messages.getByRole('button', { name: unpin(broadcastName) }).getAttribute('aria-pressed'),
    'true',
  );
  await group.click();
  assert.deepEqual(await linksInWorkspace(), [...permanent, broadcastRoute]);
  const search = sidebar.getByRole('textbox', { name: en.nav.searchModules });
  await search.fill('scheduler');
  await sidebar.getByRole('button', { name: pin(modulesEn.scheduler.name), exact: true }).click();
  assert.equal(await search.inputValue(), 'scheduler');
  await search.press('Escape');
  await shortcuts.locator('a[href="' + schedulerRoute + '"]').waitFor();
  assert.deepEqual(await linksInWorkspace(), [...permanent, broadcastRoute, schedulerRoute]);
  await page.reload();
  await shortcuts.locator('a[href="' + schedulerRoute + '"]').waitFor();
  assert.deepEqual(await linksInWorkspace(), [...permanent, broadcastRoute, schedulerRoute]);
  await sidebar.getByRole('button', { name: en.nav.collapseSidebar, exact: true }).click();
  await sidebar.getByRole('button', { name: en.nav.expandSidebar, exact: true }).last().waitFor();
  assert.equal(await shortcuts.getByRole('button').count(), 0);
  await shortcuts.getByRole('link', { name: modulesEn.scheduler.name, exact: true }).click();
  await page.waitForURL(origin + schedulerRoute);
  await sidebar.getByRole('button', { name: en.nav.expandSidebar, exact: true }).last().click();
  await shortcuts.getByRole('button', { name: unpin(broadcastName), exact: true }).click();
  assert.deepEqual(await linksInWorkspace(), [...permanent, schedulerRoute]);
  assert.equal(page.url(), origin + schedulerRoute);

  phase = 'mobile translations';
  await page.setViewportSize({ width: 390, height: 844 });
  await page.evaluate(() => localStorage.setItem('studio_language', 'tr'));
  await page.goto(origin + '/bots/smoke/m/webhooks', { waitUntil: 'domcontentloaded' });
  await page.getByLabel(tr.webhooks.targetUrl).waitFor();
  assert.equal(await page.locator('html').getAttribute('lang'), 'tr');
  if (await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 2))
    throw new Error('Mobile overflow');
  phase = 'mobile workspace pins';
  await page.getByRole('button', { name: tr.nav.openMenu }).click();
  const drawer = page.getByRole('navigation', { name: tr.nav.primary, exact: true });
  const mobilePins = drawer.getByRole('list', { name: tr.nav.studio, exact: true });
  const removeSchedule = tr.nav.unpin.replace('{{name}}', modulesTr.scheduler.name);
  await mobilePins.getByRole('button', { name: removeSchedule, exact: true }).click();
  assert.equal(await mobilePins.getByRole('link').count(), 3);
  assert.equal(await mobilePins.getByRole('button').count(), 0);
  const mobileSearch = drawer.getByRole('textbox', { name: tr.nav.searchModules });
  await mobileSearch.fill('gece');
  await drawer
    .getByRole('button', {
      name: tr.nav.pin.replace('{{name}}', modulesTr['night-mode'].name),
      exact: true,
    })
    .click();
  await drawer.getByRole('button', { name: tr.nav.clearSearch }).click();
  const nightLink = mobilePins.locator('a[href="/bots/smoke/m/night-mode"]');
  await nightLink.click();
  await page.waitForURL(origin + '/bots/smoke/m/night-mode');
  await mobilePins.waitFor({ state: 'hidden' });
  await page.setViewportSize({ width: 1280, height: 844 });
  await nightLink.waitFor();
  assert.equal(await mobilePins.getByRole('link').count(), 4);
  await page.setViewportSize({ width: 390, height: 844 });
  phase = 'mobile chat approval';
  await page.goto(origin + '/bots/smoke/m/connections', { waitUntil: 'domcontentloaded' });
  const autoApprove = page.getByLabel(tr.connections.autoApprove);
  await page.getByText(tr.connections.pending, { exact: false }).waitFor();
  assert.equal(await autoApprove.isChecked(), false);
  await page.getByRole('button', { name: tr.connections.reject, exact: true }).click();
  await page.locator('summary').filter({ hasText: tr.connections.rejected }).click();
  assert.deepEqual((await (await ctx.request.get(origin + root + '/connections')).json()).data, []);
  await page.getByRole('button', { name: tr.connections.approve, exact: true }).click();
  await page.locator('table').getByText('Reading Club', { exact: true }).first().waitFor();
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 2));
  const saved = page.waitForResponse(
    (r) => r.url() === origin + root + '/modules/connections' && r.request().method() === 'PUT',
  );
  await autoApprove.click();
  assert.ok((await saved).ok());
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.getByRole('switch', { name: tr.connections.autoApprove, checked: true }).waitFor();

  phase = 'mobile moderation editor';
  await page.goto(origin + '/bots/smoke/m/moderation');
  await page.getByRole('combobox', { name: tr.connections.typeGroup, exact: true }).click();
  await page.getByRole('option', { name: /Reading Club/ }).click();
  const words = page.getByLabel(modulesTr.moderation.fields.blockedWords.label, { exact: true });
  await words.pressSequentially('free crypto');
  await words.press('Enter');
  await words.pressSequentially('/sale/i');
  const links = page.getByRole('switch', { name: modulesTr.moderation.fields.blockLinks.label });
  await links.click();
  const domains = page.getByLabel(modulesTr.moderation.fields.allowedDomains.label, {
    exact: true,
  });
  await domains.fill('example.org');
  const forwards = page.getByRole('switch', {
    name: modulesTr.moderation.fields.deleteForwardedFiles.label,
  });
  await forwards.click();
  assert.equal(
    await page
      .getByRole('switch', { name: modulesTr.moderation.fields.blocklistDelete.label })
      .isChecked(),
    true,
  );
  const persisted = page.waitForResponse(
    (r) => r.url().endsWith('/chat-settings/-10042/moderation') && r.request().method() === 'PUT',
  );
  await page
    .getByRole('button', { name: tr.ux.saveGroup.replace('{{name}}', 'Reading Club') })
    .click();
  assert.ok((await persisted).ok());
  await page.reload();
  await words.waitFor();
  assert.equal(await words.inputValue(), 'free crypto\n/sale/i');
  assert.equal(await links.isChecked(), true);

  assert.equal(await domains.inputValue(), 'example.org');
  assert.equal(await forwards.isChecked(), true);
  phase = 'welcome fields and buttons are visible together and survive a reload';
  await page.goto(origin + '/bots/smoke/m/welcome');
  await page.getByRole('combobox', { name: tr.chatConfigs.addChat, exact: true }).click();
  await page.getByRole('option', { name: /Reading Club/ }).click();
  const welcomeFields = modulesTr.welcome.fields;
  await page.getByText(welcomeFields.welcomeEnabled.label, { exact: true }).waitFor();
  await page.getByText(welcomeFields.goodbyeEnabled.label, { exact: true }).waitFor();
  await page.getByText(welcomeFields.deleteLeaveMessages.label, { exact: true }).waitFor();
  assert.equal(await page.getByText(tr.guide.moreSettings, { exact: true }).count(), 0);
  const welcomeEditor = page.getByRole('region', {
    name: welcomeFields.template.label,
    exact: true,
  });
  const farewellEditor = page.getByRole('region', {
    name: welcomeFields.goodbyeText.label,
    exact: true,
  });
  await welcomeEditor.getByRole('button', { name: tr.buttons.addButton, exact: true }).click();
  const buttonText = welcomeEditor.getByRole('textbox', { name: tr.buttons.text, exact: true });
  const buttonUrl = welcomeEditor.getByRole('textbox', { name: tr.buttons.url, exact: true });
  await farewellEditor.getByRole('combobox', { name: tr.support.sendAs, exact: true }).click();
  await page.getByRole('option', { name: tr.support.kind.dice, exact: true }).click();
  await farewellEditor.getByRole('combobox', { name: tr.support.emoji, exact: true }).click();
  await page.getByRole('option', { name: '🎯', exact: true }).click();
  await buttonText.fill('Workshop');
  await buttonUrl.fill('https://example.org/workshop');
  const welcomeSave = page.waitForResponse(
    (r) => r.url().endsWith('/chat-settings/-10042/welcome') && r.request().method() === 'PUT',
  );
  await page
    .getByRole('button', { name: tr.ux.saveGroup.replace('{{name}}', 'Reading Club') })
    .click();
  assert.ok((await welcomeSave).ok());
  await page.reload();
  assert.equal(await buttonText.inputValue(), 'Workshop');
  assert.equal(await buttonUrl.inputValue(), 'https://example.org/workshop');
  await farewellEditor.getByText('🎯', { exact: true }).first().waitFor();
  assert.equal(
    await farewellEditor.getByRole('textbox', { name: tr.buttons.text, exact: true }).count(),
    0,
  );
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 2));
  phase = 'mobile night mode';
  await page.goto(origin + '/bots/smoke/m/night-mode');
  await page.getByRole('combobox', { name: tr.connections.typeGroup, exact: true }).click();
  await page.getByRole('option', { name: /Reading Club/ }).click();
  const night = modulesTr['night-mode'].fields;
  const start = page.getByLabel(night.startTime.label);
  const end = page.getByLabel(night.endTime.label);
  assert.equal(await start.inputValue(), '00:00');
  assert.equal(await end.inputValue(), '07:00');
  await start.fill('23:30');
  await end.fill('06:45');
  const saveNight = page.waitForResponse(
    (r) => r.url().endsWith('/chat-settings/-10042/night-mode') && r.request().method() === 'PUT',
  );
  await page
    .getByRole('button', { name: tr.ux.saveGroup.replace('{{name}}', 'Reading Club') })
    .click();
  assert.ok((await saveNight).ok());
  await page.reload();
  assert.equal(await start.inputValue(), '23:30');
  assert.equal(await end.inputValue(), '06:45');
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 2));
  phase = 'chat-specific pins';
  const connected = (await (await ctx.request.get(origin + root + '/connections')).json()).data;
  const club = connected.find((row: { title: string }) => row.title === 'Reading Club');
  const chatPath = '/bots/smoke/chats/' + club.id;
  await page.goto(origin + chatPath);
  phase = 'mobile Telegram tools offline preview';
  await page.getByRole('button', { name: tr.tg.open, exact: true }).click();
  const tools = page.getByRole('dialog');
  await tools.getByText(tr.tg.offline, { exact: false }).waitFor();
  await tools.getByLabel(tr.broadcast.messageText, { exact: true }).fill('Local preview');
  assert.ok(
    await tools.getByRole('button', { name: tr.tg.review + ' · ' + tr.tg.send }).isDisabled(),
  );
  await tools.getByRole('tab', { name: tr.tg.tab.members }).click();
  assert.equal(await tools.getByRole('tab', { name: tr.tg.tab.invites }).count(), 1);
  await tools.getByRole('button', { name: tr.actions.close, exact: true }).last().click();
  await page
    .getByRole('dialog')
    .last()
    .getByRole('button', { name: tr.actions.confirm, exact: true })
    .click();
  await tools.waitFor({ state: 'hidden' });
  phase = 'chat-specific pins';
  await page.getByRole('button', { name: tr.nav.openMenu }).click();
  const chatPin = drawer.getByRole('button', {
    name: tr.nav.pin.replace('{{name}}', modulesTr['night-mode'].name),
    exact: true,
  });
  await chatPin.waitFor();
  assert.equal(await mobilePins.getByRole('link').count(), 3);
  await chatPin.click();
  await mobilePins.locator('a[href="' + chatPath + '/night-mode"]').click();
  await page.waitForURL(origin + chatPath + '/night-mode');
  await page.reload();
  await page.getByRole('button', { name: tr.nav.openMenu }).click();
  await mobilePins.locator('a[href="' + chatPath + '/night-mode"]').waitFor();
  assert.equal(await nightLink.count(), 0);
  phase = 'embedded settings keep a single guide';
  await page.goto(origin + '/bots/smoke/m/reactions');
  await page.getByRole('heading', { name: tr.engagement.reactionSummary }).waitFor();
  const guideFor = (name: string) =>
    page.getByRole('button', { name: tr.help.howTo.replace('{{name}}', name), exact: true });
  const reactionGuide = guideFor(modulesTr.reactions.name);
  await reactionGuide.waitFor();
  assert.equal(await reactionGuide.count(), 1);
  assert.equal(await page.getByRole('button', { name: tr.common.help, exact: true }).count(), 0);
  await reactionGuide.click();
  const openGuide = page.getByRole('dialog');
  const section = (name: string) => openGuide.getByRole('tab', { name, exact: true });
  await openGuide.getByText(modulesTr.reactions.docs.example, { exact: true }).waitFor();
  await section(tr.help.fieldGuide).click();
  await openGuide
    .getByText(modulesTr.reactions.fields.pointsPerReaction.help, { exact: true })
    .waitFor();
  await page.keyboard.press('Escape');
  await openGuide.waitFor({ state: 'hidden' });
  assert.ok(await reactionGuide.evaluate((button) => document.activeElement === button));
  phase = 'mobile guide and sharing permissions';
  await page.goto(origin + '/bots/smoke/m/locks');
  const locks = modulesTr.locks;
  const guide = guideFor(locks.name);
  await guide.click();
  await section(tr.help.setup).click();
  await openGuide.getByText(locks.docs.setup[0], { exact: true }).waitFor();
  await section(tr.help.fieldGuide).click();
  await openGuide.getByText(locks.fields.allowlist.help, { exact: true }).waitFor();
  await section(tr.help.placeholders).click();
  await openGuide.getByText('{first_name}', { exact: true }).waitFor();
  await section(tr.help.troubleshooting).click();
  await openGuide.getByText(locks.docs.troubleshooting[0], { exact: true }).waitFor();
  assert.ok(await openGuide.evaluate((el) => el.scrollWidth <= el.clientWidth + 2));
  await openGuide.getByRole('button', { name: tr.actions.close }).click();
  await guide.click();
  await openGuide.getByText(locks.docs.example, { exact: true }).waitFor();
  await page.keyboard.press('Escape');
  await page.getByRole('combobox', { name: tr.connections.typeGroup, exact: true }).click();
  await page.getByRole('option', { name: /Reading Club/ }).click();
  const findType = page.getByRole('textbox', { name: locks.picker.search });
  const pdf = page.getByRole('checkbox', { name: locks.types.document, exact: true });
  const urlLock = page.getByRole('checkbox', { name: locks.types.url, exact: true });
  await findType.fill('pdf');
  assert.equal(await page.getByRole('checkbox').count(), 1);
  await pdf.check();
  await page.getByText(locks.picker.files).waitFor();
  await findType.fill('missing-key');
  await page.getByText(locks.picker.empty).waitFor();
  await page.getByRole('button', { name: locks.picker.links }).click();
  await findType.clear();
  assert.equal(await page.getByRole('checkbox').count(), Object.keys(locks.types).length);
  assert.ok(await urlLock.isChecked());
  assert.ok(await pdf.isChecked());
  const allow = page.getByRole('textbox', { name: locks.fields.allowlist.label });
  await allow.fill('command:/id\nstickerpack:Pack');
  async function saveLocks() {
    const saved = page.waitForResponse(
      (r) => r.url().endsWith('/chat-settings/-10042/locks') && r.request().method() === 'PUT',
    );
    await page
      .getByRole('button', { name: tr.ux.saveGroup.replace('{{name}}', 'Reading Club') })
      .click();
    assert.ok((await saved).ok());
  }
  await saveLocks();
  await page.goto(origin + chatPath + '/locks');
  await guide.waitFor();
  assert.ok(await pdf.isChecked());
  assert.ok(await urlLock.isChecked());
  assert.equal(await allow.inputValue(), 'command:/id\nstickerpack:pack');
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 2));
  const allTypes = page.getByRole('checkbox', { name: locks.types.all, exact: true });
  await allTypes.check();
  await page.getByText(locks.picker.all, { exact: true }).waitFor();
  await allTypes.uncheck();
  await pdf.uncheck();
  assert.ok(await urlLock.isChecked());
  await page.getByRole('button', { name: locks.picker.clear }).click();
  await saveLocks();
  await page.reload();
  assert.equal(await urlLock.isChecked(), false);
  assert.equal(await pdf.isChecked(), false);
  assert.equal(await allow.inputValue(), 'command:/id\nstickerpack:pack');
  phase = 'mobile group and channel scheduling';
  const seed = new Database(dbPath);
  try {
    seed.exec(
      "INSERT INTO bot_groups(bot_id,chat_id,title,type) VALUES ('smoke',-10093,'Club News','channel')",
    );
  } finally {
    seed.close();
  }
  const targetShortcut = (name: string) => dialog.getByRole('button', { name, exact: true });
  const selectedCount = (n: number) =>
    dialog
      .getByText(tr.connections.selectedTargets.replace('{{total}}', String(n)), { exact: true })
      .waitFor();
  await page.goto(origin + '/bots/smoke/m/scheduler');
  await page.getByRole('button', { name: tr.ux.add.scheduler, exact: true }).click();
  await dialog
    .getByRole('combobox', { name: modulesTr.scheduler.fields.targetChatId.label })
    .click();
  assert.ok(await targetShortcut(tr.connections.selectAllChannels).isDisabled());
  await page.getByRole('option', { name: /Reading Club/ }).click();
  await page.keyboard.press('Escape');
  await dialog
    .getByRole('button', { name: tr.connections.approveSelect, disabled: false })
    .first()
    .click();
  await dialog
    .getByText(/Kanal · Club News · -10093/)
    .first()
    .waitFor();
  await dialog
    .getByLabel(modulesTr.scheduler.fields.messageText.label, { exact: true })
    .fill('Merhaba');
  await dialog.getByText(tr.common.plus1h, { exact: true }).click();
  const scheduled = page.waitForResponse(
    (r) => r.url().endsWith('/scheduler/posts') && r.request().method() === 'POST',
  );
  await dialog.getByRole('button', { name: tr.actions.save, exact: true }).click();
  const queued = await scheduled;
  assert.ok(queued.ok());
  const targets = (await queued.json()).data.map(
    (row: { targetChatId: string }) => row.targetChatId,
  );
  assert.deepEqual(targets.sort(), ['-10042', '-10093']);
  await page.reload();
  await page.getByRole('button', { name: tr.ux.add.scheduler, exact: true }).click();
  await dialog
    .getByRole('combobox', { name: modulesTr.scheduler.fields.targetChatId.label })
    .click();
  phase = 'channel-only scheduling after reload';
  await page.getByRole('option', { name: /Kanal · Club News/ }).click();
  await page.keyboard.press('Escape');
  await dialog
    .getByLabel(modulesTr.scheduler.fields.messageText.label, { exact: true })
    .fill('Yalnızca kanal');
  await dialog.getByText(tr.common.plus24h, { exact: true }).click();
  const channelOnly = page.waitForResponse(
    (r) => r.url().endsWith('/scheduler/posts') && r.request().method() === 'POST',
  );
  await dialog.getByRole('button', { name: tr.actions.save, exact: true }).click();
  const channelResponse = await channelOnly;
  assert.ok(channelResponse.ok());
  const channelPosts = (await channelResponse.json()).data;
  assert.equal(channelPosts.length, 1);
  assert.equal(channelPosts[0].targetChatId, '-10093');
  assert.equal(channelPosts[0].status, 'pending');
  await dialog.waitFor({ state: 'hidden' });
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 2));

  phase = 'mobile bulk scheduling for active groups, supergroups and channels';
  const extra = new Database(dbPath);
  try {
    extra.exec(`INSERT INTO chat_connections(id,bot_id,chat_id,title,type,is_active) VALUES
      ('writing','smoke','-77','Writing Club','group',1),
      ('events','smoke','-10094','Club Events','channel',1),
      ('archived','smoke','-10095','Archived','channel',0),
      ('inactive','smoke','-78','Inactive','group',0);
      INSERT INTO bot_groups(bot_id,chat_id,title,type) VALUES ('smoke',-10096,'Unapproved','channel');`);
  } finally {
    extra.close();
  }
  await page.reload();
  await page.getByRole('button', { name: tr.ux.add.scheduler, exact: true }).click();
  const allChats = targetShortcut(tr.connections.selectAll);
  await selectedCount(0);
  await allChats.click();
  await selectedCount(4);
  await targetShortcut(tr.connections.selectAllGroups).click();
  await selectedCount(2);
  await dialog.getByText(/Reading Club · -10042/).waitFor();
  await dialog.getByText(/Writing Club · -77/).waitFor();
  await targetShortcut(tr.connections.selectAllChannels).click();
  await selectedCount(2);
  await dialog.getByText(/Club News · -10093/).waitFor();
  await dialog.getByText(/Club Events · -10094/).waitFor();
  const targetsInput = dialog.getByRole('combobox', {
    name: modulesTr.scheduler.fields.targetChatId.label,
  });
  await targetsInput.click();
  await page.getByRole('option', { name: /Club Events/ }).click();
  await page.keyboard.press('Escape');
  await selectedCount(1);
  await targetShortcut(tr.connections.clearTargets).click();
  await selectedCount(0);
  await allChats.click();
  await allChats.click();
  await selectedCount(4);
  assert.ok(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth + 2));
  await dialog
    .getByLabel(modulesTr.scheduler.fields.messageText.label, { exact: true })
    .fill('Toplu duyuru');
  await dialog.getByText(tr.common.plus1h, { exact: true }).click();
  const bulkRequest = page.waitForResponse(
    (r) => r.url().endsWith('/scheduler/posts') && r.request().method() === 'POST',
  );
  await dialog.getByRole('button', { name: tr.actions.save, exact: true }).click();
  const bulkResponse = await bulkRequest;
  assert.ok(bulkResponse.ok());
  const posts: {
    targetChatId: string;
    scheduledAt: string;
    messageText: string;
    status: string;
  }[] = (await bulkResponse.json()).data;
  assert.deepEqual(posts.map((p) => p.targetChatId).sort(), ['-10042', '-10093', '-10094', '-77']);
  assert.ok(
    posts.every(
      (p) =>
        p.status === 'pending' &&
        p.messageText === 'Toplu duyuru' &&
        p.scheduledAt === posts[0].scheduledAt &&
        Date.parse(p.scheduledAt) > Date.now(),
    ),
  );
  await dialog.waitFor({ state: 'hidden' });

  phase = 'edit and cancel a mixed schedule on mobile';
  const plan = page.getByRole('article').filter({ hasText: 'Toplu duyuru' });
  await plan.getByRole('button', { name: tr.plans.edit, exact: true }).click();
  await selectedCount(4);
  await targetShortcut(tr.connections.selectAllChannels).click();
  await selectedCount(2);
  const editText = dialog.getByLabel(modulesTr.scheduler.fields.messageText.label, { exact: true });
  await editText.fill('Toplu güncelleme');
  await dialog.getByRole('button', { name: tr.buttons.addButton, exact: true }).click();
  await dialog.getByLabel(tr.buttons.text, { exact: true }).fill('Program');
  await dialog.getByLabel(tr.buttons.url, { exact: true }).fill('https://example.org/program');
  await dialog.getByText(tr.common.plus24h, { exact: true }).click();
  const saveEdit = () => dialog.getByRole('button', { name: tr.actions.save, exact: true }).click();
  const batchResult = () =>
    page.waitForResponse((r) => r.url().endsWith('/batch') && r.request().method() === 'POST');
  const changedBatch = batchResult();
  await saveEdit();
  assert.ok((await changedBatch).ok());
  const revised = page.getByRole('article').filter({ hasText: 'Toplu güncelleme' });
  await revised.locator('summary').click();
  assert.equal(await revised.getByRole('button', { name: tr.plans.editOne }).count(), 2);
  await revised.getByRole('button', { name: tr.plans.editOne }).first().click();
  assert.equal(await dialog.getByLabel(tr.buttons.text, { exact: true }).inputValue(), 'Program');
  await editText.fill('Tek kanala özel');
  await saveEdit();
  await revised.getByText('Tek kanala özel', { exact: true }).first().waitFor();
  const readPlan = async () =>
    (
      (await (await ctx.request.get(origin + root + '/scheduler/posts')).json()).data as {
        status: string;
        messageText: string;
        scheduledAt: string;
        batchId: string;
        buttonsJson: string;
      }[]
    ).filter((p) => ['Tek kanala özel', 'Toplu güncelleme'].includes(p.messageText));
  const afterEdit = await readPlan();
  assert.equal(afterEdit.length, 2);
  assert.ok(
    afterEdit.every((p) => JSON.parse(p.buttonsJson)[0].url === 'https://example.org/program'),
  );
  assert.equal(afterEdit[0].batchId, afterEdit[1].batchId);
  assert.ok(afterEdit.every((p) => Date.parse(p.scheduledAt) > Date.parse(posts[0].scheduledAt)));
  await revised.getByRole('button', { name: tr.plans.cancel, exact: true }).click();
  await dialog.getByRole('button', { name: tr.actions.cancel, exact: true }).click();
  assert.ok((await readPlan()).every((p) => p.status === 'pending'));
  await revised.getByRole('button', { name: tr.plans.cancel, exact: true }).click();
  const cancelled = batchResult();
  await dialog.getByRole('button', { name: tr.actions.confirm, exact: true }).click();
  assert.ok((await cancelled).ok());
  assert.ok((await readPlan()).every((p) => p.status === 'cancelled'));
  await page.reload();
  await revised.getByText('2 ' + tr.plans.cancelled, { exact: true }).waitFor();
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 2));

  phase = 'retry confirmed failures and group legacy plans';
  const batchSeed = new Database(dbPath);
  try {
    batchSeed.exec(`INSERT INTO scheduled_posts(id,bot_id,batch_id,target_chat_id,message_text,scheduled_at,status) VALUES
      ('fail1','smoke','partial','-10093','Tekrar','2030-01-01T00:00:00Z','failed'),
      ('fail2','smoke','partial','-10094','Tekrar','2030-01-01T00:00:00Z','done'),
      ('fail3','smoke','partial','-77','Tekrar','2030-01-01T00:00:00Z','unconfirmed'),
      ('old1','smoke',null,'-10093','Eski plan','2030-01-01T00:00:00Z','pending'),
      ('old2','smoke',null,'-10094','Eski plan','2030-01-01T00:00:00Z','pending');`);
  } finally {
    batchSeed.close();
  }
  await page.reload();
  const again = page.getByRole('article').filter({ hasText: 'Tekrar' });
  const retried = batchResult();
  await again.getByRole('button', { name: tr.plans.retry }).click();
  assert.equal((await (await retried).json()).data.count, 1);
  await again.getByText('1 ' + tr.plans.pending, { exact: true }).waitFor();
  const oldPosts = page.getByRole('checkbox', { name: tr.plans.pick });
  await oldPosts.first().check();
  await oldPosts.last().check();
  await page.getByRole('button', { name: tr.plans.merge }).click();
  const merged = batchResult();
  await dialog.getByRole('button', { name: tr.actions.confirm, exact: true }).click();
  assert.equal((await (await merged).json()).data.count, 2);
  await page
    .getByRole('article')
    .filter({ hasText: 'Eski plan' })
    .getByRole('button', { name: tr.plans.edit, exact: true })
    .waitFor();

  for (const [moduleKey, shortcut, total] of [
    ['paid-media', tr.connections.selectAll, 4],
    ['message-score', tr.connections.selectAll, 4],
    ['ai-assistant', tr.connections.selectAllGroups, 2],
    ['giveaways', tr.connections.selectAllChannels, 2],
  ] as const) {
    phase = 'shared target shortcuts ' + moduleKey;
    await page.goto(origin + '/bots/smoke/m/' + moduleKey);
    if (moduleKey === 'giveaways')
      await page.getByRole('button', { name: tr.ux.add.giveaways, exact: true }).click();
    await page.getByRole('button', { name: shortcut, exact: true }).click();
    await page
      .getByText(tr.connections.selectedTargets.replace('{{total}}', String(total)), {
        exact: true,
      })
      .first()
      .waitFor();
    if (total === 2)
      assert.equal(
        await page.getByRole('button', { name: tr.connections.selectAll, exact: true }).count(),
        0,
      );
    if (moduleKey === 'paid-media') {
      phase = 'paid media recovery skips a successful delivery';
      const attempts: { chatId: string; requestId: string }[] = [];
      await page.route('**/monetization/paid-media/send', async (route) => {
        attempts.push(route.request().postDataJSON());
        if (attempts.length === 2)
          return route.fulfill({
            status: 409,
            json: { success: false, error: { code: 'CONFLICT', message: 'interrupted' } },
          });
        await route.fulfill({ json: { success: true, data: { ok: true } } });
      });
      await page
        .getByLabel(tr.monetization.mediaUrl, { exact: true })
        .fill('https://example.org/photo.jpg');
      await page.getByRole('button', { name: tr.monetization.sendPaidMedia, exact: true }).click();
      await page.getByRole('button', { name: tr.ux.retryRemaining, exact: true }).waitFor();
      await page.reload();
      await page.getByRole('button', { name: tr.ux.retryRemaining, exact: true }).click();
      await page.getByText(tr.monetization.paidMediaSent, { exact: true }).first().waitFor();
      assert.equal(attempts.length, 5);
      assert.equal(attempts[1].requestId, attempts[2].requestId);
      assert.equal(new Set(attempts.map((a) => a.chatId)).size, 4);
      assert.equal(attempts.filter((a) => a.chatId === attempts[0].chatId).length, 1);
    }
    if (moduleKey === 'message-score') {
      await page.getByRole('button', { name: tr.messageScore.saveAsSchedule }).click();
      await targetShortcut(tr.connections.selectAllGroups).click();
      await selectedCount(2);
      const createdScore = page.waitForResponse(
        (r) => r.url().endsWith('/message-score/schedules') && r.request().method() === 'POST',
      );
      await saveEdit();
      const result = await createdScore;
      assert.ok(result.ok());
      assert.deepEqual(JSON.parse((await result.json()).data.chat_ids_json).sort(), [
        '-10042',
        '-77',
      ]);
    }
    if (moduleKey === 'ai-assistant' || moduleKey === 'giveaways')
      await page.getByRole('button', { name: tr.connections.clearTargets, exact: true }).click();
  }

  phase = 'encrypted backup';
  const backup = await ctx.request.post(origin + '/api/backup');
  assert.ok(backup.ok(), 'Backup returned HTTP ' + backup.status());
  const { data: info } = await backup.json();
  assert.ok(info.encrypted && info.filename.endsWith('.db.enc'));
  const bytes = await (
    await ctx.request.get(origin + '/api/backup/' + info.filename + '/download')
  ).body();
  assert.ok(bytes.length > 1000 && !bytes.includes(Buffer.from('SQLite format 3')));
  assert.equal(issues.length, 0, issues.join(', '));
  console.log(
    'Verified fresh and repeated migration, production boot, login, saved webhook, reload, rotation, A/B winner and resume, GIF scheduling and cancellation, CSV download, payment review, signed Mini App forms and support, simulated invoice recovery, responsive bot cards, fixed workspace links, keyboard, search, compact rail, mobile and chat pins, Turkish mobile layout, chat approval, moderation settings, usage guides, lock presets and saved exceptions, night mode, mixed, channel-only and bulk scheduling, editing, cancellation, recovery, legacy grouping, cross-module shortcuts and encrypted download.',
  );
} catch (error) {
  // Never echo generated keys, API bodies or DOM text.
  console.error(
    'Smoke check stopped at ' + phase + '.',
    safe(error instanceof Error ? error.message.split('\n')[0] : 'Failed'),
  );
  process.exitCode = 1;
} finally {
  await browser?.close();
  if (app && app.exitCode === null) {
    app.kill('SIGTERM');
    const timeout = setTimeout(() => app?.kill('SIGKILL'), 5000);
    await app.exited;
    clearTimeout(timeout);
  }
  rmSync(dir, { recursive: true, force: true });
}
