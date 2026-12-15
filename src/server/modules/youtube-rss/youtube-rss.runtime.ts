import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { BotModuleHandler, type ModuleRuntimeContext } from '../../bot-engine/bot-module-handler';
import { ModuleHandlerRegistry } from '../../bot-engine/module-handler-registry';
import { YoutubeRssService } from './youtube-rss.service';

/**
 * Telegram runtime handler for YouTube RSS inline approval buttons
 * (`ytrss:pub:<draftId>` and `ytrss:dis:<draftId>`).
 */
@Injectable()
export class YoutubeRssRuntime extends BotModuleHandler implements OnModuleInit {
  readonly moduleKey = 'youtube-rss';
  private readonly logger = new Logger(YoutubeRssRuntime.name);

  constructor(
    private readonly registry: ModuleHandlerRegistry,
    private readonly service: YoutubeRssService,
  ) {
    super();
  }

  onModuleInit(): void {
    this.registry.register(this);
  }

  register({ bot, botId }: ModuleRuntimeContext): void {
    bot.callbackQuery(/^ytrss:(pub|dis):([a-f0-9-]+)$/i, async (ctx) => {
      const action = ctx.match[1];
      const draftId = ctx.match[2];

      try {
        if (action === 'pub') {
          await this.service.publishDraft(botId, draftId);
          await ctx.answerCallbackQuery({ text: '✅ Post paylaşıldı!' });
        } else {
          await this.service.dismissDraft(botId, draftId);
          await ctx.answerCallbackQuery({ text: '🗑️ Taslak yoksayıldı.' });
        }
      } catch (error) {
        const msg = error instanceof Error ? error.message : String(error);
        this.logger.warn(`YouTube RSS callback ${action}:${draftId} failed: ${msg}`);
        await ctx.answerCallbackQuery({
          text: `Hata: ${msg.slice(0, 160)}`,
          show_alert: true,
        });
      }
    });
  }
}
