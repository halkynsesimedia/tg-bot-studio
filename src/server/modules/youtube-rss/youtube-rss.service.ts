import {
  BadGatewayException,
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
  OnApplicationShutdown,
} from '@nestjs/common';
import type { YoutubeChannelFeed, YoutubeVideoDraft } from '@prisma/client';
import { InlineKeyboard, InputFile } from 'grammy';
import { BotPoolService } from '../../bot-engine/bot-pool.service';
import { BotModel } from '../../bots/bot.model';
import { normalizeChatTargets } from '../../common/utils/chat-targets.util';
import { sendTelegramTextOrRich } from '../../common/utils/send-media.util';
import { telegramUploadLimit } from '../../common/utils/telegram-api.util';
import { safeTimeZone } from '../../common/utils/tz.util';
import { SchedulerService } from '../scheduler/scheduler.service';
import { YoutubeRssModel } from './youtube-rss.model';
import {
  downloadYoutubeVideoViaCobalt,
  normalizePublishMode,
  normalizeVideoQuality,
  type YoutubePublishMode,
  type YoutubeVideoQuality,
} from './cobalt-downloader.util';
import {
  cleanupStagedVideo,
  getStagedVideo,
  stageDraftVideo,
  sweepExpiredStagedVideos,
  type PreparedVideoMeta,
} from './video-staging.util';
import {
  buildYoutubeVideoSendOptions,
  DEFAULT_YOUTUBE_TEMPLATE,
  extractChannelIdFromHtml,
  extractChannelIdFromInput,
  isFeedDueForCheck,
  isJpegBytes,
  isVideoCoverFetchError,
  normalizeTimeHHMM,
  parseYoutubeAtomFeed,
  parseYoutubeButtons,
  renderYoutubeButtons,
  renderYoutubeTemplate,
  serializeYoutubeButtons,
  TELEGRAM_COVER_MAX_BYTES,
  TELEGRAM_THUMBNAIL_MAX_BYTES,
  youtubeFeedUrl,
  youtubeVideoImageCandidates,
  type ParsedYoutubeFeed,
} from './youtube-rss.util';

/** Poll tick interval (60 seconds). Each channel is only fetched when due. */
const TICK_INTERVAL_MS = 60_000;
const FETCH_TIMEOUT_MS = 12_000;
const TELEGRAM_CAPTION_LIMIT = 1024;
const USER_AGENT =
  'Mozilla/5.0 (compatible; TelegramBotStudio/1.0; +https://github.com/sametcn99/tg-bot-studio)';

export interface YoutubeFeedDto {
  id: string;
  botId: string;
  channelId: string;
  channelHandle: string | null;
  channelTitle: string;
  targetChatIds: string[];
  notifyChatId: string;
  template: string;
  buttonsJson: string;
  includeThumbnail: boolean;
  publishMode: YoutubePublishMode;
  videoQuality: YoutubeVideoQuality;
  skipShorts: boolean;
  checkIntervalMinutes: number;
  activeFrom: string | null;
  activeTo: string | null;
  timezone: string;
  isActive: boolean;
  lastCheckedAt: string | null;
  lastVideoId: string | null;
  lastError: string | null;
  createdAt: string | null;
  updatedAt: string | null;
}

export interface YoutubeDraftDto {
  id: string;
  botId: string;
  feedId: string;
  videoId: string;
  title: string;
  videoUrl: string;
  thumbnailUrl: string | null;
  channelTitle: string;
  publishedAt: string | null;
  draftText: string;
  buttonsJson: string;
  targetChatIds: string[];
  includeThumbnail: boolean;
  publishMode: YoutubePublishMode;
  videoQuality: YoutubeVideoQuality;
  preparedVideo: PreparedVideoMeta | null;
  status: string;
  notifyChatId: string | null;
  notifyMessageId: number | null;
  scheduledPostIds: string[];
  publishedAtTelegram: string | null;
  createdAt: string | null;
  updatedAt: string | null;
}

export interface CheckFeedResult {
  feed: YoutubeFeedDto;
  newDraftsCount: number;
  drafts: YoutubeDraftDto[];
}

function parseJsonStringArray(raw: string | null | undefined): string[] {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.map((v) => String(v).trim()).filter(Boolean) : [];
  } catch {
    return [];
  }
}

