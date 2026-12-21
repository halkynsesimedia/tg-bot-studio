import {
  BadRequestException,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { createHmac, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { PrismaService } from '../../database/prisma.service';
import { withDbRetry } from '../../database/db-retry';
import { readHooks } from './webhook-outbox.service';
import { BotPoolService } from '../../bot-engine/bot-pool.service';
import { renderTemplate } from '../../common/utils/template.util';
import { assertPublicHttpUrl } from '../../common/utils/url.util';

/**
 * Outgoing webhook endpoint definition.
 * @interface WebhookEndpoint
 * @property {string} id - Unique endpoint identifier.
 * @property {string} url - Target URL receiving signed POST payloads.
 * @property {string} secret - HMAC-SHA256 signing secret.
 * @property {string[]} events - Subscribed event names (empty = all).
 */
export interface WebhookEndpoint {
  id: string;
  url: string;
  secret: string;
  events: string[];
}

/**
 * Inbound webhook action configuration.
 * @interface InboundAction
 * @property {string} hookId - High-entropy path segment of the inbound hook.
 * @property {string} secret - HMAC-SHA256 secret callers must sign payloads with.
 * @property {number | string} targetChatId - Numeric chat id or `@username` receiving rendered messages.
 * @property {string} template - Message template using `{payload.<key>}` placeholders.
 */
export interface InboundAction {
  hookId: string;
  secret: string;
  targetChatId: number | string;
  template: string;
}

/** Inbound rate limit: 30 requests per hook per rolling minute. */
const INBOUND_RATE_LIMIT = 30;
const INBOUND_RATE_WINDOW_MS = 60_000;

type Hook = WebhookEndpoint | InboundAction;
function signingKey(value?: unknown) {
  if (value === undefined || value === null || value === '')
    return randomBytes(32).toString('base64url');
  if (typeof value !== 'string' || value.trim().length < 32 || value.length > 200)
    throw new BadRequestException(
      'Use a signing key of 32–200 characters or let Studio generate one',
    );
  return value;
}
function publicUrl(value: string) {
  try {
    return new URL(value).origin;
  } catch {
    return '—';
  }
}

@Injectable()
export class WebhooksService {
  private readonly inboundHits = new Map<string, number[]>();
  constructor(
    private readonly prisma: PrismaService,
    private readonly pool: BotPoolService,
  ) {}

  private mutate<T extends Hook, R>(
    botId: string,
    key: 'webhook_endpoints' | 'webhook_inbound',
    edit: (list: T[]) => R,
  ) {
    return withDbRetry(
      () =>
        this.prisma.$transaction(async (tx) => {
          const list = await readHooks<T>(tx, botId, key);
          const result = edit(list);
          const value = JSON.stringify(list);
          await tx.botSetting.upsert({
            where: { botId_key: { botId, key } },
            create: { botId, key, value },
            update: { value },
          });
          return result;
        }),
      'webhook config',
    );
  }

  async list(botId: string) {
    const endpoints = await readHooks<WebhookEndpoint>(this.prisma, botId, 'webhook_endpoints');
    return endpoints.map(({ id, url, events, secret }) => ({
      id,
      url: publicUrl(url),
      events,
      hasSecret: !!secret,
      needsRotation: !secret || secret.trim().length < 32,
    }));
  }
  async listInbound(botId: string) {
    const actions = await readHooks<InboundAction>(this.prisma, botId, 'webhook_inbound');
    return actions.map(({ hookId, targetChatId, template, secret }) => ({
      hookId,
      targetChatId,
      template,
      hasSecret: !!secret,
      needsRotation: !secret || secret.trim().length < 32,
    }));
  }

  create(botId: string, data: Record<string, unknown>) {
    const url = String(data.url ?? '').trim();
    const violation = assertPublicHttpUrl(url);
    if (violation) throw new BadRequestException(violation);
    const parsed = new URL(url);
    if (parsed.username || parsed.password)
      throw new BadRequestException('Use a URL without credentials');
    const endpoint: WebhookEndpoint = {
      id: 'hook_' + randomUUID(),
      url,
      secret: signingKey(data.secret),
      events: [...new Set(((data.events as string[]) ?? []).map((e) => e.trim()).filter(Boolean))],
    };
    return this.mutate(botId, 'webhook_endpoints', (list: WebhookEndpoint[]) => {
      list.push(endpoint);
      return { ...endpoint, url: publicUrl(url) };
    });
  }

  createInbound(botId: string, data: Record<string, unknown>) {
    const raw = String(data.targetChatId ?? '').trim();
    const targetChatId = raw.startsWith('@') ? raw : Number(raw);
    if (
      typeof targetChatId === 'number'
        ? !Number.isSafeInteger(targetChatId) || targetChatId === 0
        : !/^@[a-z0-9_]+$/i.test(raw)
    )
      throw new BadRequestException('Invalid target chat');
    const action: InboundAction = {
      hookId: 'in_' + randomUUID().replaceAll('-', ''),
      secret: signingKey(),
      targetChatId,
      template: String(data.template ?? 'Event received: {payload.event}'),
    };
    return this.mutate(botId, 'webhook_inbound', (list: InboundAction[]) => {
      list.push(action);
      return { ...action, url: `/api/hooks/${botId}/${action.hookId}` };
    });
  }

  change(botId: string, kind: string, id: string, rotate = false) {
    if (kind !== 'inbound' && kind !== 'endpoints') throw new NotFoundException();
    return this.mutate(
      botId,
      kind === 'inbound' ? 'webhook_inbound' : 'webhook_endpoints',
      (list: Hook[]) => {
        const index = list.findIndex((h) => ('hookId' in h ? h.hookId : h.id) === id);
        if (index < 0) throw new NotFoundException('Unknown hook');
        if (rotate) {
          const secret = signingKey();
          list[index].secret = secret;
          return { secret };
        }
        list.splice(index, 1);
        return { success: true };
      },
    );
  }

  /**
   * Rolling-minute rate limiter for public inbound hooks (30 req/min per hook).
   * @param {string} hookId - Inbound hook identifier.
   * @returns {boolean} True while the hook is under its rate limit.
   */
  inboundRateAllowed(hookId: string): boolean {
    const now = Date.now();
    const hits = (this.inboundHits.get(hookId) ?? []).filter(
      (ts) => now - ts < INBOUND_RATE_WINDOW_MS,
    );
    if (hits.length >= INBOUND_RATE_LIMIT) {
      this.inboundHits.set(hookId, hits);
      return false;
    }
    hits.push(now);
    this.inboundHits.set(hookId, hits);
    if (this.inboundHits.size > 1000) {
      for (const [key, timestamps] of this.inboundHits) {
        if (timestamps.every((ts) => now - ts >= INBOUND_RATE_WINDOW_MS)) {
          this.inboundHits.delete(key);
        }
      }
    }
    return true;
  }

  /**
   * Verifies the `X-Webhook-Signature` header against the action's secret,
   * computed over the exact raw request bytes.
   * @param {InboundAction} action - Matching inbound action.
   * @param {Buffer | string} rawBody - Raw request body bytes.
   * @param {string | undefined} provided - Signature header value.
   * @returns {boolean} True when the signature matches (constant-time).
   */
  verifyInboundSignature(
    action: InboundAction,
    rawBody: Buffer | string,
    provided: string | undefined,
  ): boolean {
    if (
      !action.secret ||
      typeof provided !== 'string' ||
      !/^(?:sha256=)?[a-f0-9]{64}$/i.test(provided.trim())
    )
      return false;
    const expected = createHmac('sha256', action.secret).update(rawBody).digest('hex');
    const providedBuffer = Buffer.from(provided.trim().replace(/^sha256=/i, ''), 'hex');
    if (providedBuffer.length !== expected.length / 2) return false;
    return timingSafeEqual(providedBuffer, Buffer.from(expected, 'hex'));
  }

  async receive(
    botId: string,
    hookId: string,
    rawBody: Buffer | undefined,
    signature: string | undefined,
    payload: Record<string, unknown>,
  ) {
    const actions = await readHooks<InboundAction>(this.prisma, botId, 'webhook_inbound');
    const action = actions.find((h) => h.hookId === hookId);
    if (!action) return 'unknown';
    if (!rawBody || !this.verifyInboundSignature(action, rawBody, signature)) return 'invalid';
    const bot = this.pool.getBot(botId);
    if (!bot) throw new ServiceUnavailableException('Bot is offline');
    const flattened: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(payload)) flattened[`payload.${key}`] = String(value);
    try {
      await bot.api.sendMessage(action.targetChatId, renderTemplate(action.template, flattened));
    } catch {
      throw new ServiceUnavailableException('Bot could not deliver message');
    }
    return 'ok';
  }
}
