import { test, expect } from 'bun:test';
import { randomBytes } from 'node:crypto';
import { join } from 'node:path';
import { generateVAPIDKeys } from 'web-push';
import { studioDb } from './helpers/studio-db';
import { DeliveryController } from '../notifications/delivery.controller';
import { NotificationWorker } from '../notifications/worker';
import { WebPushService, provider, grantActive } from '../notifications/web-push.service';
import {
  TelegramDestinationService,
  checkPrivate,
  canPost,
} from '../notifications/telegram-destination.service';
import { nextDigest } from '../notifications/quiet';
import { quietPeriod, includeTarget, DeliveryProblem, type Payload } from '../notifications/policy';
import { defaults, initialQuiet, kinds } from '../notifications/contract';
import { labels } from '../notifications/labels';
import { StudioKeys } from '../database/studio-keys';
import { HealthModel } from '../modules/health-monitor/health.model';
import { SupportModel } from '../modules/support/support.model';

const viewer = { sessionId: 'local' };
async function fixture() {
  const s = await studioDb(),
    db = s.db;
  await s.bot();
  await db.session.create({
    data: {
      id: viewer.sessionId,
      browser: 'Test',
      ip: '127.0.0.1',
      deviceType: 'Desktop',
      os: 'Linux',
      createdAt: new Date().toISOString(),
    },
  });
  const push = new WebPushService(db, { store: new StudioKeys(join(s.dir, 'keys')) } as never);
  const tg = new TelegramDestinationService(db, { getSetting: () => undefined } as never);
  const api = new DeliveryController(
    db,
    push,
    tg,
    new SupportModel(db, { emit: () => {} } as never),
  );
  const worker = new NotificationWorker(db, push, tg);
  const deliveries: Payload[] = [];
  tg.prepare = async (_, p) => async () => {
    deliveries.push(p);
    return 'sent';
  };
  async function target(chatId = '-800', bots: string[] = [], quiet = initialQuiet) {
    return db.notificationTarget.create({
      data: {
        physical: 'telegram/' + chatId + '/0',
        lang: 'tr',
        type: 'telegram',
        name: 'group',
        route: { create: { bots: JSON.stringify(bots), events: JSON.stringify(defaults) } },
        schedule: { create: { rules: JSON.stringify(quiet) } },
        telegram: { create: { chatId, identity: '77', sender: 'default' } },
      },
    });
  }
  const support = (id: string) =>
    db.supportMessage.create({
      data: {
        id,
        botId: 'test',
        telegramId: 42n,
        direction: 'in',
        messageText: 'Hello',
        senderName: 'Ada',
        createdAt: new Date().toISOString(),
      },
    });
  return { ...s, db, target, push, tg, api, worker, deliveries, support };
}
test('catalog, trusted push providers, private Telegram types and rights', () => {
  expect(defaults.length).toBe(18);
  expect(kinds.length).toBe(36);
  for (const lang of Object.values(labels))
    for (const kind of kinds) expect(lang[kind]).toBeTruthy();
  for (const url of [
    'http://fcm.googleapis.com',
    'https://127.0.0.1',
    'https://evil.localhost',
    'https://fcm.googleapis.com.evil.test',
    'https://user@web.push.apple.com',
    'https://push.apple.com:8000',
  ])
    expect(provider(url)).toBe(false);
  expect(provider('https://updates.push.services.mozilla.com/wpush/v2/example')).toBe(true);
  for (const extra of [
    { username: 'public' },
    { type: 'private' },
    { active_usernames: ['alias'] },
    { linked_chat_id: -9 },
    { is_direct_messages: true },
  ])
    expect(() => checkPrivate({ type: 'channel', ...extra } as never, 0)).toThrow();
  expect(() => checkPrivate({ type: 'group' } as never, 12)).toThrow();
  expect(
    canPost(
      { type: 'channel' } as never,
      { status: 'administrator', can_post_messages: false } as never,
    ),
  ).toBe(false);
  expect(
    canPost(
      { type: 'group', permissions: { can_send_messages: true } } as never,
      { status: 'member' } as never,
    ),
  ).toBe(true);
});
test('overnight periods, exceptions and repeated/skipped local time', () => {
  const q = { ...initialQuiet, enabled: true, zone: 'UTC', days: [5] };
  expect(quietPeriod(q, new Date('2026-12-25T23:00Z'))?.until.toISOString()).toBe(
    '2026-12-26T08:00:00.000Z',
  );
  expect(quietPeriod(q, new Date('2026-12-26T01:00Z'), 'health_failed')).toBeNull();
  expect(quietPeriod(q, new Date('2026-12-26T08:00Z'))).toBeNull();
  const dst = { ...q, zone: 'Europe/Berlin', days: [6], end: '02:30' };
  expect(quietPeriod(dst, new Date('2026-03-29T00:00Z'))?.until.toISOString()).toBe(
    '2026-03-29T01:00:00.000Z',
  );
  expect(quietPeriod(dst, new Date('2026-10-25T00:45Z'))?.until.toISOString()).toBe(
    '2026-10-25T01:30:00.000Z',
  );
});
test('outbox follows rollback and deletion, isolates bot rules and protects newer support messages', async () => {
  const s = await fixture();
  try {
    await s.support('old');
    await s.target();
    await s.target('-801', ['other']);
    expect(await s.db.notificationOutbox.count()).toBe(0);
    await expect(
      s.db.$transaction(async (tx) => {
        await tx.studioNotification.create({ data: { kind: 'support' } });
        throw Error('rollback');
      }),
    ).rejects.toThrow();
    expect(await s.db.notificationOutbox.count()).toBe(0);
    await s.support('m1');
    await s.worker.tick();
    await s.worker.tick();
    expect(s.deliveries.length).toBe(1);
    expect(s.deliveries[0].body).toContain('Ada');
    expect(s.deliveries[0].body).toContain('Hello');
    const id = s.deliveries[0].id;
    expect((await s.api.open(viewer, id)).item?.ref).toBe('42');
    await s.support('m2');
    await expect(s.api.read(viewer, id)).rejects.toThrow();
    expect((await s.db.supportMessage.findUnique({ where: { id: 'm2' } }))?.readAt).toBeNull();
    await s.db.supportMessage.deleteMany();
    await s.worker.tick();
    expect(s.deliveries.length).toBe(1);
    await expect(s.api.open(viewer, id)).rejects.toThrow();
  } finally {
    await s.close();
  }
});
test('unknown attempts stay manual across restarts and only retry once', async () => {
  const s = await fixture();
  try {
    await s.target();
    await s.support('m1');
    s.tg.prepare = async () => async () => {
      throw Error('lost reply');
    };
    await s.worker.tick();
    const d = await s.db.notificationDelivery.findFirstOrThrow();
    expect(d.state).toBe('unknown');
    const restart = new NotificationWorker(s.db, s.push, s.tg);
    await restart.tick();
    expect(await s.db.notificationAttempt.count()).toBe(1);
    await s.api.retry(viewer, d.id, { confirmed: true, tries: 1 });
    await expect(s.api.retry(viewer, d.id, { confirmed: true, tries: 1 })).rejects.toThrow();
    s.tg.prepare = async () => async () => 'sent';
    await restart.tick();
    expect((await s.api.history(viewer, {}))[0].attempts.map((a) => a.manual)).toEqual([
      true,
      false,
    ]);
  } finally {
    await s.close();
  }
});
test('digest includes muted events once and excludes critical exceptions', async () => {
  const s = await fixture();
  try {
    await s.target('-123', [], {
      ...initialQuiet,
      enabled: true,
      zone: 'UTC',
      start: '01:00',
      end: '03:00',
      days: [5],
    });
    const createdAt = new Date('2026-01-02T02:00Z');
    for (const kind of ['paid', 'order', 'health_failed'])
      await s.db.studioNotification.create({ data: { botId: 'test', kind, createdAt } });
    await s.worker.route();
    expect(await s.db.notificationDigestItem.count()).toBe(2);
    await s.db.notificationSchedule.updateMany({ data: { rules: JSON.stringify(initialQuiet) } });
    await s.worker.tick();
    await s.worker.tick();
    expect(s.deliveries.length).toBe(2);
    expect(s.deliveries.filter((p) => p.title.includes('özeti')).length).toBe(1);
  } finally {
    await s.close();
  }
});
test('Web Push creates encrypted requests locally, expires invalid subscriptions and revokes grants', async () => {
  const s = await fixture();
  const original = globalThis.fetch;
  const contact = process.env.WEB_PUSH_SUBJECT;
  process.env.WEB_PUSH_SUBJECT = 'mailto:test@example.org';
  try {
    expect((await s.api.config()).key).toEqual((await s.api.config()).key);
    const data = {
      name: 'test',
      lang: 'en',
      persistent: true,
      subscription: {
        endpoint: 'https://fcm.googleapis.com/fcm/send/test-device',
        keys: {
          auth: randomBytes(16).toString('base64url'),
          p256dh: generateVAPIDKeys().publicKey,
        },
      },
    };
    const { id } = await s.api.device(viewer, data);
    const t = await s.db.notificationTarget.findFirstOrThrow({ include: includeTarget });
    expect(t.push?.sealed).not.toContain('test-device');
    await expect(
      s.api.device(viewer, {
        ...data,
        resume: true,
        subscription: {
          ...data.subscription,
          keys: { ...data.subscription.keys, auth: randomBytes(16).toString('base64url') },
        },
      }),
    ).rejects.toThrow();
    expect((await s.api.device(viewer, { ...data, resume: true })).id).toBe(id);
    expect(grantActive({ ...t.grant!, expires: new Date(1) })).toBe(true);
    expect(grantActive({ ...t.grant!, persistent: false, expires: new Date(1) })).toBe(false);
    let status = 201;
    const bodies: Uint8Array[] = [];
    globalThis.fetch = (async (url: unknown, options: RequestInit) => {
      expect(url).toBe(data.subscription.endpoint);
      bodies.push(options.body as Uint8Array);
      return new Response(null, { status });
    }) as unknown as typeof fetch;
    await s.support('push-msg');
    await s.worker.tick();
    expect(bodies.length).toBe(1);
    expect(bodies[0].length).toBeGreaterThan(90);
    expect(Buffer.from(bodies[0]).toString()).not.toContain('Hello');
    expect((await s.api.devices(viewer))[0].last?.state).toBe('accepted');
    status = 410;
    await s.api.test(viewer, id!);
    await s.worker.tick();
    expect(await s.db.pushSubscription.count()).toBe(0);
    await s.db.session.update({ where: { id: 'local' }, data: { isRevoked: 1 } });
    expect(await s.db.notificationTarget.count()).toBe(0);
  } finally {
    globalThis.fetch = original;
    if (contact === undefined) delete process.env.WEB_PUSH_SUBJECT;
    else process.env.WEB_PUSH_SUBJECT = contact;
    await s.close();
  }
});
test('loopback Bot API verifies channel, group and forum on every delivery, handles rate limits and linked chats', async () => {
  const s = await fixture();
  const previous = { ...process.env };
  const posts: Record<string, unknown>[] = [];
  let linked = false,
    rate = true;
  const server = Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
    async fetch(req) {
      const method = new URL(req.url).pathname.split('/').at(-1);
      const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
      const chat = Number(body.chat_id);
      if (method === 'sendMessage') {
        if (rate) {
          rate = false;
          return Response.json({
            ok: false,
            error_code: 429,
            description: 'Too many requests',
            parameters: { retry_after: 8 },
          });
        }
        posts.push(body);
      }
      const result =
        method === 'getMe'
          ? { id: 77, first_name: 'Test', username: 'test', is_bot: true }
          : method === 'getChat'
            ? {
                id: chat,
                type: chat === -101 ? 'channel' : chat === -102 ? 'group' : 'supergroup',
                title: 'Closed',
                is_forum: chat === -103,
                linked_chat_id: linked ? -101 : undefined,
              }
            : method === 'getChatMember'
              ? { status: 'administrator', can_post_messages: true }
              : { message_id: 7 };
      return Response.json({ ok: true, result });
    },
  });
  try {
    process.env.APP_URL = 'https://studio.example';
    process.env.HEALTH_ALERT_BOT_TOKEN = '77:offline';
    process.env.TELEGRAM_BOT_API_ROOT = server.url.origin;
    const tg = new TelegramDestinationService(s.db, { getSetting: () => undefined } as never);
    const api = new DeliveryController(s.db, s.push, tg, {} as never);
    const worker = new NotificationWorker(s.db, s.push, tg);
    for (const chatId of ['-101', '-102', '-103']) {
      const d = { chatId, sender: 'default', topic: chatId === '-103' ? 17 : 0 };
      const { identity } = await api.verify(d);
      const { id } = await api.add({ ...d, identity, lang: 'tr' });
      await api.patch(viewer, id, { version: 1, enabled: true, lang: 'tr', sender: 'default' });
    }
    await s.support('m1');
    await worker.tick();
    expect(await s.db.notificationDelivery.count({ where: { state: 'retry' } })).toBe(1);
    await s.db.notificationDelivery.updateMany({
      where: { state: 'retry' },
      data: { due: new Date(1) },
    });
    await worker.tick();
    expect(posts.length).toBe(3);
    expect(posts.filter((p) => p.message_thread_id === 17).length).toBe(1);
    expect(JSON.stringify(posts)).toContain('Sohbeti aç');
    linked = true;
    await s.support('m2');
    await worker.tick();
    expect(posts.length).toBe(3);
    expect(await s.db.notificationTarget.count({ where: { enabled: false } })).toBe(3);
  } finally {
    for (const key of ['TELEGRAM_BOT_API_ROOT', 'HEALTH_ALERT_BOT_TOKEN', 'APP_URL']) {
      if (previous[key] === undefined) delete process.env[key];
      else process.env[key] = previous[key];
    }
    await server.stop(true);
    await s.close();
  }
});

