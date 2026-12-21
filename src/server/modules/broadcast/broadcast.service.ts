import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
  OnModuleInit,
  OnApplicationShutdown,
  Optional,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { InlineKeyboard, GrammyError } from 'grammy';
import { BotPoolService } from '../../bot-engine/bot-pool.service';
import { BroadcastModel, type AudienceFilter } from './broadcast.model';
import { MediaAssetModel } from '../media-library/media-asset.model';
import {
  sendTelegramMediaByKind,
  sendTelegramTextOrRich,
} from '../../common/utils/send-media.util';
import type { AudienceUser } from './broadcast.model';
import { toBroadcastRow } from './broadcast.mapper';
import { type BroadcastRow } from './broadcast.entity';
import { audienceSelector } from './broadcast-ab.util';
import { escapeHtml } from '../../common/utils/telegram-text.util';
import { BotModel } from '../../bots/bot.model';

import { safeJsonObjectParse } from '../../common/utils/json.util';

export { BroadcastRow };

/**
 * Inbound broadcast button descriptor.
 * @interface BroadcastButton
 * @property {string} text - Inline button label.
 * @property {string} url - Inline button target URL.
 */
interface BroadcastButton {
  text: string;
  url: string;
}

/**
 * One A/B variant payload.
 * @interface BroadcastVariant
 * @property {string} [label] - Variant label ("A", "B", ...).
 * @property {string} messageText - Variant message text.
 * @property {string} [mediaUrl] - Optional variant media.
 * @property {BroadcastButton[]} [buttons] - Optional variant buttons.
 */
export interface BroadcastVariant {
  label?: string;
  messageText: string;
  mediaUrl?: string;
  buttons?: BroadcastButton[];
}

/** Optional audience parameters, persisted alongside the review id. */
interface TargetFilter {
  language?: string;
  recentDays?: number;
}

@Injectable()
export class BroadcastService implements OnModuleInit, OnApplicationShutdown {
  private readonly logger = new Logger(BroadcastService.name);
  private readonly queues = new Map<string, Promise<void>>();
  private closing = false;
  constructor(
    private readonly broadcastModel: BroadcastModel,
    private readonly botModel: BotModel,
    private readonly pool: BotPoolService,
    @Optional() private readonly mediaModel?: MediaAssetModel,
  ) {}

  async onModuleInit() {
    const swept = await this.broadcastModel.sweepInterrupted();
    if (swept) this.logger.warn(`${swept} broadcast(s) interrupted. Operator review required.`);
  }

  async onApplicationShutdown() {
    this.closing = true;
    await Promise.allSettled([...this.queues.values()]);
  }

  async page(botId: string, before?: string) {
    const { items, nextCursor } = await this.broadcastModel.page(botId, before);
    return { items: items.map(toBroadcastRow), nextCursor };
  }

  async list(botId: string) {
    return (await this.page(botId)).items;
  }

  countAudience(botId: string, filters: AudienceFilter) {
    return this.broadcastModel.countAudience(botId, filters);
  }
  receipt(botId: string, id: string) {
    return this.broadcastModel.receipt(botId, id);
  }
  review(botId: string, filters: AudienceFilter) {
    return this.broadcastModel.review(botId, filters);
  }
  unconfirmed(botId: string, id: string, after = 0) {
    if (!Number.isSafeInteger(after) || after < 0)
      throw new BadRequestException('Invalid recipient cursor');
    return this.broadcastModel.unconfirmed(botId, id, after);
  }

