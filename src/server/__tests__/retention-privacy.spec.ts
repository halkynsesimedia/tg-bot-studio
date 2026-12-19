import { afterEach, beforeEach, describe, expect, it } from 'bun:test';
import { RetentionService } from '../database/retention.service';
import { PrivacyRuntime } from '../modules/privacy/privacy.runtime';
import { preflight } from '../database/storage.cli';
import { studioDb } from './helpers/studio-db';

describe('retention, erasure and old configuration', () => {
  let source: Awaited<ReturnType<typeof studioDb>>;
  let cleanup: RetentionService;
  const prior = new Map<string, string | undefined>();
  const old = '2000-01-01T00:00:00.000Z';
  const appId = 'survey';
  const scope = { botId: 'test', telegramId: 42n };

  beforeEach(async () => {
    source = await studioDb();
    for (const [key, value] of Object.entries({
      DATA_DIR: source.dir,
      DISABLE_NIGHTLY_BACKUP: '1',
      RETENTION_FORMS_DAYS: '1',
      RETENTION_SUPPORT_DAYS: '1',
      RETENTION_PAYMENT_DETAILS_DAYS: '0',
      RETENTION_ORDERS_DAYS: '1',
    })) {
      prior.set(key, process.env[key]);
      process.env[key] = value;
    }
    await source.bot();
    await source.bot('other');
    await source.db.miniApp.create({
      data: {
        id: appId,
        botId: 'test',
        title: 'Form',
        name: 'Form',
        templateType: 'forms',
        slug: 'qa',
      },
    });
    cleanup = new RetentionService(source.db, {} as never);
  });
  afterEach(async () => {
    cleanup?.onApplicationShutdown();
    for (const [key, value] of prior) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    await source?.close();
  });

  it('retains unresolved receipts independently of order expiry and keeps a replay marker', async () => {
    const { db } = source;
    for (const state of ['paid', 'review', 'pending']) {
      await db.starsPayment.create({
        data: {
          ...scope,
          chargeId: state,
          orderId: state,
          currency: 'XTR',
          totalAmount: 5,
          state,
          createdAt: new Date(old),
          settledAt: state === 'paid' ? new Date(old) : null,
        },
      });
    }
    for (const status of ['paid', 'pending_payment']) {
      await db.miniAppOrder.create({
        data: {
          ...scope,
          id: status,
          appId,
          totalAmount: 5,
          currency: 'XTR',
          itemsJson: '[]',
          createdAt: old,
          status,
        },
      });
    }
    await cleanup['runOnce']();
    expect(await db.miniAppOrder.count()).toBe(1);
    expect((await db.miniAppOrder.findFirstOrThrow()).status).toBe('pending_payment');
    expect(await db.starsPayment.count({ where: scope })).toBe(3);
    process.env.RETENTION_PAYMENT_DETAILS_DAYS = '1';
    await cleanup['runOnce']();
    expect(await db.starsPayment.count({ where: scope })).toBe(2);
    expect(await db.starsPayment.findFirst({ where: { chargeId: 'paid' } })).toMatchObject({
      state: 'paid',
      orderId: '',
      telegramId: 0n,
      totalAmount: 0,
      reason: 'ARCHIVED',
    });
    expect(await db.starsPayment.count()).toBe(3);
  });

  it('expires old personal event bodies with the source data and preserves financial deliveries', async () => {
    const { db } = source;
    for (const createdAt of [old, new Date().toISOString()]) {
      await db.formSubmission.create({
        data: { appId, telegramId: 42n, answersJson: '{}', createdAt },
      });
      for (const event of ['support_message', 'form_submitted', 'order_paid']) {
        await db.webhookDelivery.create({
          data: {
            botId: 'test',
            event,
            subjectId: 42n,
            body: '{}',
            endpointId: 'qa',
            eventId: event + createdAt,
            state: 'failed',
            createdAt: new Date(createdAt),
          },
        });
      }
    }
    await cleanup['runOnce']();
    expect(await db.formSubmission.count()).toBe(1);
    expect(await db.webhookDelivery.count()).toBe(4);
    expect(await db.webhookDelivery.count({ where: { event: 'order_paid' } })).toBe(2);
  });

  it('isolates user erasure by bot including retained event bodies and new module tables', async () => {
    const { db } = source;
    const privacy = new PrivacyRuntime(db, {} as never, { register: () => {} } as never);
    expect(await privacy['collectSummary']('test', 42)).toBeNull();
    for (const botId of ['test', 'other']) {
      await db.quiz.create({ data: { botId, id: 'quiz', definition: '{}' } });
      await db.quizPoll.create({ data: { botId, quizId: 'quiz', pollId: 'poll' } });
      await db.quizAnswer.create({ data: { botId, pollId: 'poll', telegramId: 42n } });
      await db.reactionCredit.create({
        data: { botId, chatId: 'group', messageId: 2, telegramId: 42n, emoji: 'x' },
      });
      await db.rewardClaim.create({
        data: { botId, telegramId: 42n, scope: 'checkin', day: '2026-01-01', points: 1 },
      });
      await db.webhookDelivery.create({
        data: {
          botId,
          event: 'form_submitted',
          subjectId: 42n,
          body: '{}',
          endpointId: 'qa',
          eventId: 'one',
          state: 'failed',
        },
      });
    }
    for (const telegramId of [42n, 43n])
      await db.formSubmission.create({
        data: { appId, telegramId, answersJson: '{}', createdAt: old },
      });
    await db.starsPayment.create({
      data: {
        ...scope,
        chargeId: 'receipt',
        orderId: 'order',
        currency: 'XTR',
        totalAmount: 5,
        state: 'review',
      },
    });
    expect(await privacy['collectSummary']('test', 42)).toContain('Form submissions');
    await db.supportTopic.create({ data: { ...scope, adminChatId: -12n, forumTopicId: 3 } });
    await db.botSetting.create({
      data: { botId: 'test', key: 'support_topic_user_3', value: '42' },
    });
    await privacy['deleteUserData']('test', 42);
    expect(await db.supportTopic.count({ where: scope })).toBe(0);
    expect(await db.botSetting.count({ where: { key: 'support_topic_user_3' } })).toBe(0);
    expect(await privacy['collectSummary']('test', 42)).toContain('retained for reconciliation');
    expect(await db.quizAnswer.count({ where: scope })).toBe(0);
    expect(await db.reactionCredit.count({ where: scope })).toBe(0);
    expect(await db.rewardClaim.count({ where: scope })).toBe(0);
    expect(await db.webhookDelivery.count({ where: { botId: 'test' } })).toBe(0);
    expect(await db.webhookDelivery.count({ where: { botId: 'other' } })).toBe(1);
    expect((await db.formSubmission.findFirstOrThrow()).telegramId).toBe(43n);
    expect(await db.quizAnswer.count()).toBe(1);
    expect(await db.starsPayment.count()).toBe(1);
  });

  it('previews unsigned and short keys by id without disclosing their values or URLs', async () => {
    const { db } = source;
    const hooks = [
      { id: 'one', secret: 'fixture-only', url: 'https://example.org/hidden' },
      { id: 'two' },
      { id: 'three', secret: 'x'.repeat(32) },
    ];
    await db.botSetting.create({
      data: { botId: 'test', key: 'webhook_endpoints', value: JSON.stringify(hooks) },
    });
    const report = await preflight(db);
    expect(report.checked).toBe(3);
    expect(report.affected.map((item) => [item.id, item.reason])).toEqual([
      ['one', 'rotate'],
      ['two', 'missing'],
    ]);
    expect(JSON.stringify(report)).not.toContain('fixture-only');
    expect(JSON.stringify(report)).not.toContain('example.org');
  });
});
