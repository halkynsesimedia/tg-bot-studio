import { Injectable, Logger } from '@nestjs/common';
import { BotModuleHandler, type ModuleRuntimeContext } from '../../bot-engine/bot-module-handler';
import { ModuleHandlerRegistry } from '../../bot-engine/module-handler-registry';
import { escapeHtml } from '../../common/utils/telegram-text.util';
import { GiveawaysService } from './giveaways.service';

/**
 * Runtime for the Giveaways & Contest Engine. Exposes a `/giveaway` command
 * listing active giveaways with join buttons, and a callback handler that
 * verifies required-channel membership before registering participation.
 */
@Injectable()
export class GiveawaysRuntime extends BotModuleHandler {
  private readonly logger = new Logger(GiveawaysRuntime.name);
  /** Registry key of the module. */
  readonly moduleKey = 'giveaways';

  /**
   * @param {GiveawaysService} service - Giveaway engine service.
   * @param {ModuleHandlerRegistry} registry - Handler registry (self sign-up).
   */
  constructor(
    private readonly service: GiveawaysService,
    registry: ModuleHandlerRegistry,
  ) {
    super();
    registry.register(this);
  }

  /**
   * Attaches giveaway join middleware to the bot.
   * @param {ModuleRuntimeContext} ctx - Runtime context with bot and config.
   * @returns {void}
   */
  register(ctx: ModuleRuntimeContext): void {
    const { bot } = ctx;

    bot.command('giveaway', async (update, next) => {
      try {
        const active = (await this.service.list(ctx.botId)).filter(
          (giveaway) => giveaway.status === 'active',
        );
        if (active.length === 0) {
          await update.reply('There are no active giveaways right now.');
          return;
        }
        for (const giveaway of active) {
          const channels = (giveaway.requiredChannels as string[]) ?? [];
          const requirement =
            channels.length > 0
              ? `\nRequired channels: ${channels.map((channel) => escapeHtml(String(channel))).join(', ')}`
              : '';
          const title = escapeHtml(String(giveaway.title ?? ''));
          const prize = giveaway.prize_details ? escapeHtml(String(giveaway.prize_details)) : '';
          await update.reply(
            `<b>${title}</b>\n${prize}\nWinners: ${giveaway.winners_count}\nEnds: ${giveaway.ends_at ?? 'manual draw'}${requirement}`,
            { parse_mode: 'HTML', reply_markup: this.service.joinKeyboard(String(giveaway.id)) },
          );
        }
      } catch (err) {
        this.logger.warn(
          `Giveaway command handling error for bot ${ctx.botId}: ${err instanceof Error ? err.message : String(err)}`,
        );
      } finally {
        await next();
      }
    });

    bot.on('callback_query:data', async (update, next) => {
      try {
        if (!update.callbackQuery.data.startsWith('giveaway:')) return;
        const [, giveawayIdRaw] = update.callbackQuery.data.split(':');
        const giveawayId = giveawayIdRaw;
        const giveaway = await this.service.active(ctx.botId, giveawayId);
        if (!giveaway) {
          await update.answerCallbackQuery({ text: 'This giveaway is no longer active.' });
          return;
        }
        if (!update.callbackQuery.from) return;

        const channels = giveaway.requiredChannels as string[];
        const verified = await this.service.verifyMembership(
          ctx.botId,
          update.callbackQuery.from.id,
          channels,
        );
        if (!verified) {
          await update.answerCallbackQuery({
            text: 'Please join all required channels first, then try again.',
          });
          return;
        }
        const added = await this.service.addParticipant(
          ctx.botId,
          giveawayId,
          update.callbackQuery.from.id,
        );
        await update.answerCallbackQuery({
          text: added
            ? 'You are participating. Good luck.'
            : (await this.service.active(ctx.botId, giveawayId))
              ? 'You are already participating.'
              : 'This giveaway is no longer active.',
        });
      } catch (err) {
        this.logger.warn(
          `Giveaway callback handling error for bot ${ctx.botId}: ${err instanceof Error ? err.message : String(err)}`,
        );
      } finally {
        await next();
      }
    });
  }
}
