import { SupportModel } from '../support/support.model';
import { envelope, prepareSend } from '../connections/telegram-send';
import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
  OnApplicationShutdown,
  OnModuleInit,
  Optional,
} from '@nestjs/common';
import { StudioException } from '../../common/errors/studio-error';
import { InlineKeyboard, InputFile, type Api } from 'grammy';
import { ChatNotApprovedError } from '../../bot-engine/chat-approval';
import { BotPoolService } from '../../bot-engine/bot-pool.service';
import { renderTemplate } from '../../common/utils/template.util';
import { safeTimeZone, wallTimeToUtc } from '../../common/utils/tz.util';
import { safeJsonObjectParse } from '../../common/utils/json.util';
import { normalizeChatTargets } from '../../common/utils/chat-targets.util';
import { SystemSettingsService } from '../../database/system-settings.service';
import { SchedulerModel } from './scheduler.model';
import { toScheduledPostRow } from './scheduler.mapper';
import { type ScheduledPostRow } from './scheduler.entity';
import { BotModel } from '../../bots/bot.model';
import { MediaAssetModel } from '../media-library/media-asset.model';
import {
  sendTelegramMediaByKind,
  sendTelegramTextOrRich,
} from '../../common/utils/send-media.util';
import { parseAttachmentUpload } from '../../common/utils/attachment-upload.util';
import { UploadsService } from '../../uploads/uploads.service';
import { attachmentPreviewMime } from '../../common/utils/attachment-preview.util';

export { ScheduledPostRow };

/** Dispatch interval for the due-post ticker (30 seconds). */
const TICK_INTERVAL_MS = 30_000;

function encodeButtons(buttons: unknown) {
  if (buttons == null || buttons === '') return null;
  if (
    !Array.isArray(buttons) ||
    buttons.some(
      (b) =>
        !b ||
        typeof b.text !== 'string' ||
        !(b.url || b.callback_data || b.web_app?.url || b.copy_text?.text),
    )
  )
    throw new BadRequestException('Invalid message buttons');
  return buttons.length ? JSON.stringify(buttons) : null;
}

async function attachmentChanges(
  data: Record<string, unknown>,
  uploads: UploadsService,
  botId: string,
) {
  const album = await uploads.resolveAlbum(data.albumFiles, undefined, botId);
  if (album?.length) return { mediaUrl: null, files: album };

  if (typeof data.mediaUploadId === 'string') {
    const file = await uploads.claimAttachment(data.mediaUploadId, undefined, botId);
    return {
      mediaUrl: null,
      files: [
        {
          uploadId: file.id,
          fileName: file.fileName,
          mime: file.mime,
          position: 0,
          data: Buffer.alloc(0),
        },
      ],
    };
  }

  if (typeof data.mediaData === 'string' && data.mediaData) {
    const file = parseAttachmentUpload({ fileName: data.mediaFileName, data: data.mediaData });
    const mime = typeof data.mediaMime === 'string' ? data.mediaMime : undefined;
    return { mediaUrl: null, files: [{ ...file, position: 0, mime }] };
  }

  const mediaUrl =
    data.mediaUrl === undefined ? undefined : String(data.mediaUrl ?? '').trim() || null;
  const files = album ?? (data.mediaData === null || mediaUrl ? [] : undefined);
  return { mediaUrl, files };
}

/**
 * Channel Post Scheduler service: CRUD for scheduled posts plus a 30-second
 * ticker that dispatches due posts with inline buttons and the configured
 * branded caption watermark.
 */
@Injectable()
export class SchedulerService implements OnApplicationShutdown, OnModuleInit {
  async onModuleInit() {
    // One dispatcher per installation. A crash may have followed acceptance by Telegram.
    await this.schedulerModel.recoverInterrupted();
  }

  private readonly logger = new Logger(SchedulerService.name);
  private readonly ticker: ReturnType<typeof setInterval>;
  private isRunning = false;

  constructor(
    private readonly schedulerModel: SchedulerModel,
    private readonly botModel: BotModel,
    private readonly pool: BotPoolService,
    private readonly settings: SystemSettingsService,
    private readonly uploads: UploadsService,
    private readonly support?: SupportModel,
    @Optional() private readonly mediaModel?: MediaAssetModel,
  ) {
    this.ticker = setInterval(() => {
      void this.dispatchDue().catch((error: Error) =>
        this.logger.error(`Dispatch failed: ${error.message}`),
      );
    }, TICK_INTERVAL_MS);
  }