function toFeedDto(row: YoutubeChannelFeed): YoutubeFeedDto {
  return {
    id: row.id,
    botId: row.botId,
    channelId: row.channelId,
    channelHandle: row.channelHandle,
    channelTitle: row.channelTitle,
    targetChatIds: parseJsonStringArray(row.targetChatIdsJson),
    notifyChatId: row.notifyChatId,
    template: row.template,
    buttonsJson: row.buttonsJson || '[]',
    includeThumbnail: row.includeThumbnail === 1,
    publishMode: normalizePublishMode(row.publishMode),
    videoQuality: normalizeVideoQuality(row.videoQuality),
    skipShorts: row.skipShorts === 1,
    checkIntervalMinutes: row.checkIntervalMinutes,
    activeFrom: row.activeFrom,
    activeTo: row.activeTo,
    timezone: row.timezone,
    isActive: row.isActive === 1,
    lastCheckedAt: row.lastCheckedAt,
    lastVideoId: row.lastVideoId,
    lastError: row.lastError,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function toDraftDto(
  row: YoutubeVideoDraft,
  preparedVideo: PreparedVideoMeta | null = null,
): YoutubeDraftDto {
  return {
    id: row.id,
    botId: row.botId,
    feedId: row.feedId,
    videoId: row.videoId,
    title: row.title,
    videoUrl: row.videoUrl,
    thumbnailUrl: row.thumbnailUrl,
    channelTitle: row.channelTitle,
    publishedAt: row.publishedAt,
    draftText: row.draftText,
    buttonsJson: row.buttonsJson || '[]',
    targetChatIds: parseJsonStringArray(row.targetChatIdsJson),
    includeThumbnail: row.includeThumbnail === 1,
    publishMode: normalizePublishMode(row.publishMode),
    videoQuality: normalizeVideoQuality(row.videoQuality),
    preparedVideo,
    status: row.status,
    notifyChatId: row.notifyChatId,
    notifyMessageId: row.notifyMessageId,
    scheduledPostIds: parseJsonStringArray(row.scheduledPostIdsJson),
    publishedAtTelegram: row.publishedAtTelegram,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

async function toDraftDtoWithStaging(row: YoutubeVideoDraft): Promise<YoutubeDraftDto> {
  const staged = row.status === 'pending' ? await getStagedVideo(row.id) : null;
  return toDraftDto(row, staged?.meta ?? null);
}

function clampIntervalMinutes(value: unknown, fallback = 30): number {
  const num = Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(5, Math.min(1440, Math.round(num)));
}

function parseBoolFlag(value: unknown, fallback: boolean): number {
  if (value === undefined) return fallback ? 1 : 0;
  return value === true || value === 1 || value === '1' || value === 'true' ? 1 : 0;
}

/**
 * YouTube RSS monitoring, alert notification, and Telegram post draft service.
 * Polls each channel only within its configured active time window and interval.
 */
@Injectable()
export class YoutubeRssService implements OnApplicationShutdown {
  private readonly logger = new Logger(YoutubeRssService.name);
  private readonly ticker: ReturnType<typeof setInterval>;
  private readonly startupTimer: ReturnType<typeof setTimeout>;
  private isTicking = false;

  constructor(
    private readonly model: YoutubeRssModel,
    private readonly botModel: BotModel,
    private readonly pool: BotPoolService,
    private readonly scheduler: SchedulerService,
  ) {
    this.startupTimer = setTimeout(() => {
      void sweepExpiredStagedVideos().catch(() => undefined);
      void this.tickDueFeeds().catch((error: Error) =>
        this.logger.error(`YouTube RSS startup tick failed: ${error.message}`),
      );
    }, 10_000);
    this.ticker = setInterval(() => {
      void sweepExpiredStagedVideos().catch(() => undefined);
      void this.tickDueFeeds().catch((error: Error) =>
        this.logger.error(`YouTube RSS tick failed: ${error.message}`),
      );
    }, TICK_INTERVAL_MS);
  }

  onApplicationShutdown(): void {
    clearTimeout(this.startupTimer);
    clearInterval(this.ticker);
  }

  async listFeeds(botId: string): Promise<YoutubeFeedDto[]> {
    const rows = await this.model.listFeeds(botId);
    return rows.map(toFeedDto);
  }

  async createFeed(botId: string, body: Record<string, unknown>): Promise<YoutubeFeedDto> {
    const rawChannel = String(body.channelInput ?? body.channelId ?? '').trim();
    if (!rawChannel) {
      throw new BadRequestException('YouTube channel URL, @handle, or channel ID is required');
    }

    const channelId = await this.resolveChannelId(rawChannel);
    const existing = await this.model.findFeedByChannelId(botId, channelId);
    if (existing) {
      throw new ConflictException('This YouTube channel is already tracked for this bot');
    }

    const feedData = await this.fetchAtomFeed(channelId);
    const customTitle = String(body.channelTitle ?? '').trim();
    const channelTitle = customTitle || feedData.channelTitle || channelId;
    const targets = normalizeChatTargets(body.targetChatIds ?? body.targetChatId);
    const notifyChatId = String(body.notifyChatId ?? '').trim();
    const template = String(body.template ?? '').trim() || DEFAULT_YOUTUBE_TEMPLATE;
    const activeFrom = normalizeTimeHHMM(body.activeFrom);
    const activeTo = normalizeTimeHHMM(body.activeTo);
    const timezone = safeTimeZone(
      typeof body.timezone === 'string' && body.timezone.trim()
        ? body.timezone.trim()
        : 'Europe/Istanbul',
    );
    const nowIso = new Date().toISOString();

    const created = await this.model.createFeed({
      botId,
      channelId,
      channelHandle: rawChannel !== channelId ? rawChannel : null,
      channelTitle,
      targetChatIdsJson: JSON.stringify(targets),
      notifyChatId,
      template,
      buttonsJson: serializeYoutubeButtons(body.buttonsJson ?? body.buttons),
      includeThumbnail: parseBoolFlag(body.includeThumbnail, true),
      publishMode: normalizePublishMode(body.publishMode, 'thumbnail'),
      videoQuality: normalizeVideoQuality(body.videoQuality, '720'),
      skipShorts: parseBoolFlag(body.skipShorts, false),
      checkIntervalMinutes: clampIntervalMinutes(body.checkIntervalMinutes, 30),
      activeFrom,
      activeTo,
      timezone,
      isActive: parseBoolFlag(body.isActive, true),
      lastCheckedAt: nowIso,
      lastVideoId: feedData.entries[0]?.videoId ?? null,
      lastError: null,
      createdAt: nowIso,
      updatedAt: nowIso,
    });

    // Seed existing feed videos as `seen` so adding a channel does not spam old videos.
    const createLatestDraft = parseBoolFlag(body.createLatestDraft, false) === 1;
    const skipShorts = created.skipShorts === 1;
    const eligibleEntries = feedData.entries.filter((e) => !(skipShorts && e.isShort));

    for (let i = 0; i < feedData.entries.length; i++) {
      const entry = feedData.entries[i];
      const shouldCreateDraft =
        createLatestDraft && eligibleEntries[0]?.videoId === entry.videoId;
      const draftText = renderYoutubeTemplate(created.template, {
        title: entry.title,
        url: entry.videoUrl,
        channel: created.channelTitle,
        publishedAt: entry.publishedAt,
        description: entry.description,
        videoId: entry.videoId,
      });
      const renderedButtons = renderYoutubeButtons(parseYoutubeButtons(created.buttonsJson), {
        title: entry.title,
        url: entry.videoUrl,
        channel: created.channelTitle,
        publishedAt: entry.publishedAt,
        videoId: entry.videoId,
      });

      const draftRow = await this.model.createDraft({
        botId,
        feedId: created.id,
        videoId: entry.videoId,
        title: entry.title,
        videoUrl: entry.videoUrl,
        thumbnailUrl: entry.thumbnailUrl,
        channelTitle: created.channelTitle,
        publishedAt: entry.publishedAt,
        draftText,
        buttonsJson: renderedButtons.length > 0 ? JSON.stringify(renderedButtons) : '[]',
        targetChatIdsJson: created.targetChatIdsJson,
        includeThumbnail: created.includeThumbnail,
        publishMode: created.publishMode,
        videoQuality: created.videoQuality,
        status: shouldCreateDraft ? 'pending' : 'seen',
        notifyChatId: created.notifyChatId || null,
        createdAt: nowIso,
        updatedAt: nowIso,
      });

      if (shouldCreateDraft) {
        await this.sendNewVideoAlert(botId, created, draftRow);
      }
    }

    // Auto-enable the youtube-rss module if not yet configured so inline buttons
    // and background polling work immediately when a user adds their first feed.
    const existingMod = await this.botModel.getModule(botId, 'youtube-rss');
    if (!existingMod) {
      await this.botModel.upsertModule(botId, 'youtube-rss', 1, '{}');
    }

    return toFeedDto(created);
  }

  async updateFeed(
    botId: string,
    id: string,
    body: Record<string, unknown>,
  ): Promise<YoutubeFeedDto> {
    const existing = await this.model.findFeed(botId, id);
    if (!existing) throw new NotFoundException(`YouTube feed ${id} not found`);

    const updates: Record<string, unknown> = {
      updatedAt: new Date().toISOString(),
    };

    if (body.channelTitle !== undefined) {
      const title = String(body.channelTitle).trim();
      if (title) updates.channelTitle = title;
    }
    if (body.targetChatIds !== undefined || body.targetChatId !== undefined) {
      const targets = normalizeChatTargets(body.targetChatIds ?? body.targetChatId);
      updates.targetChatIdsJson = JSON.stringify(targets);
    }
    if (body.notifyChatId !== undefined) {
      updates.notifyChatId = String(body.notifyChatId ?? '').trim();
    }
    if (body.template !== undefined) {
      updates.template = String(body.template ?? '').trim() || DEFAULT_YOUTUBE_TEMPLATE;
    }
    if (body.buttonsJson !== undefined || body.buttons !== undefined) {
      updates.buttonsJson = serializeYoutubeButtons(body.buttonsJson ?? body.buttons);
    }
    if (body.includeThumbnail !== undefined) {
      updates.includeThumbnail = parseBoolFlag(body.includeThumbnail, true);
    }
    if (body.publishMode !== undefined) {
      updates.publishMode = normalizePublishMode(body.publishMode, normalizePublishMode(existing.publishMode));
    }
    if (body.videoQuality !== undefined) {
      updates.videoQuality = normalizeVideoQuality(body.videoQuality, normalizeVideoQuality(existing.videoQuality));
    }
    if (body.skipShorts !== undefined) {
      updates.skipShorts = parseBoolFlag(body.skipShorts, false);
    }
    if (body.checkIntervalMinutes !== undefined) {
      updates.checkIntervalMinutes = clampIntervalMinutes(
        body.checkIntervalMinutes,
        existing.checkIntervalMinutes,
      );
    }
    if (body.activeFrom !== undefined) {
      updates.activeFrom = normalizeTimeHHMM(body.activeFrom);
    }
    if (body.activeTo !== undefined) {
      updates.activeTo = normalizeTimeHHMM(body.activeTo);
    }
    if (body.timezone !== undefined) {
      const tzInput = String(body.timezone ?? '').trim();
      updates.timezone = safeTimeZone(tzInput || existing.timezone);
    }
    if (body.isActive !== undefined) {
      updates.isActive = parseBoolFlag(body.isActive, existing.isActive === 1);
    }

    const updated = await this.model.updateFeed(botId, id, updates);
    if (!updated) throw new NotFoundException(`YouTube feed ${id} not found`);
    return toFeedDto(updated);
  }

  async removeFeed(botId: string, id: string): Promise<void> {
    const removed = await this.model.removeFeed(botId, id);
    if (!removed) throw new NotFoundException(`YouTube feed ${id} not found`);
  }

  async listDrafts(botId: string, status?: string): Promise<YoutubeDraftDto[]> {
    const rows = await this.model.listDrafts(botId, status);
    return Promise.all(rows.map((row) => toDraftDtoWithStaging(row)));
  }

  async updateDraft(
    botId: string,
    draftId: string,
    body: Record<string, unknown>,
  ): Promise<YoutubeDraftDto> {
    const existing = await this.model.findDraft(botId, draftId);
    if (!existing) throw new NotFoundException(`YouTube draft ${draftId} not found`);

    const updates: Record<string, unknown> = {
      updatedAt: new Date().toISOString(),
    };
    if (body.draftText !== undefined) {
      updates.draftText = String(body.draftText ?? '').trim();
    }
    if (body.buttonsJson !== undefined || body.buttons !== undefined) {
      updates.buttonsJson = serializeYoutubeButtons(body.buttonsJson ?? body.buttons);
    }
    if (body.targetChatIds !== undefined || body.targetChatId !== undefined) {
      const targets = normalizeChatTargets(body.targetChatIds ?? body.targetChatId);
      updates.targetChatIdsJson = JSON.stringify(targets);
    }
    if (body.includeThumbnail !== undefined) {
      updates.includeThumbnail = parseBoolFlag(body.includeThumbnail, existing.includeThumbnail === 1);
    }
    if (body.publishMode !== undefined) {
      updates.publishMode = normalizePublishMode(body.publishMode, normalizePublishMode(existing.publishMode));
    }
    if (body.videoQuality !== undefined) {
      updates.videoQuality = normalizeVideoQuality(body.videoQuality, normalizeVideoQuality(existing.videoQuality));
    }

    const updated = await this.model.updateDraft(botId, draftId, updates);
    if (!updated) throw new NotFoundException(`YouTube draft ${draftId} not found`);
    return toDraftDto(updated);
  }

  async removeDraft(botId: string, draftId: string): Promise<void> {
    await cleanupStagedVideo(draftId);
    const removed = await this.model.removeDraft(botId, draftId);
    if (!removed) throw new NotFoundException(`YouTube draft ${draftId} not found`);
  }

  /**
   * Step 1 of the two-step video publish workflow:
   * downloads and validates the MP4 at the requested quality into an ephemeral
   * staging file (auto-cleaned on publish, re-prepare, dismiss/delete, or 2h TTL).
   */
  async prepareDraftVideo(
    botId: string,
    draftId: string,
    requestedQuality?: unknown,
  ): Promise<YoutubeDraftDto> {
    const draft = await this.model.findDraft(botId, draftId);
    if (!draft) throw new NotFoundException(`YouTube draft ${draftId} not found`);

    const videoQuality =
      requestedQuality !== undefined
        ? normalizeVideoQuality(requestedQuality, normalizeVideoQuality(draft.videoQuality))
        : normalizeVideoQuality(draft.videoQuality);

    // Always clean any previous quality before downloading the new one
    await cleanupStagedVideo(draftId);

    let downloaded;
    try {
      downloaded = await downloadYoutubeVideoViaCobalt(
        draft.videoUrl,
        videoQuality,
        telegramUploadLimit(),
      );
      this.logger.log(
        `Prepared YouTube video ${draft.videoId} (${downloaded.quality}p, ${Math.round(downloaded.sizeBytes / 1024 / 1024)} MB via ${downloaded.source ?? 'cobalt'})`,
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      this.logger.warn(`YouTube video prepare failed for ${draft.videoId}: ${msg}`);
      throw new BadGatewayException(msg);
    }

    const staged = await stageDraftVideo(draftId, downloaded);
    const updated = await this.model.updateDraft(botId, draftId, {
      publishMode: 'video',
      videoQuality: staged.meta.quality,
      updatedAt: new Date().toISOString(),
    });
    return toDraftDto(updated ?? draft, staged.meta);
  }

  /**
   * Deletes any staged video file for a draft immediately to free disk space.
   */
  async clearDraftVideo(botId: string, draftId: string): Promise<YoutubeDraftDto> {
    const draft = await this.model.findDraft(botId, draftId);
    if (!draft) throw new NotFoundException(`YouTube draft ${draftId} not found`);
    await cleanupStagedVideo(draftId);
    return toDraftDto(draft, null);
  }

  /**
   * Manually checks a channel immediately, bypassing its active time window and interval.
   */
  async checkFeedNow(
    botId: string,
    feedId: string,
    options?: { forceLatestDraft?: boolean },
  ): Promise<CheckFeedResult> {
    const feed = await this.model.findFeed(botId, feedId);
    if (!feed) throw new NotFoundException(`YouTube feed ${feedId} not found`);
    return this.pollSingleFeed(feed, options);
  }

  /**
   * Publishes a draft immediately to its configured target Telegram channels/groups.
   * Supports both thumbnail/link posts and direct MP4 video uploads via Cobalt.
   */
  async publishDraft(
    botId: string,
    draftId: string,
    override?: { publishMode?: unknown; videoQuality?: unknown; includeThumbnail?: unknown },
  ): Promise<YoutubeDraftDto> {
    const draft = await this.model.findDraft(botId, draftId);
    if (!draft) throw new NotFoundException(`YouTube draft ${draftId} not found`);

    const targets = parseJsonStringArray(draft.targetChatIdsJson);
    if (!targets.length) {
      throw new BadRequestException('No target Telegram chats configured for this draft');
    }

    const bot = this.pool.getBot(botId);
    if (!bot) {
      throw new BadRequestException('Bot is not currently running');
    }

    const text = draft.draftText.trim();
    if (!text) {
      throw new BadRequestException('Draft text cannot be empty');
    }

    const publishMode =
      override?.publishMode !== undefined
        ? normalizePublishMode(override.publishMode, normalizePublishMode(draft.publishMode))
        : normalizePublishMode(draft.publishMode);
    const videoQuality =
      override?.videoQuality !== undefined
        ? normalizeVideoQuality(override.videoQuality, normalizeVideoQuality(draft.videoQuality))
        : normalizeVideoQuality(draft.videoQuality);
    const includeThumbnail =
      override?.includeThumbnail !== undefined
        ? parseBoolFlag(override.includeThumbnail, draft.includeThumbnail === 1) === 1
        : draft.includeThumbnail === 1;
    const buttons = parseYoutubeButtons(draft.buttonsJson);
    const replyMarkup =
      buttons.length > 0
        ? new InlineKeyboard(
            buttons.map((button) => [button as import('grammy/types').InlineKeyboardButton]),
          )
        : undefined;

    const errors: string[] = [];
    let delivered = 0;

    if (publishMode === 'video') {
      const staged = await getStagedVideo(draftId);
      const useStaged = staged && staged.meta.quality === videoQuality;
      let filePath: string;
      let tempCleanup: (() => Promise<void>) | null = null;

      if (useStaged) {
        filePath = staged.filePath;
        this.logger.log(
          `Publishing pre-staged YouTube video ${draft.videoId} (${staged.meta.quality}p, ${Math.round(staged.meta.sizeBytes / 1024 / 1024)} MB)`,
        );
      } else {
        if (staged) {
          await cleanupStagedVideo(draftId);
        }
        try {
          const downloaded = await downloadYoutubeVideoViaCobalt(
            draft.videoUrl,
            videoQuality,
            telegramUploadLimit(),
          );
          filePath = downloaded.filePath;
          tempCleanup = downloaded.cleanup;
          this.logger.log(
            `Downloaded YouTube video ${draft.videoId} (${downloaded.quality}p, ${Math.round(downloaded.sizeBytes / 1024 / 1024)} MB via ${downloaded.source ?? 'cobalt'})`,
          );
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          this.logger.warn(`YouTube video download failed for ${draft.videoId}: ${msg}`);
          throw new BadGatewayException(msg);
        }
      }

      try {
        let cachedFileId: string | null = null;
        let cachedCoverFileId: string | null = null;
        const captionFits = text.length <= TELEGRAM_CAPTION_LIMIT;
        const { coverBytes, thumbnailBytes } = includeThumbnail
          ? await this.fetchYoutubeVideoImages(draft.videoId, draft.thumbnailUrl)
          : { coverBytes: null, thumbnailBytes: null };
        for (const chatId of targets) {
          try {
            const mediaInput = cachedFileId ?? new InputFile(filePath, `${draft.videoId}.mp4`);
            const coverInput = cachedCoverFileId
              ? cachedCoverFileId
              : coverBytes
                ? new InputFile(coverBytes, `${draft.videoId}-cover.jpg`)
                : undefined;
            const thumbInput =
              !cachedFileId && thumbnailBytes
                ? new InputFile(thumbnailBytes, `${draft.videoId}-thumb.jpg`)
                : undefined;
            const videoOptions = buildYoutubeVideoSendOptions({
              caption: text,
              captionFits,
              includeThumbnail,
              thumbnailUrl: draft.thumbnailUrl,
              cover: coverInput,
              thumbnail: thumbInput,
              ...(captionFits && replyMarkup ? { replyMarkup } : {}),
            }) as Parameters<typeof bot.api.sendVideo>[2];
            const coverMode = coverBytes
              ? 'upload'
              : cachedCoverFileId
                ? 'file_id'
                : videoOptions?.cover
                  ? 'url'
                  : 'none';
            const thumbMode = thumbInput ? 'upload' : 'none';
            this.logger.log(
              `Sending YouTube video ${draft.videoId} to ${chatId} (includeThumbnail=${includeThumbnail}, cover=${coverMode}, thumbnail=${thumbMode})`,
            );
            let sent;
            try {
              sent = await bot.api.sendVideo(chatId, mediaInput, videoOptions);
            } catch (sendErr) {
              if ((videoOptions?.cover || videoOptions?.thumbnail) && isVideoCoverFetchError(sendErr)) {
                this.logger.warn(
                  `Retrying YouTube video ${draft.videoId} without cover/thumbnail for ${chatId}: ${
                    sendErr instanceof Error ? sendErr.message : String(sendErr)
                  }`,
                );
                const retryInput = cachedFileId ?? new InputFile(filePath, `${draft.videoId}.mp4`);
                sent = await bot.api.sendVideo(
                  chatId,
                  retryInput,
                  buildYoutubeVideoSendOptions({
                    caption: text,
                    captionFits,
                    includeThumbnail,
                    thumbnailUrl: draft.thumbnailUrl,
                    ...(captionFits && replyMarkup ? { replyMarkup } : {}),
                    useCover: false,
                  }) as Parameters<typeof bot.api.sendVideo>[2],
                );
              } else {
                throw sendErr;
              }
            }
            this.logger.log(
              `Telegram accepted YouTube video ${draft.videoId} for ${chatId} (coverCount=${sent.video?.cover?.length ?? 0}, hasThumb=${Boolean(sent.video?.thumbnail)})`,
            );
            if (!cachedFileId && sent.video?.file_id) {
              cachedFileId = sent.video.file_id;
            }
            if (!cachedCoverFileId && sent.video?.cover?.[0]?.file_id) {
              cachedCoverFileId = sent.video.cover[0].file_id;
            }
            if (!captionFits) {
              await sendTelegramTextOrRich(
                bot.api,
                chatId,
                text,
                replyMarkup ? { reply_markup: replyMarkup } : {},
              );
            }
            delivered += 1;
          } catch (error) {
            const msg = error instanceof Error ? error.message : String(error);
            errors.push(`${chatId}: ${msg}`);
            this.logger.warn(`Failed to publish YouTube video draft ${draftId} to ${chatId}: ${msg}`);
          }
        }
      } finally {
        if (tempCleanup) {
          await tempCleanup();
        }
        // Always delete staged video once delivered so zero video debris stays on disk.
        if (delivered > 0) {
          await cleanupStagedVideo(draftId);
        }
      }
    } else {
      await cleanupStagedVideo(draftId);
      const usePhoto =
        includeThumbnail &&
        Boolean(draft.thumbnailUrl) &&
        text.length <= TELEGRAM_CAPTION_LIMIT;

      for (const chatId of targets) {
        try {
          if (usePhoto && draft.thumbnailUrl) {
            await bot.api.sendPhoto(chatId, draft.thumbnailUrl, {
              caption: text,
              parse_mode: 'HTML',
              ...(replyMarkup ? { reply_markup: replyMarkup } : {}),
            });
          } else {
            await sendTelegramTextOrRich(
              bot.api,
              chatId,
              text,
              replyMarkup ? { reply_markup: replyMarkup } : {},
            );
          }
          delivered += 1;
        } catch (error) {
          const msg = error instanceof Error ? error.message : String(error);
          errors.push(`${chatId}: ${msg}`);
          this.logger.warn(`Failed to publish YouTube draft ${draftId} to ${chatId}: ${msg}`);
        }
      }
    }

    if (delivered === 0) {
      throw new BadRequestException(`Failed to publish to all targets: ${errors.join('; ')}`);
    }

    const nowIso = new Date().toISOString();
    const updated = await this.model.updateDraft(botId, draftId, {
      status: 'published',
      publishMode,
      videoQuality,
      includeThumbnail: includeThumbnail ? 1 : 0,
      publishedAtTelegram: nowIso,
      updatedAt: nowIso,
    });

    await this.updateAlertMessageStatus(botId, draft, '✅ <b>Paylaşıldı</b>');
    return toDraftDto(updated ?? draft);
  }

  /**
   * Hands a draft off to the Channel Post Scheduler for future delivery.
   */
  async scheduleDraft(
    botId: string,
    draftId: string,
    scheduledAt: string,
  ): Promise<YoutubeDraftDto> {
    const draft = await this.model.findDraft(botId, draftId);
    if (!draft) throw new NotFoundException(`YouTube draft ${draftId} not found`);

    const targets = parseJsonStringArray(draft.targetChatIdsJson);
    if (!targets.length) {
      throw new BadRequestException('No target Telegram chats configured for this draft');
    }
    if (!scheduledAt || !String(scheduledAt).trim()) {
      throw new BadRequestException('scheduledAt is required');
    }

    const usePhoto =
      draft.includeThumbnail === 1 &&
      Boolean(draft.thumbnailUrl) &&
      draft.draftText.length <= TELEGRAM_CAPTION_LIMIT;

    const buttons = parseYoutubeButtons(draft.buttonsJson);
    const scheduledRows = await this.scheduler.create(botId, {
      targetChatId: targets,
      messageText: draft.draftText,
      mediaUrl: usePhoto ? draft.thumbnailUrl : null,
      buttons: buttons.length > 0 ? buttons : undefined,
      scheduledAt,
    });

    await cleanupStagedVideo(draftId);
    const nowIso = new Date().toISOString();
    const updated = await this.model.updateDraft(botId, draftId, {
      status: 'scheduled',
      scheduledPostIdsJson: JSON.stringify(scheduledRows.map((r) => r.id)),
      updatedAt: nowIso,
    });

    await this.updateAlertMessageStatus(botId, draft, '📅 <b>Zamanlandı (Scheduler)</b>');
    return toDraftDto(updated ?? draft);
  }

  /**
   * Marks a draft as dismissed and clears action buttons on the Telegram alert.
   */
  async dismissDraft(botId: string, draftId: string): Promise<YoutubeDraftDto> {
    const draft = await this.model.findDraft(botId, draftId);
    if (!draft) throw new NotFoundException(`YouTube draft ${draftId} not found`);

    await cleanupStagedVideo(draftId);
    const updated = await this.model.updateDraft(botId, draftId, {
      status: 'dismissed',
      updatedAt: new Date().toISOString(),
    });

    await this.updateAlertMessageStatus(botId, draft, '🗑️ <b>Yoksayıldı</b>');
    return toDraftDto(updated ?? draft);
  }

  /**
   * Periodic background sweep: checks only active feeds whose bot has the
   * `youtube-rss` module enabled and whose active window + interval are due.
   */
  private async tickDueFeeds(): Promise<void> {
    if (this.isTicking) return;
    this.isTicking = true;
    try {
      const now = new Date();
      const activeFeeds = await this.model.listAllActiveFeeds();
      if (!activeFeeds.length) return;

      const enabledCache = new Map<string, boolean>();

      for (const feed of activeFeeds) {
        if (!isFeedDueForCheck(feed, now)) continue;

        let enabled = enabledCache.get(feed.botId);
        if (enabled === undefined) {
          const mod = await this.botModel.getModule(feed.botId, 'youtube-rss');
          // Poll unless the user explicitly disabled the module (isEnabled === 0).
          enabled = mod ? mod.isEnabled === 1 : true;
          enabledCache.set(feed.botId, enabled);
        }
        if (!enabled) continue;

        try {
          await this.pollSingleFeed(feed);
        } catch (error) {
          const msg = error instanceof Error ? error.message : String(error);
          this.logger.warn(`YouTube RSS poll failed for ${feed.channelTitle}: ${msg}`);
        }
      }
    } finally {
      this.isTicking = false;
    }
  }

  private async pollSingleFeed(
    feed: YoutubeChannelFeed,
    options?: { forceLatestDraft?: boolean },
  ): Promise<CheckFeedResult> {
    const nowIso = new Date().toISOString();
    try {
      const parsed = await this.fetchAtomFeed(feed.channelId);
      const knownIds = await this.model.listKnownVideoIds(feed.id);
      const skipShorts = feed.skipShorts === 1;

      const createdDrafts: YoutubeVideoDraft[] = [];
      // Process oldest-new-first so notifications arrive in chronological order
      const newEntries = [...parsed.entries]
        .reverse()
        .filter((entry) => !knownIds.has(entry.videoId));

      for (const entry of newEntries) {
        const isSkippedShort = skipShorts && entry.isShort;
        const draftText = renderYoutubeTemplate(feed.template, {
          title: entry.title,
          url: entry.videoUrl,
          channel: feed.channelTitle || parsed.channelTitle || feed.channelId,
          publishedAt: entry.publishedAt,
          description: entry.description,
          videoId: entry.videoId,
        });
        const renderedButtons = renderYoutubeButtons(parseYoutubeButtons(feed.buttonsJson), {
          title: entry.title,
          url: entry.videoUrl,
          channel: feed.channelTitle || parsed.channelTitle || feed.channelId,
          publishedAt: entry.publishedAt,
          videoId: entry.videoId,
        });

        const draft = await this.model.createDraft({
          botId: feed.botId,
          feedId: feed.id,
          videoId: entry.videoId,
          title: entry.title,
          videoUrl: entry.videoUrl,
          thumbnailUrl: entry.thumbnailUrl,
          channelTitle: feed.channelTitle || parsed.channelTitle || feed.channelId,
          publishedAt: entry.publishedAt,
          draftText,
          buttonsJson: renderedButtons.length > 0 ? JSON.stringify(renderedButtons) : '[]',
          targetChatIdsJson: feed.targetChatIdsJson,
          includeThumbnail: feed.includeThumbnail,
          publishMode: feed.publishMode,
          videoQuality: feed.videoQuality,
          status: isSkippedShort ? 'seen' : 'pending',
          notifyChatId: feed.notifyChatId || null,
          createdAt: nowIso,
          updatedAt: nowIso,
        });

        if (!isSkippedShort) {
          createdDrafts.push(draft);
          await this.sendNewVideoAlert(feed.botId, feed, draft);
        }
      }

      // Optional manual test: promote the latest seen video to a pending draft
      if (options?.forceLatestDraft && createdDrafts.length === 0) {
        const latest = parsed.entries.find((e) => !(skipShorts && e.isShort));
        if (latest) {
          const existing = await this.model.findDraftByFeedVideo(feed.id, latest.videoId);
          const draftText = renderYoutubeTemplate(feed.template, {
            title: latest.title,
            url: latest.videoUrl,
            channel: feed.channelTitle || parsed.channelTitle || feed.channelId,
            publishedAt: latest.publishedAt,
            description: latest.description,
            videoId: latest.videoId,
          });
          if (existing) {
            const renderedButtons = renderYoutubeButtons(parseYoutubeButtons(feed.buttonsJson), {
              title: latest.title,
              url: latest.videoUrl,
              channel: feed.channelTitle || parsed.channelTitle || feed.channelId,
              publishedAt: latest.publishedAt,
              videoId: latest.videoId,
            });
            const promoted = await this.model.updateDraft(feed.botId, existing.id, {
              draftText,
              buttonsJson: renderedButtons.length > 0 ? JSON.stringify(renderedButtons) : '[]',
              targetChatIdsJson: feed.targetChatIdsJson,
              includeThumbnail: feed.includeThumbnail,
              status: 'pending',
              updatedAt: nowIso,
            });
            if (promoted) {
              createdDrafts.push(promoted);
              await this.sendNewVideoAlert(feed.botId, feed, promoted);
            }
          }
        }
      }

      const updatedFeed = await this.model.updateFeed(feed.botId, feed.id, {
        lastCheckedAt: nowIso,
        lastVideoId: parsed.entries[0]?.videoId ?? feed.lastVideoId,
        lastError: null,
        updatedAt: nowIso,
      });

      return {
        feed: toFeedDto(updatedFeed ?? feed),
        newDraftsCount: createdDrafts.length,
        drafts: createdDrafts.map((row) => toDraftDto(row)),
      };
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      await this.model.updateFeed(feed.botId, feed.id, {
        lastCheckedAt: nowIso,
        lastError: msg.slice(0, 500),
        updatedAt: nowIso,
      });
      throw error;
    }
  }

  private async sendNewVideoAlert(
    botId: string,
    feed: YoutubeChannelFeed,
    draft: YoutubeVideoDraft,
  ): Promise<void> {
    const notifyChatId = feed.notifyChatId.trim();
    if (!notifyChatId) return;

    const bot = this.pool.getBot(botId);
    if (!bot) return;

    const targets = parseJsonStringArray(draft.targetChatIdsJson);
    const header = `🔔 <b>Yeni YouTube Videosu</b> (${draft.channelTitle})\n\n` +
      `<b>Önerilen Post Taslağı:</b>\n` +
      `──────────────\n` +
      `${draft.draftText}\n` +
      `──────────────`;

    const kb = new InlineKeyboard();
    if (targets.length > 0) {
      kb.text('✅ Şimdi Paylaş', `ytrss:pub:${draft.id}`);
    }
    kb.text('🗑️ Yoksay', `ytrss:dis:${draft.id}`);

    const appUrl = (process.env.APP_URL ?? '').trim().replace(/\/+$/, '');
    if (/^https:\/\//i.test(appUrl)) {
      kb.row().url('✏️ Panelde Düzenle / Planla', `${appUrl}/bots/${botId}/modules/youtube-rss`);
    }

    try {
      let sentMessageId: number | null = null;
      if (draft.thumbnailUrl && header.length <= TELEGRAM_CAPTION_LIMIT) {
        const sent = await bot.api.sendPhoto(notifyChatId, draft.thumbnailUrl, {
          caption: header,
          parse_mode: 'HTML',
          reply_markup: kb,
        });
        sentMessageId = sent.message_id;
      } else {
        const sent = await bot.api.sendMessage(notifyChatId, header, {
          parse_mode: 'HTML',
          reply_markup: kb,
        });
        sentMessageId = sent.message_id;
      }

      if (sentMessageId !== null) {
        await this.model.updateDraft(botId, draft.id, {
          notifyChatId,
          notifyMessageId: sentMessageId,
        });
      }
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      this.logger.warn(`Failed to send YouTube alert to ${notifyChatId}: ${msg}`);
    }
  }

  private async updateAlertMessageStatus(
    botId: string,
    draft: YoutubeVideoDraft,
    statusBadge: string,
  ): Promise<void> {
    if (!draft.notifyChatId || !draft.notifyMessageId) return;
    const bot = this.pool.getBot(botId);
    if (!bot) return;

    try {
      await bot.api.editMessageReplyMarkup(draft.notifyChatId, draft.notifyMessageId, {
        reply_markup: { inline_keyboard: [] },
      });
    } catch {
      // Ignore if message was deleted or markup already cleared
    }

    try {
      await bot.api.sendMessage(
        draft.notifyChatId,
        `${statusBadge} — ${draft.title}`,
        {
          parse_mode: 'HTML',
          reply_parameters: { message_id: draft.notifyMessageId },
        },
      );
    } catch {
      // Ignore notification reply errors
    }
  }

  private async resolveChannelId(rawInput: string): Promise<string> {
    const resolved = extractChannelIdFromInput(rawInput);
    if (resolved.channelId) return resolved.channelId;

    if (!resolved.resolveUrl) {
      throw new BadRequestException(
        'Invalid YouTube channel. Provide a UC... channel ID, @handle, or YouTube channel URL.',
      );
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
    try {
      const res = await fetch(resolved.resolveUrl, {
        headers: { 'User-Agent': USER_AGENT, 'Accept-Language': 'en-US,en;q=0.9' },
        signal: controller.signal,
      });
      if (!res.ok) {
        throw new BadRequestException(`Could not load YouTube channel page (HTTP ${res.status})`);
      }
      const html = await res.text();
      const channelId = extractChannelIdFromHtml(html);
      if (!channelId) {
        throw new BadRequestException(
          'Could not extract channel ID from that YouTube URL. Try pasting the UC... channel ID directly.',
        );
      }
      return channelId;
    } catch (error) {
      if (error instanceof BadRequestException) throw error;
      throw new BadRequestException(
        `Failed to resolve YouTube channel: ${error instanceof Error ? error.message : String(error)}`,
      );
    } finally {
      clearTimeout(timer);
    }
  }

  private async fetchJpegBytes(url: string, maxBytes: number): Promise<Uint8Array | null> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
    try {
      const res = await fetch(url, {
        headers: { 'User-Agent': USER_AGENT },
        signal: controller.signal,
      });
      if (!res.ok) return null;
      const bytes = new Uint8Array(await res.arrayBuffer());
      if (bytes.length === 0 || bytes.length > maxBytes || !isJpegBytes(bytes)) {
        return null;
      }
      return bytes;
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
    }
  }

  private async fetchYoutubeVideoImages(
    videoId: string,
    rssThumbnailUrl: string | null,
  ): Promise<{ coverBytes: Uint8Array | null; thumbnailBytes: Uint8Array | null }> {
    const { coverCandidates, thumbnailUrl } = youtubeVideoImageCandidates(videoId, rssThumbnailUrl);
    const thumbnailBytes = await this.fetchJpegBytes(thumbnailUrl, TELEGRAM_THUMBNAIL_MAX_BYTES);
    let coverBytes: Uint8Array | null = null;
    for (const candidate of coverCandidates) {
      coverBytes = await this.fetchJpegBytes(candidate, TELEGRAM_COVER_MAX_BYTES);
      if (coverBytes) break;
    }
    return { coverBytes, thumbnailBytes };
  }

  private async fetchAtomFeed(channelId: string): Promise<ParsedYoutubeFeed> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
    try {
      const res = await fetch(youtubeFeedUrl(channelId), {
        headers: { 'User-Agent': USER_AGENT },
        signal: controller.signal,
      });
      if (!res.ok) {
        throw new BadRequestException(`YouTube RSS feed returned HTTP ${res.status}`);
      }
      const xml = await res.text();
      return parseYoutubeAtomFeed(xml);
    } catch (error) {
      if (error instanceof BadRequestException) throw error;
      throw new BadRequestException(
        `Failed to fetch YouTube RSS feed: ${error instanceof Error ? error.message : String(error)}`,
      );
    } finally {
      clearTimeout(timer);
    }
  }
}
