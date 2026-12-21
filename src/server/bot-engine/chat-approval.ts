import type { Bot } from 'grammy';
import type { ChatConnectionModel } from '../modules/connections/chat-connection.model';

export class ChatNotApprovedError extends Error {
  constructor() {
    super('Chat is not approved or is disabled');
  }
}

/** Run before payment, audience, group restrictions and feature middleware. */
export function attachChatApproval(bot: Bot, botId: string, connections: ChatConnectionModel) {
  bot.use(async (ctx, next) => {
    const chat = ctx.chat;
    if (!chat || chat.type === 'private') return next();
    const membership = ctx.myChatMember?.new_chat_member;
    const approved = await connections.observeChat({
      botId,
      chatId: String(chat.id),
      title: chat.title || String(chat.id),
      type: chat.type,
      username: 'username' in chat ? chat.username : undefined,
      member:
        membership === undefined
          ? undefined
          : membership.status === 'restricted'
            ? membership.is_member
            : membership.status !== 'left' && membership.status !== 'kicked',
    });
    if (approved) await next();
  });

  // Schedulers, webhooks and delayed actions have no incoming update. Check
  // the destination again at dispatch, including on each Telegram retry.
  bot.api.config.use(async (prev, method, payload, signal) => {
    if (method.startsWith('get')) return prev(method, payload, signal);
    const fields = payload as Record<string, unknown>;
    let checked = payload;
    for (const field of ['chat_id', 'from_chat_id']) {
      const target = fields[field];
      if (target == null || /^\d+$/.test(String(target))) continue;
      // Resolve aliases before checking and send to that exact numeric ID.
      const id = /^-\d+$/.test(String(target))
        ? String(target)
        : String((await bot.api.getChat(String(target), signal)).id);
      const connection = await connections.findConnectionByChatId(botId, id);
      if (connection?.isActive !== 1) throw new ChatNotApprovedError();
      if (String(target) !== id) checked = { ...checked, [field]: id };
    }
    return prev(method, checked, signal);
  });
}