test('preview follows selected local weekdays and the current overnight interval', () => {
  const q = { ...initialQuiet, enabled: true, days: [5] };
  for (const at of ['2026-12-20T08:00Z', '2026-12-25T22:00Z'])
    expect(nextDigest(q, new Date(at))?.toISOString()).toBe('2026-12-26T05:00:00.000Z');
  expect(nextDigest({ ...q, digest: false }, new Date())).toBeUndefined();
});
test('a lease before the send recovers, an interrupted request stays unknown and stats cover the outbox', async () => {
  const s = await fixture();
  try {
    const t = await s.target();
    await s.support('result');
    expect((await s.api.stats(viewer)).pending).toBe(1);
    await s.worker.route();
    const d = await s.db.notificationDelivery.findFirstOrThrow();
    await s.db.notificationDelivery.update({ where: { id: d.id }, data: { due: new Date(1) } });
    await s.db.notificationDelivery.create({
      data: {
        targetId: t.id,
        kind: 'test',
        source: 'test/stale',
        state: 'sending',
        due: new Date(1),
        tries: 1,
        version: t.version,
        attempts: { create: { sequence: 1, result: 'sending', manual: false } },
      },
    });
    await s.worker.tick();
    expect(s.deliveries.length).toBe(1);
    expect(await s.api.stats(viewer)).toMatchObject({ unknown: 1, pending: 0 });
    expect(await s.db.notificationAttempt.count({ where: { result: 'unknown' } })).toBe(1);
    await expect(s.api.stats({ sessionId: 'bad' })).rejects.toThrow();
  } finally {
    await s.close();
  }
});
test('confirmed transient failures have a bounded retry budget', async () => {
  const s = await fixture();
  try {
    await s.target();
    await s.support('rate');
    s.tg.prepare = async () => async () => {
      throw new DeliveryProblem('rate', 'retry', 50);
    };
    for (let i = 1; i <= 5; i++) {
      await s.worker.tick();
      const d = await s.db.notificationDelivery.findFirstOrThrow();
      expect(d.tries).toBe(Math.min(i, 4));
      expect(d.state).toBe(i >= 4 ? 'failed' : 'retry');
      if (i < 4) expect(d.due.getTime() - Date.now()).toBeGreaterThan(45000);
      await s.db.notificationDelivery.updateMany({ data: { due: new Date(1) } });
    }
  } finally {
    await s.close();
  }
});
test('a large overnight digest waits for every outbox page', async () => {
  const s = await fixture();
  try {
    const q = {
      ...initialQuiet,
      enabled: true,
      zone: 'UTC',
      start: '01:00',
      end: '03:00',
      days: [5],
    };
    await s.target('-801', [], q);
    const createdAt = new Date('2025-01-03T02:00Z');
    await s.db.studioNotification.createMany({
      data: Array.from({ length: 70 }, () => ({ kind: 'paid', botId: 'test', createdAt })),
    });
    await s.worker.tick();
    expect(s.deliveries).toHaveLength(0);
    expect(await s.db.notificationOutbox.count()).toBe(6);
    await s.worker.route();
    await s.db.notificationSchedule.updateMany({ data: { rules: JSON.stringify(initialQuiet) } });
    await s.worker.tick();
    expect(s.deliveries).toHaveLength(1);
    expect(s.deliveries[0].title).toContain('70');
  } finally {
    await s.close();
  }
});

