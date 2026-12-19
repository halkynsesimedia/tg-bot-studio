import {
  BadRequestException,
  Injectable,
  Logger,
  OnApplicationShutdown,
  OnModuleInit,
} from '@nestjs/common';
import { createHmac, randomUUID } from 'node:crypto';
import type { Prisma, WebhookDelivery } from '@prisma/client';
import { PrismaService } from '../../database/prisma.service';
import { assertPublicHttpUrl } from '../../common/utils/url.util';
import type { WebhookEndpoint } from './webhooks.service';

export async function readHooks<T>(
  db: Prisma.TransactionClient,
  botId: string,
  key: 'webhook_endpoints' | 'webhook_inbound',
): Promise<T[]> {
  const row = await db.botSetting.findUnique({ where: { botId_key: { botId, key } } });
  if (!row) return [];
  const list: unknown = JSON.parse(row.value);
  if (!Array.isArray(list)) throw new Error('Invalid webhook configuration');
  return list as T[];
}

const MAX_TRIES = 8;
const BATCH_SIZE = 4;
function retryDelay(attempt: number, header: string | null) {
  const backoff = Math.min(3600, 5 * 2 ** (attempt - 1)) * 1000;
  const after =
    header && /^\d+$/.test(header) ? Number(header) * 1000 : Date.parse(header ?? '') - Date.now();
  return Math.max(backoff, Math.min(86_400_000, after || 0));
}

/** One worker per Studio, at-least-once delivery. Consumers deduplicate by eventId. */
@Injectable()
export class WebhookOutboxService implements OnModuleInit, OnApplicationShutdown {
  private readonly logger = new Logger(WebhookOutboxService.name);
  private timer?: ReturnType<typeof setInterval>;
  private active?: Promise<void>;
  constructor(private readonly prisma: PrismaService) {}
  onModuleInit() {
    this.timer = setInterval(
      () =>
        void this.drain().catch(() =>
          this.logger.error('Webhook outbox unavailable. Retrying on next tick.'),
        ),
      1000,
    );
  }
  async onApplicationShutdown() {
    clearInterval(this.timer);
    await this.active;
  }

  async enqueue(
    tx: Prisma.TransactionClient,
    botId: string,
    event: string,
    payload: Record<string, unknown>,
  ) {
    const endpoints = (await readHooks<WebhookEndpoint>(tx, botId, 'webhook_endpoints')).filter(
      (e) => !e.events?.length || e.events.includes(event),
    );
    if (!endpoints.length) return;
    const eventId = randomUUID();
    const now = new Date();
    const subjectId =
      typeof payload.telegramId === 'number' && Number.isSafeInteger(payload.telegramId)
        ? BigInt(payload.telegramId)
        : null;
    const body = JSON.stringify({ eventId, event, botId, payload, at: now.toISOString() });
    await tx.webhookDelivery.createMany({
      data: endpoints.map((e) => ({
        botId,
        subjectId,
        eventId,
        event,
        endpointId: e.id,
        body,
        nextAttemptAt: now,
        createdAt: now,
      })),
    });
  }

  drain(): Promise<void> {
    this.active ??= this.processBatch().finally(() => {
      this.active = undefined;
    });
    return this.active;
  }
  private async processBatch() {
    const due = await this.prisma.webhookDelivery.findMany({
      where: { state: 'pending', nextAttemptAt: { lte: new Date() } },
      orderBy: [{ nextAttemptAt: 'asc' }, { id: 'asc' }],
      take: BATCH_SIZE,
    });
    const results = await Promise.allSettled(due.map((item) => this.deliver(item)));
    if (results.some((r) => r.status === 'rejected'))
      this.logger.warn(
        'Webhook persistence error. Unconfirmed deliveries will be retried with the same event id.',
      );
  }

  private async deliver(item: WebhookDelivery) {
    const { id, botId, endpointId, eventId, event, body } = item;
    const endpoint = (
      await readHooks<WebhookEndpoint>(this.prisma, botId, 'webhook_endpoints')
    ).find((e) => e.id === endpointId);
    let status: number | null = null;
    let retryable = false;
    let after: string | null = null;
    if (
      endpoint?.secret &&
      endpoint.secret.trim().length >= 32 &&
      !assertPublicHttpUrl(endpoint.url)
    ) {
      try {
        const response = await this.post(endpoint.url, body, {
          'Content-Type': 'application/json',
          'X-Studio-Event': event,
          'X-Studio-Event-Id': eventId,
          'X-Studio-Signature': createHmac('sha256', endpoint.secret).update(body).digest('hex'),
        });
        status = response.status;
        retryable = status === 429 || status === 408 || status >= 500;
        after = response.headers.get('retry-after');
        await response.body?.cancel().catch(() => undefined);
      } catch {
        retryable = true;
      }
    }
    const attempts = item.attempts + 1;
    const delivered = status !== null && status >= 200 && status < 300;
    const state = delivered
      ? 'delivered'
      : retryable && attempts < MAX_TRIES
        ? 'pending'
        : 'failed';
    // The body is only needed while awaiting confirmation or manual retry.
    await this.prisma.webhookDelivery.update({
      where: { id },
      data: {
        state,
        status,
        attempts,
        body: delivered ? '' : body,
        subjectId: delivered ? null : undefined,
        nextAttemptAt: new Date(Date.now() + retryDelay(attempts, after)),
      },
    });
    if (!delivered)
      this.logger.warn(
        `Webhook ${endpointId} event ${eventId} attempt ${attempts} status ${status ?? 'unavailable'} (${state})`,
      );
  }

  protected post(url: string, body: string, headers: Record<string, string>) {
    return fetch(url, {
      method: 'POST',
      signal: AbortSignal.timeout(10_000),
      redirect: 'error',
      body,
      headers,
    });
  }

  async log(botId: string, failedOnly = false, page = 0) {
    const records = await this.prisma.webhookDelivery.findMany({
      where: { botId, ...(failedOnly ? { state: 'failed' } : {}) },
      orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }],
      skip: page * 100,
      take: 100,
      select: {
        id: true,
        endpointId: true,
        eventId: true,
        event: true,
        state: true,
        status: true,
        attempts: true,
        updatedAt: true,
        nextAttemptAt: true,
      },
    });
    return records.map(({ updatedAt, status, ...r }) => ({
      ...r,
      status: status ?? 'error',
      at: updatedAt.toISOString(),
    }));
  }

  async retry(botId: string, id: string) {
    const changed = await this.prisma.webhookDelivery.updateMany({
      where: { botId, id, state: 'failed' },
      data: { state: 'pending', attempts: 0, nextAttemptAt: new Date() },
    });
    if (!changed.count) throw new BadRequestException('Only failed deliveries can be retried');
    return { queued: true };
  }
}