  async create(
    botId: string,
    data: Record<string, unknown>,
  ): Promise<BroadcastRow | BroadcastRow[]> {
    const variants = this.parseVariants(data);
    const experiment = variants.length > 1;
    const split = Number(data.testSplitPercent ?? 20);
    if (experiment && (!Number.isInteger(split) || split < 5 || split > 50))
      throw new BadRequestException('Invalid split');
    const contents: BroadcastVariant[] = experiment
      ? variants
      : [
          {
            messageText: String(data.messageText ?? ''),
            mediaUrl: data.mediaUrl as string,
            buttons: data.buttons as BroadcastButton[],
          },
        ];
    if (contents.some((v) => !v.messageText.trim()))
      throw new BadRequestException('Message cannot be empty');
    const targetType = String(data.targetType ?? 'all');
    const filter = this.parseTargetFilter(data);
    // Even programmatic sends without a separate review get a frozen audience.
    const reviewId =
      typeof data.reviewId === 'string'
        ? data.reviewId
        : (await this.review(botId, { targetType, ...filter })).reviewId;
    const experimentId = experiment ? randomUUID() : null;
    const createdAt = new Date().toISOString();
    const rows = contents.map((v, i) => ({
      botId,
      targetType,
      reviewId,
      experimentId,
      createdAt,
      deliveryVersion: 2,
      variantLabel: experiment ? (v.label ?? String.fromCharCode(65 + i)) : null,
      variantIndex: experiment ? i : null,
      variantCount: experiment ? contents.length : null,
      splitPercent: experiment ? split : null,
      phase: experiment ? 'test' : null,
      messageText: v.messageText,
      mediaUrl: v.mediaUrl || null,
      buttonsJson: v.buttons ? JSON.stringify(v.buttons) : null,
      targetFilterJson: JSON.stringify({ ...filter, reviewId }),
      status: 'queued',
    }));
    const request = JSON.stringify([
      rows.map((r) => [r.messageText, r.mediaUrl, r.buttonsJson, r.variantLabel]),
      targetType,
      filter,
      split,
    ]);
    const { fresh, items } = await this.broadcastModel.enqueueReviewed(
      botId,
      reviewId,
      request,
      rows,
    );
    if (!items.length) throw new BadRequestException('Broadcast history has expired');
    if (fresh) for (const item of items) this.schedule(botId, item.id);
    return experiment ? items.map(toBroadcastRow) : toBroadcastRow(items[0]);
  }

  async chooseWinner(botId: string, experimentId: string, variantBroadcastId?: string) {
    const { winner, rollout } = await this.broadcastModel.concludeExperiment(
      botId,
      experimentId,
      variantBroadcastId,
    );
    this.schedule(botId, rollout.id);
    return { winner: toBroadcastRow(winner), rollout: toBroadcastRow(rollout) };
  }

  async findOne(botId: string, id: string) {
    const item = await this.broadcastModel.findById(botId, id);
    if (!item) throw new NotFoundException('Broadcast not found');
    return toBroadcastRow(item);
  }
  async cancel(botId: string, id: string) {
    await this.broadcastModel.changeStatus(
      botId,
      id,
      ['running', 'queued', 'interrupted'],
      'cancelled',
    );
    return this.findOne(botId, id);
  }
  async resume(botId: string, id: string) {
    const item = await this.broadcastModel.findById(botId, id);
    if (!item) throw new NotFoundException('Broadcast not found');
    await this.broadcastModel.ensurePlan(item);
    if (!this.pool.getBot(botId)) throw new BadRequestException('Start the bot before resuming');
    if (!(await this.broadcastModel.changeStatus(botId, id, ['interrupted'], 'queued')))
      throw new BadRequestException('Only interrupted broadcasts can be resumed');
    this.schedule(botId, id);
    return this.findOne(botId, id);
  }

  /** Serialize sends per bot so concurrent resumes cannot exceed the bot rate. */
  private schedule(botId: string, id: string) {
    this.broadcastModel.notify(botId, id);
    const previous = this.queues.get(botId) ?? Promise.resolve();
    const work = previous
      .then(() => this.runQueue(botId, id))
      .catch(async () => {
        this.logger.warn(`Broadcast ${id} interrupted`);
        try {
          await this.broadcastModel.sweepInterrupted(id);
          this.broadcastModel.notify(botId, id);
        } catch {
          this.logger.error(
            `Could not persist interruption for ${id}. Startup recovery will retry.`,
          );
        }
      })
      .finally(() => {
        if (this.queues.get(botId) === work) this.queues.delete(botId);
      });
    this.queues.set(botId, work);
  }

  private parseVariants(data: Record<string, unknown>): BroadcastVariant[] {
    if (!Array.isArray(data.variants)) return [];
    const parsed: Array<BroadcastVariant | null> = (data.variants as unknown[]).map(
      (entry): BroadcastVariant | null => {
        const item = entry as Record<string, unknown>;
        const messageText = String(item.messageText ?? '').trim();
        if (!messageText) return null;
        return {
          label: item.label ? String(item.label) : undefined,
          messageText,
          mediaUrl: item.mediaUrl ? String(item.mediaUrl) : undefined,
          buttons: Array.isArray(item.buttons) ? (item.buttons as BroadcastButton[]) : undefined,
        };
      },
    );
    return parsed.filter((v): v is BroadcastVariant => v !== null).slice(0, 3);
  }

  /**
   * Extracts persistable target filters (language/recent) from the payload.
   */
  private parseTargetFilter(data: Record<string, unknown>): TargetFilter {
    const filter: TargetFilter = {};
    if (typeof data.language === 'string' && data.language) filter.language = data.language;
    if (Number.isFinite(Number(data.recentDays)) && Number(data.recentDays) > 0) {
      filter.recentDays = Number(data.recentDays);
    }
    return filter;
  }

