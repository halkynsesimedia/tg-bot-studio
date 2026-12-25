import labels from '../src/client/src/i18n/locales/modules.en.json';
import { strict as assert } from 'node:assert';
import type { Page } from 'playwright';
import en from '../src/client/src/i18n/locales/en.json';
import { MODULES } from '../src/client/src/registry/modules';

export async function verifyPanel(page: Page, origin: string) {
  page.setDefaultTimeout(12000);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.name));
  page.on('response', (r) => {
    if (r.status() >= 500) errors.push(new URL(r.url()).pathname);
  });
  const base = '/bots/smoke';
  async function open(path: string) {
    await page.goto(origin + path, { waitUntil: 'domcontentloaded' });
    await page
      .locator('main h1')
      .first()
      .waitFor()
      .catch(() => {
        throw new Error('Missing panel title on ' + path);
      });
    assert.equal(new URL(page.url()).pathname, path);
    if (path.includes('/m/') && page.viewportSize()?.width !== 360) {
      const key = path.split('/').at(-1) as keyof typeof labels;
      const guide = page
        .getByRole('button', {
          name: en.help.howTo.replace('{{name}}', labels[key].name),
          exact: true,
        })
        .first();
      await guide.waitFor().catch(() => {
        throw new Error('Missing guide for ' + path);
      });
    }
    assert.deepEqual(errors, [], path);
  }
  try {
    await open(base + '/m/business');
    const field = page.locator('main input[type=text]').first();
    await field.fill('draft-connection');
    const writes: Record<string, unknown>[] = [];
    await page.route('**/api/bots/smoke/modules/business', async (route) => {
      const request = route.request();
      if (request.method() !== 'PUT') return route.fallback();
      const body = request.postDataJSON();
      writes.push(body);
      if (writes.length === 1)
        return route.fulfill({
          json: { success: true, data: { key: 'business', isEnabled: body.isEnabled, config: {} } },
        });
      return route.fulfill({ status: 422, json: { success: false, message: 'Fixture rejected' } });
    });
    await page.locator('main .MuiSwitch-root input').first().press('Space');
    await page.getByText(en.studio.switchHint).first().waitFor();
    const save = page.getByRole('button', { name: en.actions.save, exact: true }).first();
    await save.click();
    await page.getByText('Fixture rejected').first().waitFor();
    assert.equal(writes.length, 2);
    assert.deepEqual(Object.keys(writes[0]), ['isEnabled']);
    assert.equal((writes[1].config as { connectionId: string }).connectionId, 'draft-connection');
    assert.equal(await field.inputValue(), 'draft-connection');
    await page.unroute('**/api/bots/smoke/modules/business');
    await page.locator('a[href="/bots/smoke/modules"]:visible').first().click();
    await page.getByRole('button', { name: en.ux.keepEditing, exact: true }).click();
    assert.equal(await field.inputValue(), 'draft-connection');
    assert.equal(new URL(page.url()).pathname, base + '/m/business');

    await verifyQuickReply(page, origin + base);
    await open(base);
    const bell = page.getByRole('link', { name: en.notifications.title, exact: true });
    await bell.locator('[aria-live]').waitFor();
    // A failed receipt must leave the bell active until a successful refresh.
    await page.route(
      '**/api/notifications/seen',
      (route) =>
        route.fulfill({ status: 422, json: { success: false, message: 'Fixture rejected' } }),
      { times: 1 },
    );
    await bell.click();
    await page.waitForURL(origin + '/notifications');
    const login = page.getByText(en.notifications.events.login, { exact: true }).first();
    await login.waitFor();
    await page.getByText(en.notifications.receiptFailed, { exact: true }).waitFor();
    await bell.locator('[aria-live]').waitFor();
    await page
      .locator('main')
      .getByRole('button', { name: en.notifications.refresh, exact: true })
      .click();
    await bell.locator('[aria-live]').waitFor({ state: 'detached' });
    await open('/notifications');
    await login.waitFor();
    assert.equal(await bell.locator('[aria-live]').count(), 0);
    // Visiting destinations must not consume new feed receipts. Never subscribe
    // the test browser or contact a real push or Telegram provider here.
    let seen = 0;
    page.on('request', (r) => {
      if (r.url().endsWith('/api/notifications/seen')) seen++;
    });
    await page.getByRole('tab', { name: en.delivery.push }).click();
    await page.getByText(en.delivery.lock).waitFor();
    await page.getByRole('tab', { name: en.delivery.telegram }).click();
    await page.getByText(en.delivery.private).waitFor();
    await page.getByRole('tab', { name: en.delivery.history }).click();
    await page.getByText(en.delivery.empty).waitFor();
    assert.equal(seen, 0);
    await page.getByRole('tab', { name: en.delivery.feed }).click();
    await login.click();
    await page.waitForURL(origin + '/security');
    for (const path of [
      '/',
      '/security',
      base,
      base + '/mini-apps',
      base + '/modules',
      ...MODULES.map((m) => base + '/m/' + m.key),
    ])
      await open(path);
    await page.setViewportSize({ width: 360, height: 800 });
    await verifyReplies(page, origin + base + '/m/support');
    await open(base + '/m/media-library');
    await page.getByRole('button', { name: 'support.gif', exact: true }).waitFor();
    // Mobile keeps a hidden navigation drawer mounted. It must not intercept file pastes.
    await page.evaluate(() => {
      const data = new DataTransfer();
      data.items.add(new File(['sample'], 'clipboard.txt', { type: 'text/plain' }));
      document.body.dispatchEvent(
        new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData: data }),
      );
    });
    await page.getByRole('button', { name: 'clipboard.txt', exact: true }).waitFor();
    await page.reload({ waitUntil: 'domcontentloaded' });
    for (const name of ['support.gif', 'clipboard.txt'])
      await page.getByRole('button', { name, exact: true }).click();
    await page.getByRole('button', { name: en.files.move, exact: true }).click();
    const move = page.getByRole('dialog');
    await move.getByRole('combobox', { name: en.files.folder, exact: true }).fill('Workshop');
    await move.getByRole('button', { name: en.actions.save, exact: true }).click();
    await move.waitFor({ state: 'hidden' });
    await page.getByRole('searchbox').fill('Workshop');
    await page.getByRole('button', { name: 'clipboard.txt', exact: true }).waitFor();
    await page.getByRole('button', { name: 'support.gif', exact: true }).waitFor();
    for (const lang of ['en', 'tr', 'de', 'ru']) {
      await page.evaluate((lang) => {
        localStorage.setItem('studio_language', lang);
        localStorage.setItem('studio-theme-mode', ['tr', 'de'].includes(lang) ? 'dark' : 'light');
      }, lang);
      await open(base + '/m/support');
      await page.waitForFunction((expected) => document.documentElement.lang === expected, lang);
      await page.evaluate(() => document.fonts.ready.then(() => true));
      assert.ok(
        await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1),
        'Mobile overflow ' + lang,
      );
    }
    assert.deepEqual(errors, []);
    console.log(
      'Verified ' +
        MODULES.length +
        ' module routes, 6 standalone routes, notification read state and sign-in links, integrated quick replies and legacy reply links, mobile file paste and bulk organization, mobile support in four languages, keyboard toggle payload and failed-save recovery.',
    );
  } finally {
    if (!page.isClosed()) {
      await page
        .evaluate(() => {
          localStorage.removeItem('studio_language');
          localStorage.removeItem('studio-theme-mode');
        })
        .catch(() => undefined);
      await page.close();
    }
  }
}

