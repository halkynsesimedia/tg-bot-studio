import { messageContent } from './support-content';
import { registerGroupReplies } from './group-replies';
import { Injectable, Logger } from '@nestjs/common';
import { BotModuleHandler, type ModuleRuntimeContext } from '../../bot-engine/bot-module-handler';
import { ModuleHandlerRegistry } from '../../bot-engine/module-handler-registry';
import { EngineHelpersService } from '../../bot-engine/engine-helpers.service';
import { SupportModel } from './support.model';
import { SystemSettingsService } from '../../database/system-settings.service';

/**
 * The optional group reply handler uses direct message mappings. In the default forum mode every user
 * gets a dedicated forum topic inside the admin supergroup; user messages
 * are copied into the topic and admin replies are copied back. Quick
 * commands `/ban`, `/unban`, `/info` operate on the topic's user, and a
 * throttled auto-reply confirms receipt to the user.
 */
@Injectable()
export class SupportRuntime extends BotModuleHandler {
  private readonly logger = new Logger(SupportRuntime.name);
  /** Registry key of the module. */
  readonly moduleKey = 'support';

  constructor(
    private readonly helpers: EngineHelpersService,
    private readonly supportModel: SupportModel,
    private readonly settings: SystemSettingsService,
    registry: ModuleHandlerRegistry,
  ) {
    super();
    registry.register(this);
  }

