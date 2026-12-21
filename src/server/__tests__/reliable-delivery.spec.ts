import { beforeAll, afterAll, describe, expect, it, mock } from 'bun:test';
import { Database } from 'bun:sqlite';
import { validateSync } from 'class-validator';
import { createHmac } from 'node:crypto';
import { studioDb } from './helpers/studio-db';
import { approveCheckout, PaymentEventsService } from '../bot-engine/payment-events.service';
import { MiniAppModel } from '../modules/mini-apps/mini-app.model';
import { MiniAppsService } from '../modules/mini-apps/mini-apps.service';
import { MiniAppsController } from '../modules/mini-apps/mini-apps.controller';
import { StarsReviewService } from '../modules/mini-apps/stars-review.service';
import { StarsFulfilmentService } from '../modules/mini-apps/stars-fulfilment.service';
import { SupportModel } from '../modules/support/support.model';
import { WebhooksService } from '../modules/webhooks/webhooks.service';
import { WebhookOutboxService } from '../modules/webhooks/webhook-outbox.service';
import { CreateWebhookEndpointDto } from '../modules/webhooks/dto/webhooks.dto';

class FakeWorker extends WebhookOutboxService {
  replies: number[] = [];
  sent: Array<{ body: string; headers: Record<string, string> }> = [];
  protected override async post(_url: string, body: string, headers: Record<string, string>) {
    this.sent.push({ body, headers });
    return new Response(null, {
      status: this.replies.shift() ?? 200,
      headers: { 'Retry-After': '30' },
    });
  }
}

