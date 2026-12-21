import { Injectable, Logger } from '@nestjs/common';
import { BotModuleHandler, type ModuleRuntimeContext } from '../../bot-engine/bot-module-handler';
import { ModuleHandlerRegistry } from '../../bot-engine/module-handler-registry';
import { ChatSettingsService } from '../../bot-engine/chat-settings.service';
import { isChatTargeted } from '../../common/utils/chat-targets.util';
import { EngagementService } from './engagement.service';

/**
 * Runtime for the Reaction Analytics & Gamification module. Tracks emoji
 * reactions on channel posts and rewards the reacting member with points;
 * the reward weight is read per chat so groups and channels can override
 * the bot-level default. Note: bots receive `message_reaction` updates only
 * for chats where the reaction actor is visible; anonymous reactions cannot
 * be attributed.
 */
@Injectable()
export class ReactionsRuntime extends BotModuleHandler {
  private readonly logger = new Logger(ReactionsRuntime.name);
  /** Registry key of the module. */
  readonly moduleKey = 'reactions';

  /**
   * @param {EngagementService} service - Engagement service.
   * @param {ChatSettingsService} chatSettings - Per-chat config layer.
   * @param {ModuleHandlerRegistry} registry - Handler registry (self sign-up).
   */
  constructor(
    private readonly service: EngagementService,
    private readonly chatSettings: ChatSettingsService,
    registry: ModuleHandlerRegistry,
  ) {
    super();
    registry.register(this);
  }

  /**
   * Attaches reaction tracking middleware to the bot.
   * @param {ModuleRuntimeContext} ctx - Runtime context with bot and config.
   * @returns {void}
   */
  register(ctx: ModuleRuntimeContext): void {
    ctx.bot.on('message_reaction', async (update, next) => {
      try {
        const reaction = update.messageReaction;
        const chatId = reaction.chat.id;
        const userId = reaction.user?.id;
        if (!userId || !chatId) return;

        // Effective per-chat weight (chat override -> bot config -> default),
        // and the explicit-target gate: untargeted chats earn nothing.
        const config = await this.chatSettings.getEffectiveConfig(
          ctx.botId,
          chatId,
          this.moduleKey,
        );
        if (!isChatTargeted(config.targetChats, chatId)) return;
        const pointsPerReaction = Math.max(0, Number(config.pointsPerReaction ?? 1));

        const previous = new Set(
          reaction.old_reaction.flatMap((r) => (r.type === 'emoji' ? [r.emoji] : [])),
        );
        for (const entry of reaction.new_reaction) {
          if (entry.type !== 'emoji' || previous.has(entry.emoji)) continue;
          await this.service.recordReaction(
            ctx.botId,
            chatId,
            reaction.message_id,
            userId,
            entry.emoji,
            pointsPerReaction,
          );
        }
      } catch (err) {
        this.logger.warn(
          `Reactions handling error for bot ${ctx.botId}: ${err instanceof Error ? err.message : String(err)}`,
        );
      } finally {
        await next();
      }
    });
  }
}