// A dropped response after acceptance must only cause a receipt GET.
async function verifyReplies(page: Page, url: string) {
  const scope = '**/api/bots/smoke/support/';
  const submissions: { telegramId: number; replyTo: string; files: { kind: string }[] }[] = [];
  let sent = 0,
    checked = 0;
  await page.route(scope + 'threads', (route) =>
    route.fulfill({
      json: {
        success: true,
        data: [71, 72].map((telegram_id) => ({
          telegram_id,
          latest_id: telegram_id === 71 ? 'first-incoming' : 'another-message',
          unread: false,
          read_at: null,
          sender_name: 'Test ' + telegram_id,
          unanswered_count: telegram_id === 71 ? 2 : 0,
          message_count: 1,
          last_activity: '2026-01-01T00:00:00Z',
          last_message: 'hello',
        })),
      },
    }),
  );
  await page.route(scope + 'threads/*/messages', (route) =>
    route.fulfill({
      json: {
        success: true,
        data: [
          {
            telegram_id: 71,
            user_message_id: 22,
            id: 'first-incoming',
            direction: 'in',
            message_text: 'Original question',
            media_type: 'text',
            created_at: '2026-01-01T00:00:00Z',
          },
        ],
      },
    }),
  );
  await page.route(scope + 'reply', (route) => {
    submissions.push(route.request().postDataJSON());
    sent++;
    return route.abort('failed');
  });
  await page.route(scope + 'reply/*', (route) => {
    checked++;
    return route.fulfill({ json: { success: true, data: { state: 'sent' } } });
  });
  await page.goto(url, { waitUntil: 'domcontentloaded' });
  await page
    .locator('#thread-71')
    .getByText(en.support.waiting + ' · 2')
    .waitFor();
  const filter = page.getByTitle(en.support.filter);
  await filter.click();
  await page.locator('#thread-72').waitFor({ state: 'detached' });
  await filter.click();
  const search = page.getByPlaceholder(en.support.search);
  await search.fill('Test 72');
  await page.locator('#thread-71').waitFor({ state: 'detached' });
  await page.getByRole('checkbox', { name: en.support.selectAll }).check();
  await page.getByRole('button', { name: en.support.read, exact: true }).waitFor();
  await search.fill('');
  await page.locator('#thread-71').click();
  await page.route('**/api/bots/smoke/telegram/71', (route) =>
    route.fulfill({
      json: {
        success: true,
        data: {
          id: 71,
          type: 'private',
          title: 'Test 71',
          role: 'private',
          rights: [],
          defaults: [],
          recent: [],
          forum: false,
          direct: false,
        },
      },
    }),
  );
  await page.getByRole('button', { name: en.support.advanced }).click();
  await page.getByRole('tab', { name: en.tg.tab.send, exact: true }).waitFor();
  assert.equal(await page.getByRole('dialog').count(), 0);
  await page.getByRole('button', { name: en.support.quick }).click();
  await page.getByRole('button', { name: en.actions.reply, exact: true }).click();
  await page
    .getByRole('button', { name: en.mediaLibrary.pickerTitle, exact: true })
    .first()
    .click();
  const picker = page.getByRole('dialog').last();
  const file = picker.locator('input[type=file]');
  await file.setInputFiles({
    name: 'support.gif',
    mimeType: 'image/gif',
    buffer: Buffer.from('R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==', 'base64'),
  });
  await picker.getByRole('button', { name: 'support.gif', exact: true, pressed: true }).waitFor();
  await picker.getByRole('button', { name: en.files.attach, exact: true }).click();
  await page.locator('main').getByText('support.gif', { exact: true }).waitFor();

  const editor = page.getByPlaceholder(en.support.replyPlaceholder);
  await editor.fill('first');
  await page.getByText(en.support.clearFilter, { exact: true }).first().click();
  await page.locator('#thread-72').click();
  await editor.waitFor();
  assert.equal(await editor.inputValue(), '');
  assert.equal(await page.getByText('support.gif', { exact: true }).count(), 0);
  await editor.fill('second');
  await page.getByText(en.support.clearFilter, { exact: true }).first().click();
  await page.locator('#thread-71').click();
  assert.equal(await editor.inputValue(), 'first');
  await editor.press('Control+Enter');
  await page.waitForFunction(() =>
    Array.from(document.querySelectorAll('main textarea[placeholder]')).some(
      (el) => (el as HTMLTextAreaElement).value === '',
    ),
  );
  assert.deepEqual([sent, checked], [1, 1]);
  assert.equal(submissions[0].telegramId, 71);
  assert.equal(submissions[0].replyTo, 'first-incoming');
  assert.equal(submissions[0].files[0].kind, 'animation');
  await page.getByText('support.gif', { exact: true }).waitFor({ state: 'detached' });
  await page.unrouteAll({ behavior: 'wait' });
}

