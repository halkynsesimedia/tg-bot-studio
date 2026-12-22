import { expect, test } from 'bun:test';
import { studioDb } from './helpers/studio-db';
import { NotificationsController } from '../notifications/notifications.controller';
import { ChatConnectionModel } from '../modules/connections/chat-connection.model';
import { ConnectionsService } from '../modules/connections/connections.service';
import { NightModeService } from '../modules/night-mode/night-mode.service';

const session = (id: string) => ({
  id,
  browser: 'Firefox',
  os: 'Linux',
  deviceType: 'Desktop',
  ip: '127.0.0.1',
});
const a = { sessionId: 'a' };
const b = { sessionId: 'b' };

test('sign-ins are visible in other sessions and a delayed visit cannot erase new events', async () => {
  const s = await studioDb();
  try {
    const api = new NotificationsController(s.db);
    await s.db.session.create({ data: session('a') });
    const first = await api.list(a, {});
    expect(first.unread).toBe(1);
    expect(first.items[0]).toMatchObject({ kind: 'login', detail: 'Firefox · Linux' });
    expect(Date.parse(first.items[0].createdAt)).toBeGreaterThan(Date.now() - 60000);
    await s.db.session.create({ data: session('b') });
    expect((await api.seen(a, { through: first.latest })).unread).toBe(1);
    const current = await api.summary(b);
    expect(current.unread).toBe(2);
    expect((await api.seen(b, { through: current.latest })).unread).toBe(0);
    expect((await api.seen(b, { through: first.latest })).unread).toBe(0);
    expect((await api.summary(a)).unread).toBe(1);
    await s.db.session.update({ where: { id: 'b' }, data: { isRevoked: 1 } });
    await expect(api.summary(b)).rejects.toThrow();
    await s.db.securityLog.createMany({
      data: [{ event: 'login_failed' }, { event: 'login_failed' }],
    });
    expect((await api.list(a, { category: 'security' })).items.map((i) => i.kind)).toEqual([
      'login_failed',
      'sessionEnded',
      'login',
      'login',
    ]);
    await expect(api.seen(a, { through: -1 })).rejects.toThrow();
    await expect(api.list(a, { category: 'x' })).rejects.toThrow();
  } finally {
    await s.close();
  }
});
test('only pending discoveries are listed, even after re-observation, review and auto approval', async () => {
  const s = await studioDb();
  const model = new ChatConnectionModel(s.db);
  const service = new ConnectionsService(
    model,
    s.db,
    { getBot: () => undefined } as never,
    new NightModeService(s.db, {} as never),
  );
  try {
    await s.bot();
    await s.db.session.create({ data: session('a') });
    const api = new NotificationsController(s.db);
    const group = { botId: 'test', chatId: '-123', title: 'Club', type: 'supergroup' };
    await model.observeChat(group);
    await model.observeChat(group);
    const list = () => api.list(a, { category: 'groups' });
    const inbox = await list();
    expect(inbox.items).toHaveLength(1);
    expect(inbox.items[0]).toMatchObject({
      botId: 'test',
      kind: 'discovery',
      detail: 'Club',
      ref: '-123',
    });
    await api.seen(a, { through: inbox.latest });
    expect((await list()).items).toHaveLength(1);
    await service.review('test', '-123', true);
    expect((await list()).items).toHaveLength(0);
    await model.observeChat({ ...group, chatId: '-45', type: 'channel' });
    await service.review('test', '-45', false);
    expect((await list()).items).toHaveLength(0);
    await s.db.botModule.create({
      data: { botId: 'test', moduleKey: 'connections', configJson: '{"autoApprove":true}' },
    });
    expect(await model.observeChat({ ...group, chatId: '-77' })).toBe(true);
    expect((await list()).items).toHaveLength(0);
  } finally {
    service.onApplicationShutdown();
    await s.close();
  }
});
test('support respects bot filters and deletes, without exposing message bodies', async () => {
  const s = await studioDb();
  try {
    await s.bot();
    await s.bot('two');
    await s.db.session.create({ data: session('a') });
    const api = new NotificationsController(s.db);
    const message = {
      botId: 'test',
      direction: 'in',
      telegramId: 4242n,
      senderName: 'Morgan',
      messageText: 'private body',
    };
    const row = await s.db.supportMessage.create({ data: message });
    await s.db.supportMessage.create({ data: { ...message, direction: 'out' } });
    await s.db.supportMessage.create({ data: { ...message, botId: 'two' } });
    const inbox = await api.list(a, { category: 'support', botId: 'test' });
    expect(inbox.items).toHaveLength(1);
    expect(inbox.items[0]).toMatchObject({ botName: 'test', ref: '4242', detail: 'Morgan' });
    expect(JSON.stringify(inbox)).not.toContain('private body');
    await s.db.supportMessage.delete({ where: { id: row.id } });
    expect((await api.list(a, { botId: 'test' })).items).toHaveLength(0);
    await s.db.bot.delete({ where: { id: 'two' } });
    expect((await api.summary(a)).unread).toBe(1);
  } finally {
    await s.close();
  }
});
test('health and scheduled delivery transitions paginate without gaps when a new event arrives', async () => {
  const s = await studioDb();
  try {
    await s.bot();
    await s.db.session.create({ data: session('a') });
    const api = new NotificationsController(s.db);
    const post = await s.db.scheduledPost.create({
      data: {
        botId: 'test',
        targetChatId: '-12',
        messageText: 'body',
        scheduledAt: new Date().toISOString(),
        status: 'pending',
      },
    });
    await s.db.scheduledPost.update({ where: { id: post.id }, data: { status: 'unconfirmed' } });
    await s.db.healthEvent.createMany({
      data: Array.from({ length: 30 }, () => ({
        botId: 'test',
        level: 'failed',
        message: 'private',
      })),
    });
    const page = await api.list(a, {});
    expect(page.items).toHaveLength(30);
    expect(page.items[0].kind).toBe('health_failed');
    await s.db.healthEvent.create({ data: { botId: 'test', level: 'recovered', message: 'ok' } });
    expect((await api.list(a, { before: page.next })).items.map((i) => i.kind)).toEqual([
      'postUnknown',
      'login',
    ]);
    expect((await api.seen(a, { through: page.latest })).unread).toBe(1);
  } finally {
    await s.close();
  }
});