  /**
   * Attaches the two-way support relay middleware to the bot.
   */
  register(ctx: ModuleRuntimeContext): void {
    const { bot } = ctx;
    if (!ctx.sandbox && ctx.config.groupReplies === true)
      return registerGroupReplies(
        bot,
        ctx.botId,
        ctx.config,
        this.supportModel,
        this.helpers,
        this.settings,
        ctx.routes,
      );
    const adminChatId = ctx.sandbox ? 0 : Number(ctx.config.adminChatId ?? 0);
    const welcomeText = String(
      ctx.config.welcomeText ?? 'Your message has been delivered to our support team.',
    );
    const throttleMinutes = Number(ctx.config.autoReplyThrottleMinutes ?? 60);

    // ----- User -> Admin relay -------------------------------------------------
    bot.on('message', async (update, next) => {
      let handled = false;
      try {
        if (update.chat?.type !== 'private') {
          await next();
          return;
        }
        if ((update.msg as { business_connection_id?: string }).business_connection_id) {
          await next();
          return;
        }
        if (update.msg.text?.startsWith('/')) {
          await next();
          return;
        }
        if (!update.from) {
          await next();
          return;
        }

        const content = messageContent(update.msg);
        if (!update.msg.text && content.mediaType === 'text') return next();
        handled = true;
        const telegramId = update.from.id;
        if (
          !ctx.sandbox &&
          (await this.supportModel.hasIncoming(ctx.botId, telegramId, update.msg.message_id))
        )
          return;
        let topicId: number | null = null;
        if (adminChatId) {
          topicId = await this.supportModel
            .ensureTopic(
              bot,
              ctx.botId,
              adminChatId,
              telegramId,
              update.from.first_name,
              update.from.username ?? null,
            )
            .catch(() => null);
        }

        let staffMessageId: number | undefined;
        if (adminChatId) {
          const options = { message_thread_id: topicId ?? undefined };
          const copy = await update
            .copyMessage(adminChatId, options)
            .catch(() =>
              bot.api
                .sendMessage(
                  adminChatId,
                  '#' + telegramId + ' ' + (content.messageText ?? '[' + content.mediaType + ']'),
                  options,
                )
                .catch(() => undefined),
            );
          staffMessageId = copy?.message_id;
        }
        await this.supportModel.createMessage(
          {
            botId: ctx.botId,
            telegramId,
            userMessageId: update.msg.message_id,
            adminChatId: adminChatId || null,
            forumTopicId: topicId,
            direction: 'in',
            senderName: [update.from.first_name, update.from.last_name].filter(Boolean).join(' '),
            ...content,
          },
          staffMessageId
            ? async (tx, messageId) => {
                await tx.supportReply.create({
                  data: {
                    botId: ctx.botId,
                    adminChatId: BigInt(adminChatId),
                    adminMessageId: staffMessageId!,
                    messageId,
                  },
                });
              }
            : undefined,
        );

        // Throttled receipt auto-reply (always responds in sandbox mode).
        const lastKey = `support_last_auto_${telegramId}`;
        const last = this.settings.getBotSetting(ctx.botId, lastKey);
        const expired =
          Boolean(ctx.sandbox) ||
          !last ||
          Date.now() - new Date(last).getTime() > throttleMinutes * 60_000;
        if (expired && welcomeText.trim()) {
          await bot.api.sendMessage(telegramId, welcomeText).catch(() => undefined);
          if (!ctx.sandbox) {
            await this.settings.setBotSetting(ctx.botId, lastKey, new Date().toISOString());
          }
        }
      } catch (err) {
        this.logger.warn(
          `Support user->admin relay error for bot ${ctx.botId}: ${err instanceof Error ? err.message : String(err)}`,
        );
        if (!handled) {
          await next();
        }
      }
    });

    if (!adminChatId) return;

    // ----- Admin -> User relay -------------------------------------------------
    bot.on('message', async (update, next) => {
      let handled = false;
      try {
        if (update.chat?.id !== adminChatId) {
          await next();
          return;
        }
        if (!update.msg.is_topic_message) {
          await next();
          return;
        }
        if (!update.from || update.from.id === bot.botInfo?.id) {
          await next();
          return;
        }

        const threadId = update.msg.message_thread_id;
        if (!threadId) {
          await next();
          return;
        }
        const mapping = await this.supportModel.findTopicUser(ctx.botId, adminChatId, threadId);
        if (!mapping) {
          await next();
          return;
        }
        const telegramId = Number(mapping);
        handled = true;

        const commandText = update.msg.text?.trim() ?? '';
        if (commandText.startsWith('/ban')) {
          const targetUser = await this.helpers.getUser(ctx.botId, telegramId);
          await this.helpers.blockUser(
            ctx.botId,
            {
              id: telegramId,
              username: targetUser?.username ?? undefined,
              first_name: targetUser?.first_name ?? 'User',
            } as any,
            `Support ban by admin ${update.from.id}`,
          );
          await update.reply('User banned from contacting the bot.');
          return;
        }
        if (commandText.startsWith('/unban')) {
          await this.helpers.unblockUser(ctx.botId, telegramId);
          await update.reply('User ban lifted.');
          return;
        }
        if (commandText.startsWith('/info')) {
          const user = await this.helpers.getUser(ctx.botId, telegramId);
          await update.reply(
            user
              ? `Id: ${user.telegram_id}\nName: ${user.first_name ?? '-'}\nUsername: ${user.username ?? '-'}\nLanguage: ${user.language_code ?? '-'}\nPoints: ${user.points}\nFirst seen: ${user.first_seen_at ?? '-'}`
              : 'No profile recorded.',
          );
          return;
        }
        if (commandText.startsWith('/')) return;

        const ref = update.msg.reply_to_message?.message_id;
        const replyTo = ref
          ? await this.supportModel.staffReplyId(ctx.botId, adminChatId, ref, telegramId)
          : undefined;
        const sent = await update.copyMessage(telegramId, {
          reply_parameters: replyTo
            ? { message_id: replyTo, allow_sending_without_reply: true }
            : undefined,
        });
        const content = messageContent(update.msg);
        await this.supportModel.createMessage(
          {
            botId: ctx.botId,
            telegramId,
            userMessageId: sent.message_id,
            adminChatId,
            forumTopicId: threadId,
            direction: 'out',
            senderName: update.from.first_name,
            ...content,
            telegram: { ...content.telegram, replyTo },
          },
          async (tx, messageId) => {
            await tx.supportReply.create({
              data: {
                botId: ctx.botId,
                adminChatId: BigInt(adminChatId),
                adminMessageId: update.msg.message_id,
                messageId,
                operatorId: BigInt(update.from.id),
              },
            });
          },
        );
      } catch (err) {
        this.logger.warn(
          `Support admin->user relay error for bot ${ctx.botId}: ${err instanceof Error ? err.message : String(err)}`,
        );
        if (!handled) {
          await next();
        }
      }
    });
  }
}