// Exercise the merged flow against the disposable smoke bot, including a retry of a saved rule.
async function verifyQuickReply(page: Page, bot: string) {
  const target = bot + '/m/autoresponder';
  const dialog = page.getByRole('dialog');
  await page.goto(bot + '/reply', { waitUntil: 'domcontentloaded' });
  await page.waitForURL(target + '?reply=new');
  await dialog.getByRole('button', { name: en.guide.example, exact: true }).click();
  await dialog.getByRole('button', { name: en.guide.saveTest, exact: true }).click();
  await dialog.getByText(en.guide.tested, { exact: true }).waitFor();
  const id = new URL(page.url()).searchParams.get('rule');
  assert.ok(id);
  await page.goto(bot + '/reply?rule=' + encodeURIComponent(id), { waitUntil: 'domcontentloaded' });
  await page.waitForURL(target + '?rule=' + encodeURIComponent(id));
  assert.equal(
    await dialog.getByLabel(en.guide.question, { exact: true }).inputValue(),
    en.guide.exampleQuestion,
    'The legacy rule link did not restore the saved trigger',
  );
  await dialog.getByRole('button', { name: en.guide.retest, exact: true }).click();
  await dialog.getByText(en.guide.tested, { exact: true }).waitFor();
  await dialog.getByRole('button', { name: en.guide.manageReplies, exact: true }).click();
  await page.waitForURL(target);
  const trigger = page.locator('main table').getByText(en.guide.exampleQuestion, { exact: true });
  await trigger.first().waitFor();
  assert.equal(await trigger.count(), 1, 'Retesting should keep exactly one saved trigger');
  await page.getByRole('button', { name: en.guide.reply, exact: true }).click();
  await dialog.getByRole('button', { name: en.guide.example, exact: true }).click();
  await dialog.getByRole('button', { name: en.guide.saveTest, exact: true }).click();
  await dialog.getByText(en.guide.duplicate, { exact: true }).waitFor();
  await dialog.getByRole('button', { name: en.actions.cancel, exact: true }).click();
  await page.getByRole('button', { name: en.ux.leave, exact: true }).click();
  await dialog.waitFor({ state: 'hidden' });
  await page.getByRole('button', { name: en.ux.add.autoresponder, exact: true }).click();
  await dialog.getByLabel(labels.autoresponder.fields.command.label, { exact: true }).waitFor();
  await page.keyboard.press('Escape');
  await dialog.waitFor({ state: 'hidden' });
}
