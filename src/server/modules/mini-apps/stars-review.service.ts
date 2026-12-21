import { BadRequestException, Injectable, ServiceUnavailableException } from '@nestjs/common';
import { observeStarsRefunds } from '../../bot-engine/payment-events.service';
import { BotPoolService } from '../../bot-engine/bot-pool.service';
import { PrismaService } from '../../database/prisma.service';
import { withDbRetry } from '../../database/db-retry';

/**
 * An operator can compare one Telegram ledger page after an outage before the first
 * receipt write. This only queues human review of outstanding, bot-owned invoices.
 * It never changes an order, emits a paid event or makes a refund.
 */
@Injectable()
export class StarsReviewService {
  constructor(
    private readonly pool: BotPoolService,
    private readonly prisma: PrismaService,
  ) {}

  async review(botId: string, offset: unknown) {
    if (
      typeof offset !== 'number' ||
      !Number.isSafeInteger(offset) ||
      offset < 0 ||
      offset > 2147483547
    )
      throw new BadRequestException('Invalid transaction offset');
    const bot = this.pool.getBot(botId);
    if (!bot) throw new BadRequestException('Start the bot to compare Stars transactions');
    const limit = 100;
    const { transactions } = await bot.api.getStarTransactions({ offset, limit }).catch(() => {
      throw new ServiceUnavailableException('Could not read Stars transactions. Retry later.');
    });
    const outgoing = new Set(
      transactions
        .filter(
          (row) =>
            row.id &&
            row.receiver?.type === 'user' &&
            row.receiver.transaction_type === 'invoice_payment',
        )
        .map((row) => row.id),
    );
    const candidates = transactions.flatMap(({ source, id, amount, nanostar_amount, date }) => {
      if (
        source?.type !== 'user' ||
        source.transaction_type !== 'invoice_payment' ||
        !source.invoice_payload?.startsWith('order:') ||
        !id ||
        !Number.isSafeInteger(amount) ||
        amount <= 0 ||
        amount > 2147483647 ||
        nanostar_amount
      )
        return [];
      return [
        {
          chargeId: id,
          orderId: source.invoice_payload.slice(6),
          telegramId: BigInt(source.user.id),
          totalAmount: amount,
          date,
        },
      ];
    });
    const imported = await withDbRetry(
      () =>
        this.prisma.$transaction(async (tx) => {
          // Ledger pages can be scanned twice or out of order. Keep the refund
          // separately so an earlier page also blocks a future receipt after restart.
          await observeStarsRefunds(tx, botId, [...outgoing]);
          if (!candidates.length) return 0;
          const refunded = new Set(
            (
              await tx.starsRefund.findMany({
                where: { botId, chargeId: { in: candidates.map((row) => row.chargeId) } },
                select: { chargeId: true },
              })
            ).map((row) => row.chargeId),
          );
          const orders = await tx.miniAppOrder.findMany({
            where: {
              botId,
              id: { in: candidates.map((row) => row.orderId) },
              currency: 'XTR',
              status: 'pending_payment',
            },
            select: { id: true },
          });
          const ids = new Set(orders.map((row) => row.id));
          let inserted = 0;
          for (const row of candidates) {
            if (!ids.has(row.orderId)) continue;
            inserted +=
              await tx.$executeRaw`INSERT INTO stars_payments(bot_id,charge_id,order_id,telegram_id,total_amount,currency,state,reason,created_at)
        VALUES(${botId},${row.chargeId},${row.orderId},${row.telegramId},${row.totalAmount},'XTR','review',${refunded.has(row.chargeId) ? 'REFUND_SEEN' : 'HISTORY_REVIEW'},${new Date(row.date * 1000).toISOString()})
        ON CONFLICT(bot_id,charge_id) DO NOTHING`;
          }
          return inserted;
        }),
      'Review Stars history',
    );
    return {
      offset,
      checked: transactions.length,
      imported,
      nextOffset: transactions.length === limit ? offset + limit : null,
    };
  }
}
