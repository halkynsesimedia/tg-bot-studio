import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { BotModuleHandler, type ModuleRuntimeContext } from '../../bot-engine/bot-module-handler';
import { ModuleHandlerRegistry } from '../../bot-engine/module-handler-registry';
import { MediaAssetModel } from './media-asset.model';
import { MediaLibraryService } from './media-library.service';
import {
  escapeMediaHtml,
  extractTelegramMedia,
  parseAllowedUserIds,
} from './media-capture.util';

/**
 * Runtime handler for the Shared Media Library (`media-library`) module.
 * When `autoCaptureDm` is enabled and `allowedUserIds` contains the sender,
 * any media sent or forwarded to the bot in private chat is saved as a
 * reusable `file_id` asset automatically.
 */
@Injectable()
export class MediaLibraryRuntime extends BotModuleHandler implements OnModuleInit {
  readonly moduleKey = 'media-library';
  private readonly logger = new Logger(MediaLibraryRuntime.name);

  constructor(
    private readonly registry: ModuleHandlerRegistry,
    private readonly service: MediaLibraryService,
    private readonly mediaModel: MediaAssetModel,
  ) {
    super();
  }

  onModuleInit(): void {
    this.registry.register(this);
  }

  register({ bot, botId, config, sandbox }: ModuleRuntimeContext): void {
    if (sandbox) return;
    if (!config.autoCaptureDm) return;

    const allowedIds = parseAllowedUserIds(config.allowedUserIds);
    if (allowedIds.size === 0) return;

    const replyOnCapture = config.replyOnCapture !== false;
    const defaultTags =
      typeof config.defaultTags === 'string' && config.defaultTags.trim()
        ? config.defaultTags.trim()
        : 'dm';

    bot.on('message', async (ctx, next) => {
      try {
        if (ctx.chat?.type === 'private' && ctx.from?.id && allowedIds.has(String(ctx.from.id))) {
          const captured = extractTelegramMedia(ctx.message);
          if (captured) {
            const existing = await this.mediaModel.findByValue(botId, captured.fileId);
            if (!existing) {
              await this.service.create(botId, {
                name: captured.name,
                source: 'file_id',
                value: captured.fileId,
                kind: captured.kind,
                mimeType: captured.mimeType,
                fileSize: captured.fileSize,
                tags: defaultTags,
              });
              if (replyOnCapture) {
                await ctx
                  .reply(
                    `✅ Kütüphaneye kaydedildi: <b>${escapeMediaHtml(captured.name)}</b> (<code>${captured.kind}</code>)\n<code>${escapeMediaHtml(captured.fileId)}</code>`,
                    {
                      parse_mode: 'HTML',
                      reply_parameters: { message_id: ctx.message.message_id },
                    },
                  )
                  .catch(() => undefined);
              }
            } else if (replyOnCapture) {
              await ctx
                .reply(
                  `ℹ️ Zaten kütüphanede kayıtlı: <b>${escapeMediaHtml(existing.name)}</b> (<code>${existing.kind}</code>)`,
                  {
                    parse_mode: 'HTML',
                    reply_parameters: { message_id: ctx.message.message_id },
                  },
                )
                .catch(() => undefined);
            }
          }
        }
      } catch (error) {
        const msg = error instanceof Error ? error.message : String(error);
        this.logger.warn(`DM media auto-capture failed for bot ${botId}: ${msg}`);
      }

      await next();
    });
  }
}
