import { beforeAll, afterAll, describe, expect, it } from 'bun:test';
import { BotPoolService } from '../bot-engine/bot-pool.service';
import { createFakeBot } from './helpers/fake-bot';
import { studioDb } from './helpers/studio-db';
import { PaymentEventsService } from '../bot-engine/payment-events.service';
import { StarsReviewService } from '../modules/mini-apps/stars-review.service';
import { StarsFulfilmentService } from '../modules/mini-apps/stars-fulfilment.service';
import { WebhookOutboxService } from '../modules/webhooks/webhook-outbox.service';

describe('manual Stars reconciliation against provider history', () => {
  let state: Awaited<ReturnType<typeof studioDb>>,
    stars: StarsFulfilmentService,
    review: StarsReviewService;
  const user = { id: 71, first_name: 'Visitor', is_bot: false };
  function invoice(id: string, amount = 12) {
    return {
      id,
      date: 1738600000,
      amount,
      source: {
        type: 'user',
        transaction_type: 'invoice_payment',
        user,
        invoice_payload: 'order:' + id,
      },
    };
  }
  const pool = {
    getBot: (id: string) =>
      id === 'offline'
        ? null
        : {
            api: {
              getStarTransactions: async ({ offset, limit }: { offset: number; limit: number }) => {
                expect(limit).toBe(100);
                if (offset === 0)
                  return {
                    transactions: [
                      invoice('missed'),
                      invoice('returned'),
                      invoice('amount', 13),
                      invoice('not-local'),
                      invoice('other-bot'),
                      { ...invoice('partial'), nanostar_amount: 42 },
                      {
                        ...invoice('media'),
                        source: {
                          ...invoice('media').source,
                          transaction_type: 'paid_media_payment',
                        },
                      },
                      ...Array.from({ length: 93 }, (_, i) => ({
                        id: 'unrelated' + i,
                        source: { type: 'other' },
                      })),
                    ],
                  };
                if (offset === 100)
                  return {
                    transactions: [
                      {
                        id: 'returned',
                        date: 1738610000,
                        amount: 12,
                        receiver: { type: 'user', user, transaction_type: 'invoice_payment' },
                      },
                      ...['paid_media_payment', 'gift_purchase'].map((kind) => ({
                        id: kind,
                        date: 1738610000,
                        amount: 12,
                        receiver: { type: 'user', user, transaction_type: kind },
                      })),
                    ],
                  };
                throw new Error('unavailable');
              },
            },
          },
  };
  beforeAll(async () => {
    state = await studioDb();
    const { db } = state;
    for (const botId of ['test', 'other']) {
      await state.bot(botId);
      await db.miniApp.create({
        data: {
          id: botId,
          botId,
          slug: botId,
          name: 'Shop',
          title: 'Shop',
          templateType: 'ecommerce',
        },
      });
    }
    for (const id of ['missed', 'returned', 'amount', 'other-bot', 'partial', 'media']) {
      const botId = id === 'other-bot' ? 'other' : 'test';
      await db.miniAppOrder.create({
        data: {
          id,
          botId,
          appId: botId,
          telegramId: 71n,
          status: 'pending_payment',
          totalAmount: 12,
          currency: 'XTR',
          itemsJson: '[]',
        },
      });
    }
    await db.botSetting.create({
      data: {
        botId: 'test',
        key: 'webhook_endpoints',
        value: JSON.stringify([{ id: 'hook', events: ['order_paid'] }]),
      },
    });
    stars = new StarsFulfilmentService(
      new PaymentEventsService(),
      db,
      new WebhookOutboxService(db),
    );
    review = new StarsReviewService(pool as never, db);
  });
  afterAll(async () => {
    await state?.close();
  });

  it('catches an initial storage outage without granting access on scan or restart', async () => {
    const { db } = state;
    await db.$executeRawUnsafe(
      "CREATE TRIGGER deny_receipt BEFORE INSERT ON stars_payments BEGIN SELECT RAISE(ABORT,'storage unavailable'); END",
    );
    await expect(
      stars.record({
        botId: 'test',
        invoicePayload: 'order:missed',
        totalAmount: 12,
        currency: 'XTR',
        telegramPaymentChargeId: 'missed',
        telegramId: 71,
      }),
    ).rejects.toThrow();
    expect(await db.starsPayment.count()).toBe(0);
    expect(await db.webhookDelivery.count()).toBe(0);
    await db.$executeRawUnsafe('DROP TRIGGER deny_receipt');
    const first = await review.review('test', 0);
    expect(first).toEqual({ offset: 0, checked: 100, imported: 3, nextOffset: 100 });
    expect((await review.review('test', 0)).imported).toBe(0);
    await stars.recover();
    expect(
      await db.starsPayment.count({ where: { reason: 'HISTORY_REVIEW', state: 'review' } }),
    ).toBe(3);
    expect(await db.webhookDelivery.count()).toBe(0);
    expect(await db.miniAppOrder.count({ where: { status: 'paid' } })).toBe(0);
    await expect(stars.settle('test', 'missed', true)).rejects.toThrow();
    expect((await stars.settle('test', 'amount', true, true)).state).toBe('review');
    const next = await review.review('test', first.nextOffset);
    expect(next).toMatchObject({ checked: 3, imported: 0, nextOffset: null });
    await expect(stars.settle('test', 'returned', true, true)).rejects.toThrow();
    expect((await stars.settle('test', 'missed', true, true)).state).toBe('paid');
    await stars.settle('test', 'missed', true, true);
    expect(await db.webhookDelivery.count()).toBe(1);
    expect(await db.miniAppOrder.count({ where: { status: 'paid' } })).toBe(1);
    expect(await db.starsPayment.count()).toBe(3);
  });

  async function pendingOrder(
    local: Awaited<ReturnType<typeof studioDb>>,
    botId: string,
    id: string,
  ) {
    await local.bot(botId);
    await local.db.miniApp.create({
      data: {
        id: botId,
        botId,
        slug: botId,
        name: 'Shop',
        title: 'Shop',
        templateType: 'ecommerce',
      },
    });
    await local.db.miniAppOrder.create({
      data: {
        id,
        botId,
        appId: botId,
        telegramId: 71n,
        status: 'pending_payment',
        totalAmount: 12,
        currency: 'XTR',
        itemsJson: '[]',
      },
    });
  }

  it('remembers an earlier refund page before importing an invoice on another connection', async () => {
    const local = await studioDb();
    const restarted = local.connect();
    try {
      await pendingOrder(local, 'test', 'returned');
      const original = new StarsReviewService(pool as never, local.db);
      await original.review('test', 100);
      await original.review('test', 100);
      expect(await local.db.starsRefund.count()).toBe(1);
      expect(await local.db.starsPayment.count()).toBe(0);
      await local.db.$disconnect();
      const scanner = new StarsReviewService(pool as never, restarted);
      expect((await scanner.review('test', 0)).imported).toBe(1);
      const service = new StarsFulfilmentService(
        new PaymentEventsService(),
        restarted,
        new WebhookOutboxService(restarted),
      );
      expect(await service.list('test', true)).toMatchObject([
        { reason: 'REFUND_SEEN', state: 'review' },
      ]);
      await expect(service.settle('test', 'returned', true, true)).rejects.toThrow('refund');
      expect(await restarted.miniAppOrder.count({ where: { status: 'paid' } })).toBe(0);
      expect(await restarted.webhookDelivery.count()).toBe(0);
    } finally {
      await restarted.$disconnect();
      await local.close();
    }
  });

  it('blocks a late payment after a refund update without affecting another bot', async () => {
    const local = await studioDb();
    const { db } = local;
    const bus = new PaymentEventsService();
    const service = new StarsFulfilmentService(bus, db, new WebhookOutboxService(db));
    const off = bus.onPayment((event) => service.record(event));
    try {
      await pendingOrder(local, 'test', 'abc');
      await pendingOrder(local, 'other', 'xyz');
      const { bot, calls } = createFakeBot();
      BotPoolService.prototype['attachStarsPaymentHandlers'].call(
        { prisma: db, paymentEvents: bus } as never,
        bot,
        'test',
      );
      const payment = {
        currency: 'XTR',
        total_amount: 12,
        invoice_payload: 'order:abc',
        telegram_payment_charge_id: 'same',
        provider_payment_charge_id: '',
      };
      const message = {
        message_id: 101,
        date: 1738610000,
        from: user,
        chat: { id: user.id, type: 'private' as const, first_name: user.first_name },
      };
      for (const update_id of [1, 2]) {
        await bot.handleUpdate({ update_id, message: { ...message, refunded_payment: payment } });
      }
      await bot.handleUpdate({
        update_id: 3,
        message: { ...message, successful_payment: payment },
      });
      await service.recover();
      expect(await db.starsRefund.count()).toBe(1);
      expect(await service.list('test', true)).toMatchObject([
        { state: 'review', reason: 'REFUND_SEEN' },
      ]);
      await expect(service.settle('test', 'same', true, true)).rejects.toThrow('refund');
      await service.record({
        botId: 'other',
        telegramId: 71,
        invoicePayload: 'order:xyz',
        telegramPaymentChargeId: 'same',
        totalAmount: 12,
        currency: 'XTR',
      });
      expect((await db.miniAppOrder.findUniqueOrThrow({ where: { id: 'xyz' } })).status).toBe(
        'paid',
      );
      expect((await db.miniAppOrder.findUniqueOrThrow({ where: { id: 'abc' } })).status).toBe(
        'pending_payment',
      );
      expect(calls).toHaveLength(0);
    } finally {
      off();
      await local.close();
    }
  });

  it('refuses bad cursors and offline or failed transaction requests', async () => {
    await expect(review.review('test', -1)).rejects.toThrow();
    await expect(review.review('test', '0')).rejects.toThrow();
    await expect(review.review('test', 0.5)).rejects.toThrow();
    await expect(review.review('offline', 0)).rejects.toThrow();
    await expect(review.review('test', 200)).rejects.toThrow();
  });
});