describe('durable Studio events', () => {
  let state: Awaited<ReturnType<typeof studioDb>>;
  let outbox: FakeWorker,
    apps: MiniAppsService,
    hooks: WebhooksService,
    stars: StarsFulfilmentService,
    support: SupportModel;
  const emit = mock(() => {});
  const pool = {
    getBot: () => ({
      api: { createInvoiceLink: async () => 'https://t.me/invoice', sendMessage: async () => ({}) },
    }),
  };
  const ledger = new PaymentEventsService();
  beforeAll(async () => {
    state = await studioDb((sql) => {
      sql.exec(`INSERT INTO bots (id,name,token,is_active) VALUES ('test','Test','fake',0);
        INSERT INTO mini_apps(id,bot_id,name,slug,title,template_type,config_json) VALUES
        ('f','test','Form','f','Form','forms','{"fields":[{"id":"name","label":"Name","required":true}]}'),
        ('g','test','Other','g','Untouched','forms','{}'),
        ('wheel','test','Spin','wheel','Spin','spin','{"prizes":[{"label":"A","points":4}]}');
        INSERT INTO bot_settings(bot_id,key,value) VALUES
        ('test','spin_wheel_123','"2026-01-02"'),('test','checkin_123','"2026-01-02"'),
        ('test','forms_g','not JSON'),('test','forms_unknown','[]');
        INSERT INTO support_messages(id,bot_id,telegram_id,direction,sender_name,message_text,created_at)
        VALUES('msg','test',123,'user','Ada','Hello','2026-01-01T00:00:00.000Z');
      UPDATE support_messages SET admin_chat_id=-10,forum_topic_id=3 WHERE id='msg';`);
      const list = Array.from({ length: 1000 }, (_, i) => ({
        answers: { Name: 'Visitor ' + i },
        at: '2026-01-01T00:00:00.000Z',
        telegramId: 1000 + i,
      }));
      sql.run("INSERT INTO bot_settings(bot_id,key,value) VALUES('test','forms_f',?)", [
        JSON.stringify(list),
      ]);
    });
    const { db } = state;
    await state.bot('other');
    outbox = new FakeWorker(db);
    support = new SupportModel(db, { emit } as never);
    hooks = new WebhooksService(db, pool as never);
    apps = new MiniAppsService(new MiniAppModel(db), db, pool as never, outbox, support);
    stars = new StarsFulfilmentService(ledger, db, outbox);
  });
  afterAll(async () => {
    await state?.close();
  });

  it('imports all valid answers in original order, preserves invalid sources and handles row 1001', async () => {
    const { db } = state;
    expect(await db.formSubmission.count()).toBe(1000);
    expect(await db.botSetting.count({ where: { key: 'forms_f' } })).toBe(0);
    expect(
      await db.botSetting.count({ where: { key: { in: ['forms_g', 'forms_unknown'] } } }),
    ).toBe(2);
    const old = await apps.formPage('test', 'f', 0);
    expect(old.rows[0]?.telegramId).toBe(1000);
    expect(await db.rewardClaim.count({ where: { telegramId: 123n, day: '2026-01-02' } })).toBe(2);
    await apps.submitForm('test', 'f', 41, {}, [{ id: 'name', label: 'untrusted', value: '=1+2' }]);
    const first = await apps.formPage('test', 'f', 0);
    expect(first.total).toBe(1001);
    expect(first.rows[0].answers).toEqual({ Name: '=1+2' });
    expect((await apps.formPage('test', 'f', 40)).rows[0]?.telegramId).toBe(1999);
    const csv = await new MiniAppsController(
      apps,
      stars,
      new StarsReviewService(pool as never, db),
    ).forms('test', 'f', 'csv');
    expect(String(csv).split('\r\n')).toHaveLength(1002);
    expect(csv).toContain("'=1+2");
    const download = apps.formCsv('test', 'f', true);
    const head = await download.next();
    expect(head.value).toBe('\ufeffsubmissionId,telegramId,at,answer.Name');
    // New rows cannot move the boundaries of an in-progress export.
    await apps.submitForm('test', 'f', 47, {}, [
      { id: 'name', label: 'Name', value: 'added after start' },
    ]);
    const chunks = [head.value];
    for await (const chunk of download) chunks.push(chunk);
    expect(chunks.join('')).toBe('\ufeff' + csv);
    expect((await apps.formCsv('other', 'f', true).next()).done).toBe(true);
    expect((await apps.formPage('other', 'f', 0)).total).toBe(0);
  });
  it('rolls back the form if its event cannot be saved and accepts the same submission after recovery', async () => {
    const { db } = state;
    const endpoint = await hooks.create('test', {
      url: 'https://example.org/form',
      events: ['form_submitted'],
    });
    await db.$executeRawUnsafe(
      "CREATE TRIGGER fail_form_event BEFORE INSERT ON webhook_deliveries WHEN NEW.event='form_submitted' BEGIN SELECT RAISE(ABORT,'test failure'); END",
    );
    const submit = () => apps.submitForm('test', 'f', 59, { Name: 'Retry me' });
    await expect(submit()).rejects.toThrow();
    expect(await db.formSubmission.count({ where: { telegramId: 59n } })).toBe(0);
    expect(await db.webhookDelivery.count({ where: { event: 'form_submitted' } })).toBe(0);
    await db.$executeRawUnsafe('DROP TRIGGER fail_form_event');
    const result = await submit();
    expect(result.received).toBe(true);
    expect(await db.formSubmission.count({ where: { telegramId: 59n } })).toBe(1);
    const rows = await db.webhookDelivery.findMany({ where: { event: 'form_submitted' } });
    expect(rows).toHaveLength(1);
    expect(JSON.parse(rows[0].body).payload.id).toBe(result.id);
    await hooks.change('test', 'endpoints', endpoint.id);
    await db.webhookDelivery.deleteMany({ where: { event: 'form_submitted' } });
  });
  it('preserves sender and message direction in the shared inbox and draft history', async () => {
    expect((await support.listThreads('test'))[0]?.sender_name).toBe('Ada');
    await apps.submitSupport('test', 123, 'new request', 'Ada New');
    expect(emit).toHaveBeenCalledWith('support', 'test');
    const [thread] = await support.listThreads('test');
    expect(thread).toMatchObject({
      sender_name: 'Ada New',
      last_message: 'new request',
      message_count: 2,
    });
    expect(await support.getThreadHistory('test', 123)).toEqual([
      { direction: 'in', message_text: 'Hello' },
      { direction: 'in', message_text: 'new request' },
    ]);
    await apps.submitSupport('test', 124, 'no name');
    expect(
      (await support.listThreads('test')).find((t) => t.telegram_id === 124)?.sender_name,
    ).toBeNull();
  });
  it('keeps the same latest message in the inbox and the reply draft for tied times', async () => {
    await state.db.supportMessage.createMany({
      data: [
        {
          botId: 'test',
          id: 'z',
          telegramId: 131n,
          direction: 'in',
          senderName: 'Grace',
          messageText: 'Hi',
          createdAt: '2026-01-01',
        },
        {
          botId: 'test',
          id: 'a',
          telegramId: 131n,
          direction: 'out',
          senderName: 'Admin',
          messageText: 'Reply',
          createdAt: '2026-01-01',
        },
      ],
    });
    const thread = (await support.listThreads('test')).find((t) => t.telegram_id === 131);
    expect(thread).toMatchObject({ sender_name: 'Grace', last_message: 'Reply', message_count: 2 });
    expect((await support.getThreadHistory('test', 131, 1))[0]).toEqual({
      direction: 'out',
      message_text: 'Reply',
    });
  });
  it('reuses verified topics, deduplicates concurrent opens, and scopes replies to the active forum', async () => {
    const { db } = state;
    await db.botModule.create({
      data: {
        botId: 'test',
        moduleKey: 'support',
        configJson: '{"adminChatId":-10}',
        isEnabled: 1,
      },
    });
    const createForumTopic = mock(async () => ({ message_thread_id: 3 }));
    const bot = { api: { createForumTopic } } as never;
    expect(await support.ensureTopic(bot, 'test', -10, 123, 'Ada', null)).toBe(3);
    expect(createForumTopic).not.toHaveBeenCalled();
    expect(await support.findLatestTopicForUser('test', 123)).toEqual({
      admin_chat_id: -10,
      forum_topic_id: 3,
    });
    await db.botModule.updateMany({
      where: { botId: 'test', moduleKey: 'support' },
      data: { configJson: '{"adminChatId":-11}' },
    });
    expect(await support.findLatestTopicForUser('test', 123)).toBeNull();
    const open = () => support.ensureTopic(bot, 'test', -11, 321, 'Grace', null);
    expect(await Promise.all([open(), open()])).toEqual([3, 3]);
    expect(createForumTopic).toHaveBeenCalledTimes(1);
    const restarted = new SupportModel(db, { emit } as never);
    expect(await restarted.findTopicUser('test', -11, 3)).toBe(321);
    expect(await restarted.findTopicUser('test', -10, 3)).toBe(123);
    expect(await restarted.findTopicUser('other', -10, 3)).toBeNull();
    await db.botModule.updateMany({
      where: { botId: 'test', moduleKey: 'support' },
      data: { isEnabled: 0 },
    });
    expect(await restarted.findLatestTopicForUser('test', 321)).toBeNull();
    expect(await restarted.findTopicUser('test', -12, 3)).toBeNull();
  });
  it('commits a single daily claim and rolls it back if points cannot be stored', async () => {
    const { db } = state;
    await db.$executeRawUnsafe(
      "CREATE TRIGGER deny_points BEFORE INSERT ON bot_users BEGIN SELECT RAISE(ABORT, 'test failure'); END",
    );
    await expect(apps.checkin('test', 70, 8)).rejects.toThrow();
    expect(await db.rewardClaim.count({ where: { telegramId: 70n } })).toBe(0);
    await db.$executeRawUnsafe('DROP TRIGGER deny_points');
    const results = await Promise.allSettled([
      apps.checkin('test', 70, 8),
      apps.checkin('test', 70, 8),
    ]);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect((await apps.getLoyalty('test', 70)).points).toBe(8);
    await apps.spin('test', 'wheel', 70);
    await expect(apps.spin('test', 'wheel', 70)).rejects.toThrow();
    expect((await apps.getLoyalty('test', 70)).points).toBe(12);
  });
  it('validates the number and length of events independently', () => {
    const errors = (events: string[]) =>
      validateSync(
        Object.assign(new CreateWebhookEndpointDto(), { url: 'https://example.org', events }),
      ).length;
    expect(errors([])).toBe(0);
    expect(errors(['order_paid'])).toBe(0);
    expect(errors(['a'.repeat(65)])).toBeGreaterThan(0);
    expect(errors(Array(21).fill('order_paid'))).toBeGreaterThan(0);
  });
  it('never returns a previous signing key or the target query in list responses', async () => {
    const endpoint = await hooks.create('test', {
      url: 'https://example.org/path?key=not-for-logs',
      events: ['unused'],
    });
    const inbound = await hooks.createInbound('test', { targetChatId: '123' });
    const list = JSON.stringify([await hooks.list('test'), await hooks.listInbound('test')]);
    expect(list).not.toContain(endpoint.secret);
    expect(list).not.toContain(inbound.secret);
    expect(list).not.toContain('not-for-logs');
    expect(endpoint.secret.length).toBeGreaterThanOrEqual(32);
    const rotated = await hooks.change('test', 'endpoints', endpoint.id, true);
    expect(rotated.secret).not.toBe(endpoint.secret);
    expect(() => hooks.create('test', { url: 'https://example.org', secret: 'short' })).toThrow();
    const payload = Buffer.from('{ "count": 1 }');
    const signature = createHmac('sha256', inbound.secret).update(payload).digest('hex');
    expect(await hooks.receive('test', inbound.hookId, payload, signature, {})).toBe('ok');
    expect(await hooks.receive('test', inbound.hookId, Buffer.from('{}'), signature, {})).toBe(
      'invalid',
    );
  });

  it('recovers an interrupted payment, verifies buyer and amount, and deduplicates charges', async () => {
    const { db } = state;
    const shop = await apps.create('test', {
      name: 'Shop',
      slug: 'shop',
      templateType: 'ecommerce',
      config: { products: [{ id: 'x', price: 15, title: 'Book' }] },
    });
    const { orderId } = await apps.createStarsCheckout('test', String(shop.id), 700, [
      { id: 'x', quantity: 2 },
    ]);
    const checkout = {
      invoice_payload: 'order:' + orderId,
      currency: 'XTR',
      total_amount: 30,
      from: { id: 700 },
    };
    expect(await approveCheckout(db, 'test', checkout)).toBe(true);
    expect(await approveCheckout(db, 'other', checkout)).toBe(false);
    for (const patch of [{ from: { id: 701 } }, { currency: 'USD' }, { total_amount: 29 }]) {
      expect(await approveCheckout(db, 'test', { ...checkout, ...patch })).toBe(false);
    }
    await hooks.create('test', {
      url: 'https://example.org/path?private=value',
      events: ['order_paid'],
    });
    const receipt = {
      botId: 'test',
      telegramId: 700,
      invoicePayload: checkout.invoice_payload,
      telegramPaymentChargeId: 'charge',
      totalAmount: 30,
      currency: 'XTR',
    };
    await stars.record({ ...receipt, totalAmount: 29, telegramPaymentChargeId: 'mismatch' });
    expect((await stars.list('test', true))[0].state).toBe('review');
    await db.$executeRawUnsafe(
      "CREATE TRIGGER deny_event BEFORE INSERT ON webhook_deliveries BEGIN SELECT RAISE(ABORT,'test failure'); END",
    );
    await expect(stars.record(receipt)).rejects.toThrow();
    expect(await db.webhookDelivery.count()).toBe(0);
    expect((await db.miniAppOrder.findUniqueOrThrow({ where: { id: orderId } })).status).toBe(
      'pending_payment',
    );
    expect(await db.starsPayment.count({ where: { state: 'pending' } })).toBe(1);
    await db.$executeRawUnsafe('DROP TRIGGER deny_event');
    const reopened = state.connect();
    try {
      const worker = new FakeWorker(reopened);
      const restarted = new StarsFulfilmentService(ledger, reopened, worker);
      await restarted.recover();
      await restarted.record(receipt);
      await restarted.record({ ...receipt, telegramPaymentChargeId: 'second' });
      expect(await reopened.starsPayment.count({ where: { state: 'paid' } })).toBe(1);
      expect(await reopened.starsPayment.count({ where: { state: 'review' } })).toBe(2);
      expect(await approveCheckout(reopened, 'test', checkout)).toBe(false);
      expect(await reopened.webhookDelivery.count({ where: { event: 'order_paid' } })).toBe(1);
      worker.replies = [503];
      await Promise.all([worker.drain(), worker.drain()]);
      expect(worker.sent).toHaveLength(1);
      const delivery = await reopened.webhookDelivery.findFirstOrThrow();
      expect(delivery.state).toBe('pending');
      expect(delivery.nextAttemptAt.getTime()).toBeGreaterThan(Date.now() + 25000);
      await reopened.webhookDelivery.update({
        where: { id: delivery.id },
        data: { nextAttemptAt: new Date(0) },
      });
      const next = new FakeWorker(reopened);
      await next.drain();
      expect(next.sent[0]).toEqual(worker.sent[0]);
      // Simulate a receiver committing its effect but losing the first response.
      const receiver = new Database(':memory:');
      try {
        receiver.exec(
          'CREATE TABLE processed(event_id TEXT PRIMARY KEY); CREATE TABLE credits(amount INTEGER)',
        );
        const apply = receiver.transaction((body: string) => {
          const payload = JSON.parse(body);
          if (
            receiver.query('INSERT OR IGNORE INTO processed VALUES(?)').run(payload.eventId).changes
          ) {
            receiver.query('INSERT INTO credits VALUES(?)').run(payload.payload.total);
          }
        });
        apply(worker.sent[0].body);
        apply(next.sent[0].body);
        expect(receiver.query('SELECT count(*),sum(amount) FROM credits').values()).toEqual([
          [1, 30],
        ]);
      } finally {
        receiver.close();
      }
      expect(next.sent[0].headers['X-Studio-Event-Id']).toBe(delivery.eventId);
      expect((await reopened.webhookDelivery.findFirstOrThrow()).body).toBe('');
      expect(JSON.stringify(await next.log('test'))).not.toContain('private');
    } finally {
      await reopened.$disconnect();
    }
  });
  it('honours HTTP 429 and permits explicit retry after a permanent error', async () => {
    await state.db.$transaction((tx) => outbox.enqueue(tx, 'test', 'unused', { sample: true }));
    outbox.replies = [429, 400, 200];
    await outbox.drain();
    const item = await state.db.webhookDelivery.findFirstOrThrow({ where: { event: 'unused' } });
    expect(item.nextAttemptAt.getTime()).toBeGreaterThan(Date.now() + 25000);
    await state.db.webhookDelivery.update({
      where: { id: item.id },
      data: { nextAttemptAt: new Date(0) },
    });
    await outbox.drain();
    expect((await outbox.log('test', true))[0]?.status).toBe(400);
    await expect(outbox.retry('other', item.id)).rejects.toThrow();
    await outbox.retry('test', item.id);
    await outbox.drain();
    expect(await outbox.log('test', true)).toHaveLength(0);
    expect(new Set(outbox.sent.map((r) => r.headers['X-Studio-Event-Id'])).size).toBe(1);
  });
});
