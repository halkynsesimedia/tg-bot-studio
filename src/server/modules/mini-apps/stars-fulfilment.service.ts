import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import {
  PaymentEventsService,
  type StarsPaymentEvent,
} from '../../bot-engine/payment-events.service';
import { PrismaService } from '../../database/prisma.service';
import { withDbRetry } from '../../database/db-retry';
import { WebhookOutboxService } from '../webhooks/webhook-outbox.service';

@Injectable()
export class StarsFulfilmentService implements OnModuleInit, OnModuleDestroy {
  private unsubscribe?: () => void;
  private readonly logger = new Logger(StarsFulfilmentService.name);
  private timer?: ReturnType<typeof setInterval>;
  private running = false;
  constructor(
    private readonly events: PaymentEventsService,
    private readonly prisma: PrismaService,
    private readonly outbox: WebhookOutboxService,
  ) {}
  onModuleInit() {
    this.unsubscribe = this.events.onPayment((event) => this.record(event));
    this.timer = setInterval(
      () => void this.recover().catch(() => this.logger.error('Payment recovery failed')),
      15000,
    );
  }
  onModuleDestroy() {
    this.unsubscribe?.();
    clearInterval(this.timer);
  }

  async record(event: StarsPaymentEvent) {
    if (!event.invoicePayload.startsWith('order:')) return;
    const { botId, telegramId, totalAmount, currency, telegramPaymentChargeId: chargeId } = event;
    const orderId = event.invoicePayload.slice(6);
    // Keep a pending receipt even if the *following* order transaction fails.
    await withDbRetry(
      () => this.prisma.$executeRaw`
      INSERT INTO stars_payments(bot_id,charge_id,order_id,telegram_id,total_amount,currency,created_at)
      VALUES(${botId},${chargeId},${orderId},${BigInt(telegramId)},${totalAmount},${currency},${new Date().toISOString()})
      ON CONFLICT(bot_id,charge_id) DO NOTHING`,
      'Stars receipt',
    );
    await this.settle(botId, chargeId);
  }

  async settle(botId: string, chargeId: string, manual = false, checkedHistory = false) {
    return withDbRetry(
      () =>
        this.prisma.$transaction(async (tx) => {
          const where = { botId_chargeId: { botId, chargeId } };
          const receipt = await tx.starsPayment.findUnique({ where });
          if (!receipt) throw new NotFoundException('Unknown charge');
          if (receipt.state === 'paid' || (!manual && receipt.state !== 'pending'))
            return { state: receipt.state };
          if (receipt.reason === 'REFUND_SEEN')
            throw new BadRequestException('A refund was recorded for this transaction');
          if (await tx.starsRefund.findUnique({ where })) {
            await tx.starsPayment.update({
              where,
              data: { state: 'review', reason: 'REFUND_SEEN' },
            });
            return { state: 'review' };
          }
          if (receipt.reason === 'HISTORY_REVIEW' && !checkedHistory)
            throw new BadRequestException('Check for refunds and previous delivery first');
          const { orderId, telegramId, currency, totalAmount } = receipt;
          const match =
            currency === 'XTR' &&
            totalAmount > 0 &&
            (await tx.miniAppOrder.updateMany({
              where: {
                botId,
                id: orderId,
                telegramId,
                currency,
                totalAmount,
                status: 'pending_payment',
              },
              data: { status: 'paid' },
            }));
          if (!match || match.count !== 1) {
            await tx.starsPayment.update({
              where,
              data: {
                state: 'review',
                reason: receipt.reason === 'HISTORY_REVIEW' ? 'HISTORY_REVIEW' : 'ORDER_MISMATCH',
              },
            });
            return { state: 'review' };
          }
          await tx.starsPayment.update({
            where,
            data: { state: 'paid', settledAt: new Date(), reason: null },
          });
          await this.outbox.enqueue(tx, botId, 'order_paid', {
            orderId,
            telegramId: Number(telegramId),
            chargeId,
            total: totalAmount,
            currency,
          });
          return { state: 'paid' };
        }),
      'Stars fulfilment',
    );
  }

  async recover() {
    if (this.running) return;
    this.running = true;
    try {
      const pending = await this.prisma.starsPayment.findMany({
        where: { state: 'pending' },
        orderBy: { createdAt: 'asc' },
        take: 25,
      });
      for (const row of pending) {
        try {
          await this.settle(row.botId, row.chargeId);
        } catch {
          this.logger.warn(`Payment still pending for order ${row.orderId}`);
        }
      }
    } finally {
      this.running = false;
    }
  }
  async page(botId: string, unresolved: boolean, page: number) {
    const where = { botId, ...(unresolved ? { state: { not: 'paid' } } : {}) };
    const rows = await this.prisma.starsPayment.findMany({
      where,
      orderBy: [{ createdAt: 'desc' }, { chargeId: 'desc' }],
      take: 25,
      skip: page * 25,
    });
    const total = await this.prisma.starsPayment.count({ where });
    return { rows, total };
  }
  list(botId: string, unresolved: boolean) {
    return this.prisma.starsPayment.findMany({
      where: { botId, ...(unresolved ? { state: { not: 'paid' } } : {}) },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
  }
}