test('runtime alerts coalesce retries by bot and group without hiding a different failure', async () => {
  const s = await studioDb();
  try {
    await s.bot();
    await s.bot('second');
    const { recordRuntimeNotice } = await import('../notifications/runtime');
    for (const id of ['test', 'test', 'second'])
      await recordRuntimeNotice(s.db, 'nightRestore', id, '-123');
    await recordRuntimeNotice(s.db, 'nightClose', 'test', '-123');
    for (let i = 0; i < 2; i++) await recordRuntimeNotice(s.db, 'updateAvailable', null, '2.0.0');
    expect(await s.db.studioNotification.count()).toBe(4);
  } finally {
    await s.close();
  }
});

test('business, delivery and VIP alerts follow committed state changes without copying private payloads', async () => {
  const s = await studioDb();
  const { db } = s;
  try {
    await s.bot();
    const botId = 'test';
    await db.session.create({ data: session('a') });
    const api = new NotificationsController(db);
    const app = await db.miniApp.create({
      data: { botId, name: 'Workshop', slug: 'workshop', templateType: 'forms', title: 'Workshop' },
    });
    const appId = app.id,
      telegramId = 42n;
    await db.formSubmission.create({
      data: { appId, telegramId, answersJson: '["private"]', createdAt: new Date().toISOString() },
    });
    const amount = { botId, telegramId, totalAmount: 10, currency: 'XTR' };
    const order = await db.miniAppOrder.create({
      data: { ...amount, appId, status: 'pending', itemsJson: '[]' },
    });
    const chargeId = 'private-charge';
    await db.starsPayment.create({
      data: { ...amount, orderId: order.id, chargeId, state: 'review' },
    });
    await db.starsPayment.updateMany({ data: { state: 'paid' } });
    await db.starsRefund.create({ data: { botId, chargeId } });
    await db.vipSubscription.create({
      data: {
        botId,
        telegramId,
        channelId: -42n,
        expiresAt: '',
        state: 'waiting',
        inviteLink: 'private',
      },
    });
    await db.vipSubscription.updateMany({ data: { inviteStatus: 'failed' } });
    await db.vipSubscription.updateMany({ data: { state: 'active' } });
    await db.vipSubscription.updateMany({ data: { state: 'expired' } });
    const business = await api.list(a, { category: 'business' });
    expect(business.items.map((i) => i.kind)).toEqual([
      'vipExpired',
      'vipActive',
      'inviteFailed',
      'refund',
      'paid',
      'review',
      'order',
      'form',
    ]);
    expect(business.items.at(-1)).toMatchObject({ ref: appId, detail: 'Workshop' });
    await db.webhookDelivery.create({
      data: { botId, body: 'private', endpointId: 'local', eventId: 'test', event: 'example' },
    });
    await db.webhookDelivery.updateMany({ data: { state: 'failed' } });
    expect((await api.list(a, { category: 'operations' })).items[0].kind).toBe('webhookFailed');
    await db.broadcast.create({
      data: { botId, status: 'sending', messageText: 'private', targetType: 'all' },
    });
    await db.broadcast.updateMany({ data: { status: 'done', failedCount: 1 } });
    await db.giveaway.create({ data: { botId, title: 'Raffle', status: 'active' } });
    await db.giveaway.updateMany({ data: { status: 'finished' } });
    expect((await api.list(a, { category: 'publishing' })).items.map((i) => i.kind)).toEqual([
      'giveaway',
      'broadcastErrors',
    ]);
    expect(JSON.stringify(await api.list(a, {}))).not.toContain('private');
    const before = await api.summary(a);
    await expect(
      db.$transaction(async (tx) => {
        await tx.securityLog.create({ data: { event: 'master_key_changed' } });
        throw new Error('rollback');
      }),
    ).rejects.toThrow('rollback');
    expect(await api.summary(a)).toEqual(before);
  } finally {
    await s.close();
  }
});