test('each of 36 event types resolves to its source and respects default and bot-specific routing', async () => {
  const s = await fixture();
  try {
    const global = await s.target();
    const all = await s.target('-802');
    const scoped = await s.target('-803', ['test']);
    const studio = [
      'login',
      'operatorLogin',
      'sessionEnded',
      'login_failed',
      'login_throttled',
      'master_key_changed',
      'master_key_change_failed',
      'backupFailed',
      'updateAvailable',
      'botDeleted',
    ];
    await s.db.notificationRoute.updateMany({
      where: { targetId: { in: [all.id, scoped.id] } },
      data: { events: JSON.stringify(kinds) },
    });
    await s.support('matrix');
    await s.db.studioNotification.createMany({
      data: kinds
        .filter((kind) => kind !== 'support')
        .map((kind) => ({
          kind,
          botId: studio.includes(kind) ? null : 'test',
          detail: 'token=secret-fixture',
        })),
    });
    for (let i = 0; i < 5; i++) await s.worker.tick();
    const rows = await s.db.notificationDelivery.findMany();
    for (const [id, events] of [
      [global.id, defaults],
      [all.id, kinds],
      [scoped.id, kinds.filter((k) => !studio.includes(k))],
    ] as const) {
      expect(
        rows
          .filter((d) => d.targetId === id && d.state === 'sent')
          .map((d) => d.kind)
          .sort(),
      ).toEqual([...events].sort());
    }
    for (const d of rows.filter((x) => x.targetId === all.id)) {
      const payload = s.deliveries.find((x) => x.id === d.id)!;
      expect(payload.open).toBe('/notifications/open/' + d.id);
      expect(payload.body).not.toContain('secret-fixture');
      expect(payload.label).toBeTruthy();
      expect(!!payload.read).toBe(d.kind === 'support');
      expect(d.kind).toBe((await s.api.open(viewer, d.id)).item!.kind);
    }
  } finally {
    await s.close();
  }
}, 12000);
test('a second Telegram destination never consumes retries for an independent legacy health chat', async () => {
  const s = await fixture();
  try {
    const model = new HealthModel(s.db);
    await s.target();
    await s.db.botSetting.createMany({
      data: [
        { botId: 'test', key: 'healthAlertsEnabled', value: '1' },
        { botId: 'test', key: 'healthAlertChatId', value: '-999' },
      ],
    });
    expect((await s.api.senders()).health).toEqual([{ name: 'test', chatId: '-999' }]);
    expect(await model.managed('-800')).toBe(true);
    expect(await model.managed('-999')).toBe(false);
    for (const reason of [null, 'managed'])
      await model.create({ botId: 'test', level: 'failed', message: 'local', reason, notified: 0 });
    await s.worker.tick();
    expect(s.deliveries).toHaveLength(2);
    expect((await model.listUndelivered()).map((e) => e.reason)).toEqual([null]);
    expect(await s.db.healthEvent.count({ where: { reason: 'managed', notified: 1 } })).toBe(1);
  } finally {
    await s.close();
  }
});

test('changing the route during Telegram verification cancels the in-flight preparation', async () => {
  const s = await fixture();
  try {
    const t = await s.target();
    await s.support('revoked');
    let posts = 0;
    s.tg.prepare = async () => {
      await s.db.notificationTarget.update({
        where: { id: t.id },
        data: { enabled: false, version: { increment: 1 } },
      });
      return async () => {
        posts++;
        return 'sent';
      };
    };
    await s.worker.tick();
    expect(posts).toBe(0);
    expect((await s.api.history(viewer, {}))[0]).toMatchObject({ state: 'cancelled', tries: 0 });
  } finally {
    await s.close();
  }
});
