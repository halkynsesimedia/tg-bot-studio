import type { Message } from 'grammy/types';
import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
  OnModuleInit,
  OnApplicationShutdown,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { GrammyError } from 'grammy';
import { BotPoolService } from '../../bot-engine/bot-pool.service';
import { BroadcastModel, type AudienceFilter } from './broadcast.model';
import { UploadsService } from '../../uploads/uploads.service';
import { freezeContent, parseAnnouncement, storedContent } from './admission';
import { keyboardSchema } from './announcement';
import { dispatch, markupFor } from './dispatch';
import type { MediaInput } from '../../common/utils/send-media';
import { toBroadcastRow } from './broadcast.mapper';
import { type BroadcastRow } from './broadcast.entity';
import { audienceSelector } from './broadcast-ab.util';

import { BotModel } from '../../bots/bot.model';

import { safeJsonObjectParse } from '../../common/utils/json.util';

export { BroadcastRow };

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
    private readonly uploads?: UploadsService,
  ) {}

  private timer?: ReturnType<typeof setInterval>;
  private checking = false;
  async startDue(now = new Date()) {
    if (this.checking || this.closing) return;
    this.checking = true;
    try {
      for (const { botId, id } of await this.broadcastModel.due(now.toISOString())) {
        if (this.closing) break;
        if (await this.broadcastModel.changeStatus(botId, id, ['scheduled'], 'queued'))
          this.schedule(botId, id);
      }
    } finally {
      this.checking = false;
    }
  }
  async onModuleInit() {
    const swept = await this.broadcastModel.sweepInterrupted();
    this.timer = setInterval(
      () => void this.startDue().catch(() => this.logger.warn('Scheduled delivery check failed')),
      10000,
    );
    this.timer.unref();
    if (swept) this.logger.warn(`${swept} broadcast(s) interrupted. Operator review required.`);
  }

  async onApplicationShutdown() {
    this.closing = true;
    clearInterval(this.timer);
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
    const variants = Array.isArray(data.variants) ? data.variants : [];
    if (variants.length === 1 || variants.length > 3)
      throw new BadRequestException('Expected two or three variants');
    const scheduledAt = data.scheduledAt ? new Date(String(data.scheduledAt)).toISOString() : null;
    const experiment = variants.length > 1;
    const split = Number(data.testSplitPercent ?? 20);
    if (experiment && (!Number.isInteger(split) || split < 5 || split > 50))
      throw new BadRequestException('Invalid split');
    const contents = (experiment ? variants : [data]).map(parseAnnouncement);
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
      buttonsJson: v.buttonsJson,
      contentJson: v.contentJson,
      scheduledAt,
      targetFilterJson: JSON.stringify({ ...filter, reviewId }),
      status: scheduledAt ? 'scheduled' : 'queued',
    }));
    const request = JSON.stringify([
      rows.map((r) => [
        r.messageText,
        r.mediaUrl,
        r.buttonsJson,
        r.variantLabel,
        ...(r.contentJson || scheduledAt ? [r.contentJson, scheduledAt] : []),
      ]),
      targetType,
      filter,
      split,
    ]);
    const { fresh, items } = await this.broadcastModel.enqueueReviewed(
      botId,
      reviewId,
      request,
      rows,
      (tx, json) => freezeContent(tx, botId, json, this.uploads),
    );
    if (!items.length) throw new BadRequestException('Broadcast history has expired');
    if (fresh && !scheduledAt) for (const item of items) this.schedule(botId, item.id);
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
      ['running', 'scheduled', 'queued', 'interrupted'],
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
    const content = storedContent(row);
    const buttons = keyboardSchema.parse(row.buttonsJson ? JSON.parse(row.buttonsJson) : []);
    const publicBase = String(config.publicBaseUrl ?? '').replace(/\/+$/, '');
    const markup = await markupFor(
      content,
      buttons,
      config.trackClicks === true && publicBase
        ? async (url, index) => {
            const linkId = await this.broadcastModel.createTrackingLink(botId, id, index, url);
            return publicBase + '/api/go/' + linkId;
          }
        : undefined,
    );
    const sources = await Promise.all(
      content.files.map(async (f) => {
        if ('value' in f) return () => ({ kind: f.kind, input: f.value });
        if (!('uploadId' in f) || !this.uploads) throw new Error('Missing attachment');
        const uploads = this.uploads;
        const file = await uploads.requireComplete(f.uploadId);
        return () => ({ kind: f.kind, input: uploads.inputFile(file) });
      }),
    );
    const weight =
      content.stars || content.files[0]?.kind === 'live_photo' ? 1 : Math.max(1, sources.length);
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
      const files: MediaInput[] = sources.map((input) => input());
      if (!(await this.broadcastModel.reserve(id, recipient))) return;
      let outcome: 'success' | 'failed' | 'uncertain' = 'success';
      try {
        const result = await dispatch(bot, user, row.messageText, content, files, markup);
        // Telegram file IDs are reusable by this bot. Keep them in the running queue only.
        if (result && !content.stars && content.files[0]?.kind !== 'live_photo') {
          for (const [index, m] of (Array.isArray(result) ? result : [result]).entries()) {
            if (!('chat' in m) || !files[index] || typeof files[index].input === 'string') continue;
            const kind = files[index].kind;
            const message = m as Message;
            const ref = kind === 'photo' ? message.photo?.at(-1) : message[kind];
            if (ref?.file_id) sources[index] = () => ({ kind, input: ref.file_id });
          }
        }
      } catch (err) {
        // Only a definitive rejection is a failure. A transport error may follow acceptance.
        outcome = err instanceof GrammyError && err.error_code < 500 ? 'failed' : 'uncertain';
      }
      await this.broadcastModel.record(id, recipient, outcome);
      if (++attempted % 25 === 0) this.broadcastModel.notify(botId, id);
      const wait = Math.max(
        Math.ceil((1000 * weight) / perSecond),
        attempted % batchSize === 0 ? pause : 0,
      );
      await new Promise((resolve) => setTimeout(resolve, wait));
    }
    await this.broadcastModel.finish(botId, id);
  }
}
