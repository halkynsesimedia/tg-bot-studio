import { Injectable, Logger } from '@nestjs/common';
import { BotModuleHandler, type ModuleRuntimeContext } from '../../bot-engine/bot-module-handler';
import { ModuleHandlerRegistry } from '../../bot-engine/module-handler-registry';
import { ChatSettingsService } from '../../bot-engine/chat-settings.service';
import { EngagementService } from './engagement.service';
import { escapeHtml } from '../../common/utils/telegram-text.util';

/**
 * Runtime for the Interactive Quizzes & Polls module. The configured command
 * sends a Telegram quiz poll via `sendPoll`, and `poll_answer` updates award
 * points for correct answers and feed the persistent scoreboard. Correctness
 * is evaluated against the quiz definition because the bot authored the poll.
 */
@Injectable()
export class QuizzesRuntime extends BotModuleHandler {
  private readonly logger = new Logger(QuizzesRuntime.name);
  /** Registry key of the module. */
  readonly moduleKey = 'quizzes';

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
   * Attaches quiz and scoreboard middleware to the bot.
   * @param {ModuleRuntimeContext} ctx - Runtime context with bot and config.
   * @returns {void}
   */
  register(ctx: ModuleRuntimeContext): void {
    const { bot } = ctx;
    const botId = ctx.botId;

    // Explicit-target gate: quizzes run only in the module's configured chats.
    const targeted = async (chatId: number): Promise<boolean> =>
      this.chatSettings.isTargeted(botId, chatId, this.moduleKey);

    bot.command(String(ctx.config.defaultCommand ?? 'quiz'), async (update, next) => {
      try {
        if (!(await targeted(update.chat.id))) return;
        const quizzes = await this.service.listQuizzes(ctx.botId);
        if (quizzes.length === 0) {
          await update.reply('No quizzes are configured yet.');
          return;
        }
        const quiz = quizzes[Math.floor(Math.random() * quizzes.length)]!;
        const sent = await bot.api.sendPoll(update.chat.id, quiz.question, quiz.options, {
          type: 'quiz',
          correct_option_ids: [quiz.correctOptionId],
          is_anonymous: false,
        });
        await this.service.trackPoll(ctx.botId, quiz.id, sent.poll.id);
      } finally {
        await next();
      }
    });

    bot.command('scoreboard', async (update, next) => {
      try {
        if (!(await targeted(update.chat.id))) return;
        const quizzes = await this.service.listQuizzes(ctx.botId);
        const blocks: string[] = [];
        for (const quiz of quizzes) {
          const scores = await this.service.getScoreboard(ctx.botId, quiz.id, 10);
          const entries = Object.entries(scores)
            .sort((a, b) => b[1] - a[1])
            .slice(0, 10)
            .map(
              ([telegramId, count], index) => `${index + 1}. <code>${telegramId}</code> - ${count}`,
            )
            .join('\n');
          blocks.push(`<b>${escapeHtml(quiz.question)}</b>\n${entries || 'No answers yet.'}`);
        }
        await update.reply(
          blocks.length ? `<b>Scoreboards</b>\n\n${blocks.join('\n\n')}` : 'No quizzes configured.',
          { parse_mode: 'HTML' },
        );
      } finally {
        await next();
      }
    });

    bot.on('poll_answer', async (update, next) => {
      try {
        const { user, poll_id, option_ids } = update.pollAnswer;
        if (user) await this.service.recordAnswer(ctx.botId, poll_id, user.id, option_ids);
      } catch (err) {
        this.logger.warn(
          `Quizzes poll_answer error for bot ${ctx.botId}: ${err instanceof Error ? err.message : String(err)}`,
        );
      } finally {
        await next();
      }
    });
  }
}