  private async runQueue(botId: string, id: string) {
    if (!(await this.broadcastModel.changeStatus(botId, id, ['queued'], 'running'))) return;
    const row = await this.broadcastModel.findById(botId, id);
    if (!row || row.status !== 'running') return;
    if (this.closing || !this.pool.getBot(botId)) throw new Error('Operator intervention required');
    await this.broadcastModel.ensurePlan(row);
    const include = audienceSelector(row);
    await this.broadcastModel.initializeTotal(row);
    const moduleRow = await this.botModel.getModule(botId, 'broadcast');
    const config = safeJsonObjectParse(moduleRow?.configJson, {}, 'broadcast:config');
    const perSecond = Math.max(1, Math.min(30, Number(config.rateLimitPerSecond ?? 20) || 20));
    const batchSize = Math.max(1, Number(config.batchSize ?? 30));
    const pause = Math.min(60000, Math.max(0, Number(config.pauseBetweenBatchesMs ?? 0)));
    const buttons: BroadcastButton[] = row.buttonsJson ? JSON.parse(row.buttonsJson) : [];
    const tracked = await this.wrapButtonsForTracking(botId, id, buttons, config);
    const keyboard = new InlineKeyboard();
    for (const b of tracked) keyboard.url(b.text, b.url).row();
    const options = {
      parse_mode: 'HTML' as const,
      reply_markup: tracked.length ? keyboard : undefined,
    };
    let attempted = 0;
    const recipients = this.broadcastModel.iterateAudience(
      botId,
      { reviewId: row.reviewId! },
      Number(row.sentCursor ?? 0),
    );
    for await (const user of recipients) {
      if (this.closing) throw new Error('Shutting down');
      const recipient = user.telegram_id;
      if (!include(recipient)) continue;
      const bot = this.pool.getBot(botId);
      if (!bot) throw new Error('Bot offline');
      const text = this.personalize(row.messageText, user);
      if (!(await this.broadcastModel.reserve(id, recipient))) return;
      let outcome: 'success' | 'failed' | 'uncertain' = 'success';
      try {
        if (row.mediaUrl) {
          const resolvedMediaKind = (await this.mediaModel?.findByValue(botId, row.mediaUrl))?.kind;
          await sendTelegramMediaByKind(
            bot.api,
            recipient,
            row.mediaUrl,
            resolvedMediaKind,
            text,
            options,
          );
        } else {
          await sendTelegramTextOrRich(bot.api, recipient, text, options);
        }
      } catch (err) {
        // Only a definitive rejection is a failure. A transport error may follow acceptance.
        outcome = err instanceof GrammyError && err.error_code < 500 ? 'failed' : 'uncertain';
      }
      await this.broadcastModel.record(id, recipient, outcome);
      if (++attempted % 25 === 0) this.broadcastModel.notify(botId, id);
      const wait = Math.max(Math.ceil(1000 / perSecond), attempted % batchSize === 0 ? pause : 0);
      await new Promise((resolve) => setTimeout(resolve, wait));
    }
    await this.broadcastModel.finish(botId, id);
  }

  private personalize(message: string, user: AudienceUser) {
    const mention = user.username
      ? `@${escapeHtml(user.username)}`
      : `<a href="tg://user?id=${user.telegram_id}">${escapeHtml(user.first_name ?? String(user.telegram_id))}</a>`;
    const values: Record<string, string> = {
      first_name: escapeHtml(user.first_name ?? ''),
      last_name: escapeHtml(user.last_name ?? ''),
      username: escapeHtml(user.username ?? ''),
      user_id: String(user.telegram_id),
      mention,
    };
    return message.replace(
      /\{(first_name|last_name|username|user_id|mention)\}/g,
      (_, key: string) => values[key],
    );
  }

  private async wrapButtonsForTracking(
    botId: string,
    broadcastId: string,
    buttons: BroadcastButton[],
    config: Record<string, unknown>,
  ): Promise<BroadcastButton[]> {
    const publicBaseUrl = String(config.publicBaseUrl ?? '').replace(/\/+$/, '');
    if (config.trackClicks !== true || !publicBaseUrl || buttons.length === 0) {
      return buttons;
    }
    const tracked: BroadcastButton[] = [];
    for (let i = 0; i < buttons.length; i++) {
      const linkId = await this.broadcastModel.createTrackingLink(
        botId,
        broadcastId,
        i,
        buttons[i].url,
      );
      tracked.push({ text: buttons[i].text, url: `${publicBaseUrl}/api/go/${linkId}` });
    }
    return tracked;
  }
}
