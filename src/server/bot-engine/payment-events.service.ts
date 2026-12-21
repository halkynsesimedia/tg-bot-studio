import type { Prisma } from '@prisma/client';
import type { PrismaService } from '../database/prisma.service';
import { Injectable } from '@nestjs/common';

/** Payload emitted for every successful Telegram Stars payment. */
export interface StarsPaymentEvent {
  botId: string;
  telegramId: number;
  /** Invoice payload string (`order:<id>` or `vip:<...>`). */
  invoicePayload: string;
  telegramPaymentChargeId: string;
  totalAmount: number;
  currency: string;
}

export async function approveCheckout(
  db: PrismaService,
  botId: string,
  query: { invoice_payload: string; currency: string; total_amount: number; from: { id: number } },
) {
  const orderId = query.invoice_payload.startsWith('order:') ? query.invoice_payload.slice(6) : '';
  if (!orderId || query.currency !== 'XTR' || query.total_amount <= 0) return false;
  return !!(await db.miniAppOrder.findFirst({
    where: {
      id: orderId,
      botId,
      status: 'pending_payment',
      telegramId: BigInt(query.from.id),
      currency: 'XTR',
      totalAmount: query.total_amount,
      app: { isActive: 1, botId, templateType: 'ecommerce' },
    },
    select: { id: true },
  }));
}

/** A refund blocks unresolved receipts only. Never undo an external delivery automatically. */
export async function observeStarsRefunds(
  tx: Prisma.TransactionClient,
  botId: string,
  chargeIds: string[],
) {
  if (!chargeIds.length) return;
  await tx.$executeRaw`INSERT OR IGNORE INTO stars_refunds (bot_id, charge_id)
    SELECT ${botId}, value FROM json_each(${JSON.stringify(chargeIds)})`;
  await tx.starsPayment.updateMany({
    where: { botId, chargeId: { in: chargeIds }, state: { in: ['review', 'pending'] } },
    data: { state: 'review', reason: 'REFUND_SEEN' },
  });
}

type Listener = (event: StarsPaymentEvent) => Promise<void>;

/** Await durable receipt before grammY advances to the next update. */
@Injectable()
export class PaymentEventsService {
  private listener?: Listener;
  async emitPayment(event: StarsPaymentEvent): Promise<void> {
    if (!this.listener) throw new Error('Stars fulfilment unavailable');
    await this.listener(event);
  }
  onPayment(handler: Listener) {
    this.listener = handler;
    return () => {
      if (this.listener === handler) this.listener = undefined;
    };
  }
}