  onApplicationShutdown(): void {
    clearInterval(this.ticker);
  }

  /**
   * Lists scheduled posts for a bot.
   */
  async list(botId: string): Promise<ScheduledPostRow[]> {
    const posts = await this.schedulerModel.list(botId);
    return posts.map(toScheduledPostRow);
  }

  /**
   * Reads module configuration for scheduler.
   */
  private async configFor(
    botId: string,
  ): Promise<{ watermarkText: string; timezoneOffsetMinutes: number }> {
    const row = await this.botModel.getModule(botId, 'scheduler');
    const config = safeJsonObjectParse(row?.configJson, {}, `scheduler:${botId}`);
    return {
      watermarkText: String(config.watermarkText ?? ''),
      timezoneOffsetMinutes: Number(config.timezoneOffsetMinutes ?? 0),
    };
  }

  /**
   * Normalizes a submitted schedule instant to UTC. Naive wall times are
   * interpreted in the bot's IANA timezone (DST-correct, via the tested
   * wallTimeToUtc) when one is configured; the legacy fixed-offset module
   * config applies otherwise, preserving existing deployments' behavior.
   * @param {number} botId - Owning bot id.
   * @param {string} scheduledAt - Submitted ISO-ish timestamp.
   * @returns {Promise<string>} UTC ISO instant.
   */
  private async toUtcInstant(botId: string, scheduledAt: string): Promise<string> {
    if (scheduledAt.endsWith('Z') || /[+-]\d{2}:\d{2}$/.test(scheduledAt)) {
      return Number.isFinite(Date.parse(scheduledAt))
        ? new Date(scheduledAt).toISOString()
        : scheduledAt;
    }
    const parsed = new Date(scheduledAt);
    if (Number.isNaN(parsed.getTime())) return scheduledAt;

    const zone = safeTimeZone(this.settings.getBotSetting(botId, 'timezone'));
    const wallMatch = scheduledAt.match(/^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})/);
    if (zone !== 'UTC' && wallMatch) {
      return wallTimeToUtc(
        zone,
        Number(wallMatch[1]),
        Number(wallMatch[2]),
        Number(wallMatch[3]),
        Number(wallMatch[4]),
        Number(wallMatch[5]),
      ).toISOString();
    }

    const config = await this.configFor(botId);
    return new Date(parsed.getTime() - config.timezoneOffsetMinutes * 60_000).toISOString();
  }

  /**
   * Creates scheduled posts. The multi-select target picker submits one or
   * many chat ids (`targetChatId` array or the legacy single value); one
   * ScheduledPost row is created per target so each chat dispatches,
   * retries, and reports independently.
   */
  async create(botId: string, data: Record<string, unknown>): Promise<ScheduledPostRow[]> {
    const sendNow = data.sendNow === true && data.scheduledAt === undefined;
    const scheduledAt = sendNow
      ? new Date().toISOString()
      : await this.toUtcInstant(botId, String(data.scheduledAt ?? ''));
    if (!sendNow && !(Date.parse(scheduledAt) > Date.now()))
      throw new StudioException('SCHEDULE_FUTURE', 'Choose a future time');
    const targets = normalizeChatTargets(data.targetChatId);
    if (targets.length === 0) {
      throw new BadRequestException('At least one target chat is required');
    }
    const created = await this.schedulerModel.createForTargets(botId, targets, {
      messageText: String(data.messageText ?? ''),
      buttonsJson: encodeButtons(data.buttons),
      scheduledAt,
      ...(await attachmentChanges(data, this.uploads, botId)),
    });
    return created.map(toScheduledPostRow);
  }

  async batch(botId: string, id: string, data: Record<string, unknown>) {
    const { action, expected } = data;
    if (action === 'retry' || action === 'cancel' || action === 'merge')
      return this.schedulerModel.batch(botId, id, expected, action);
    if (action !== 'edit') throw new BadRequestException('Invalid schedule action');
    const source = await this.findOne(botId, id);
    const targets = normalizeChatTargets(data.targetChatId);
    if (!targets.length)
      throw new StudioException('NO_TARGET_CHAT', 'Select at least one target chat.');
    const scheduledAt =
      data.scheduledAt === undefined
        ? undefined
        : await this.toUtcInstant(botId, String(data.scheduledAt));
    if (!(Date.parse(scheduledAt ?? source.scheduledAt) > Date.now()))
      throw new StudioException('SCHEDULE_FUTURE', 'Choose a future time');
    const media = await attachmentChanges(data, this.uploads, botId);
    return this.schedulerModel.batch(botId, id, expected, 'edit', {
      targets,
      content: {
        ...(scheduledAt !== undefined ? { scheduledAt } : {}),
        ...(data.messageText !== undefined ? { messageText: String(data.messageText ?? '') } : {}),
        ...(data.buttons !== undefined ? { buttonsJson: encodeButtons(data.buttons) } : {}),
        ...(media.mediaUrl !== undefined ? { mediaUrl: media.mediaUrl } : {}),
        ...(media.files !== undefined ? { files: media.files } : {}),
      },
    });
  }

  /**
   * Updates a pending post (only while pending). Retargeting to multiple
   * chats keeps this row for the first target and clones pending posts for
   * every additional target.
   */
  async update(
    botId: string,
    id: string,
    data: Record<string, unknown>,
  ): Promise<ScheduledPostRow> {
    const existing = await this.findOne(botId, id);
    if (existing.telegram)
      throw new ConflictException('Cancel the chat message and create another');
    if (existing.status !== 'pending')
      throw new ConflictException('Only pending posts can be edited');
    const scheduledAt =
      data.scheduledAt !== undefined
        ? await this.toUtcInstant(botId, String(data.scheduledAt))
        : existing.scheduled_at;

    if (data.scheduledAt !== undefined && !(Date.parse(scheduledAt) > Date.now()))
      throw new StudioException('SCHEDULE_FUTURE', 'Choose a future time');
    const targets = normalizeChatTargets(
      data.targetChatId !== undefined ? data.targetChatId : existing.target_chat_id,
    );
    const updated = await this.schedulerModel.updateForTargets(
      botId,
      id,
      data.revision === undefined ? existing.revision : Number(data.revision),
      targets.length ? targets : [existing.targetChatId],
      {
        messageText:
          data.messageText !== undefined ? String(data.messageText) : existing.message_text,
        buttonsJson:
          data.buttons === undefined ? existing.buttons_json : encodeButtons(data.buttons),
        scheduledAt,
        ...(await attachmentChanges(data, this.uploads, botId)),
      },
    );
    return toScheduledPostRow(updated);
  }

  async getFile(botId: string, id: string, position: number) {
    return this.schedulerModel.getFile(botId, id, position);
  }

  /**
   * Sends a one-off preview/test copy of a draft post directly to a chosen
   * Telegram chat (e.g. the editor's personal DM or a private test channel)
   * without creating a scheduled post row.
   */
  async testSend(
    botId: string,
    data: Record<string, unknown>,
  ): Promise<{ success: boolean; chatId: string }> {
    const rawChat = String(data.testChatId ?? '').trim();
    if (!rawChat) {
      throw new BadRequestException('testChatId is required');
    }
    const bot = this.pool.getBot(botId);
    if (!bot) {
      throw new BadRequestException('Bot is not currently running');
    }

    const config = await this.configFor(botId);
    const offsetMs = config.timezoneOffsetMinutes * 60_000;
    const localNow = new Date(Date.now() + offsetMs);
    const rawText = String(data.messageText ?? '');
    const body = renderTemplate(rawText, {
      group_name: '',
      bot_name: bot.botInfo?.first_name ?? '',
      date: localNow.toISOString().slice(0, 10),
      time: localNow.toISOString().slice(11, 16),
    });
    const text = config.watermarkText ? `${body}\n\n${config.watermarkText}` : body;

    let parsedButtons: Array<{ text: string; url: string }> = [];
    if (Array.isArray(data.buttons)) {
      parsedButtons = (data.buttons as Array<{ text?: string; url?: string }>)
        .filter((b) => b?.text && b?.url)
        .map((b) => ({ text: String(b.text), url: String(b.url) }));
    } else if (typeof data.buttons === 'string' && data.buttons.trim()) {
      try {
        const arr: unknown = JSON.parse(data.buttons);
        if (Array.isArray(arr)) {
          parsedButtons = (arr as Array<{ text?: string; url?: string }>)
            .filter((b) => b?.text && b?.url)
            .map((b) => ({ text: String(b.text), url: String(b.url) }));
        }
      } catch {
        // Ignore malformed preview buttons
      }
    }

    const keyboard = new InlineKeyboard(
      parsedButtons.map((b) => [InlineKeyboard.url(b.text, b.url)]),
    );
    const options = parsedButtons.length > 0 ? { reply_markup: keyboard } : {};
    const targetChat =
      rawChat.startsWith('@') || Number.isNaN(Number(rawChat)) ? rawChat : Number(rawChat);
    const mediaUrl = String(data.mediaUrl ?? '').trim();

    if (mediaUrl) {
      const asset = await this.mediaModel?.findByValue(botId, mediaUrl);
      await sendTelegramMediaByKind(bot.api, targetChat, mediaUrl, asset?.kind, text, {
        parse_mode: 'HTML',
        ...options,
      });
    } else {
      if (!text.trim()) {
        throw new BadRequestException('messageText or mediaUrl is required');
      }
      await sendTelegramTextOrRich(bot.api, targetChat, text, options);
    }

    return { success: true, chatId: rawChat };
  }

  /**
   * Cancels a scheduled post.
   */
  async remove(botId: string, id: string): Promise<void> {
    await this.findOne(botId, id);
    await this.schedulerModel.delete(id);
  }

  /**
   * Fetches one scheduled post.
   */
  async findOne(botId: string, id: string): Promise<ScheduledPostRow> {
    const row = await this.schedulerModel.findById(botId, id);
    if (!row) throw new NotFoundException(`Scheduled post ${id} not found`);
    return toScheduledPostRow(row);
  }

  resolveFollowUp(botId: string, id: string, action: unknown, attempt: unknown) {
    if (
      (action !== 'retry' && action !== 'confirm') ||
      typeof attempt !== 'number' ||
      !Number.isSafeInteger(attempt) ||
      attempt < 0
    )
      throw new BadRequestException('Invalid follow-up action');
    return this.schedulerModel.resolveFollowUp(botId, id, action, attempt);
  }

  private async sendUploadedFiles(
    api: Api,
    chatId: number | string,
    files: Array<{
      data: Uint8Array;
      fileName: string;
      mime: string | null;
      uploadId: string | null;
    }>,
    text: string,
    keyboard: InlineKeyboard,
    firstButtonText?: string,
  ): Promise<boolean> {
    const hasAlbum = files.length > 1;
    const sendTextSeparately = text.length > 1024 || (hasAlbum && Boolean(firstButtonText));
    const caption = sendTextSeparately ? undefined : text || undefined;
    const options = {
      caption,
      parse_mode: 'HTML' as const,
      reply_markup: firstButtonText && !sendTextSeparately ? keyboard : undefined,
    };

    const attachments = await Promise.all(
      files.map(async (file) => {
        const stored = file.uploadId ? await this.uploads.requireComplete(file.uploadId) : null;
        return {
          input: stored ? this.uploads.inputFile(stored) : new InputFile(file.data, file.fileName),
          size: stored?.size ?? file.data.length,
        };
      }),
    );
    if (hasAlbum) {
      await api.sendMediaGroup(
        chatId,
        attachments.map(({ input }, index) => ({
          type: 'document',
          media: input,
          caption: index === 0 ? caption : undefined,
          parse_mode: 'HTML',
        })),
      );
    } else {
      const [file] = files;
      if (!file) throw new Error('Scheduled attachments are unavailable');
      const { input, size } = attachments[0];
      const mime = attachmentPreviewMime(file.fileName, file.mime);
      if (mime === 'image/gif') await api.sendAnimation(chatId, input, options);
      else if (mime?.startsWith('image/') && (!file.uploadId || size <= 10_000_000))
        await api.sendPhoto(chatId, input, options);
      else if (mime?.startsWith('video/')) await api.sendVideo(chatId, input, options);
      else await api.sendDocument(chatId, input, options);
    }

    return sendTextSeparately;
  }

  /**
   * Dispatches every pending post whose time has arrived.
   */
  private async dispatchDue(): Promise<void> {
    if (this.isRunning) return;
    this.isRunning = true;
    try {
      const now = new Date().toISOString();
      const botIds = this.pool.readyBotIds();
      if (!botIds.length) return;
      let after: { scheduledAt: string; id: string } | undefined;
      while (true) {
        const due = await this.schedulerModel.findDue(now, botIds, after);
        if (!due.length) break;
        after = due[due.length - 1];
        const configs = new Map<string, Awaited<ReturnType<SchedulerService['configFor']>>>();
        for (const { id, botId } of due) {
          const bot = this.pool.getBot(botId);
          if (!bot) continue; // Bot offline; retry on next tick.
          const post = await this.schedulerModel.claimDuePost(id, now);
          if (!post) continue;
          let sending = false;
          let accepted = false;
          let followUp = post.followUpText !== null;
          try {
            if (post.telegramJson) {
              const payload = envelope.parse(JSON.parse(post.telegramJson));
              const id = Number(post.targetChatId);
              if (!(await this.schedulerModel.knownTarget(botId, id)))
                throw new ChatNotApprovedError();
              const send = await prepareSend(bot, botId, id, payload, this.uploads, this.support);
              sending = true;
              await send();
              accepted = true;
              await this.schedulerModel.updateStatus(post.id, 'done');
              continue;
            }
            const config = configs.get(botId) ?? (await this.configFor(post.botId));
            configs.set(botId, config);
            const offsetMs = config.timezoneOffsetMinutes * 60_000;
            const localNow = new Date(Date.now() + offsetMs);

            const body = renderTemplate(post.messageText, {
              group_name: '',
              bot_name: bot.botInfo?.first_name ?? '',
              date: localNow.toISOString().slice(0, 10),
              time: localNow.toISOString().slice(11, 16),
            });
            const text = config.watermarkText ? `${body}\n\n${config.watermarkText}` : body;
            const buttons = post.buttonsJson
              ? (JSON.parse(post.buttonsJson) as Array<import('grammy/types').InlineKeyboardButton>)
              : [];
            const keyboard = new InlineKeyboard(buttons.map((button) => [button]));
            const options = buttons.length > 0 ? { reply_markup: keyboard } : {};

            const target = post.targetChatId;
            const targetChat =
              target.startsWith('@') || Number.isNaN(Number(target)) ? target : Number(target);

            sending = true;
            let remaining = post.followUpText;
            if (remaining === null && post.files.length) {
              const separate = await this.sendUploadedFiles(
                bot.api,
                targetChat,
                post.files,
                text,
                keyboard,
                buttons[0]?.text,
              );
              if (separate) {
                accepted = true;
                remaining = text;
                await this.schedulerModel.recordUpload(post.id, remaining);
                followUp = true;
                accepted = false;
              }
            } else if (remaining === null && post.mediaUrl) {
              const asset = await this.mediaModel?.findByValue(post.botId, post.mediaUrl);
              await sendTelegramMediaByKind(
                bot.api,
                targetChat,
                post.mediaUrl,
                asset?.kind,
                text,
                {
                  parse_mode: 'HTML',
                  ...options,
                },
              );
            } else if (remaining === null) {
              await sendTelegramTextOrRich(bot.api, targetChat, text, options);
            }
            if (remaining !== null) {
              await bot.api.sendMessage(
                targetChat,
                remaining.trim() ? remaining : (buttons[0]?.text ?? ''),
                {
                  parse_mode: remaining.trim() ? 'HTML' : undefined,
                  ...options,
                },
              );
            }
            accepted = true;
            await this.schedulerModel.updateStatus(post.id, 'done');
          } catch (error) {
            const code = Number((error as { error_code?: number } | null)?.error_code);
            if (followUp && sending && !accepted && code === 429 && post.retryCount < 3) {
              const delay = Number(
                (error as { parameters?: { retry_after?: number } }).parameters?.retry_after ?? 30,
              );
              if (Number.isFinite(delay) && delay >= 0 && delay <= 86400) {
                await this.schedulerModel.retryLater(
                  post.id,
                  new Date(Date.now() + Math.max(1, delay) * 1000).toISOString(),
                );
                continue;
              }
            }
            // The local approval gate rejects before any Telegram write.
            const uncertain =
              accepted ||
              (sending && !(error instanceof ChatNotApprovedError) && !(code >= 400 && code < 500));
            this.logger.warn(
              `Scheduled post ${post.id}: ${uncertain ? 'confirmation required' : 'failed'}`,
            );
            await this.schedulerModel.updateStatus(
              post.id,
              followUp
                ? uncertain
                  ? 'partial_unknown'
                  : 'partial_failed'
                : uncertain
                  ? 'unconfirmed'
                  : 'failed',
            );
          }
        }
        if (due.length < 100) break;
      }
    } finally {
      this.isRunning = false;
    }
  }
}
