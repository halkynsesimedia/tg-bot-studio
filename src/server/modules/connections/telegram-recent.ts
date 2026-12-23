import type { Bot } from 'grammy';
import type { Message } from 'grammy/types';
import type { RecentMessage } from './telegram-contract';

// Only updates seen by this running bot. No extra message archive on disk.
const cache = new WeakMap<Bot, Map<string, RecentMessage>>();
export function observe(bot: Bot, message: Message) {
  const entries = cache.get(bot) ?? new Map<string, RecentMessage>();
  const key = message.chat.id + '/' + message.message_id;
  const kind =
    [
      'photo',
      'video',
      'audio',
      'voice',
      'document',
      'sticker',
      'animation',
      'video_note',
      'location',
      'contact',
      'poll',
      'dice',
      'venue',
      'live_photo',
      'paid_media',
    ].find((k) => k in message) ?? 'text';
  entries.delete(key);
  entries.set(key, {
    id: message.message_id,
    user: message.from?.id,
    author: message.sender_chat?.title ?? message.from?.first_name ?? '',
    thread: message.direct_messages_topic?.topic_id ?? message.message_thread_id,
    date: message.date,
    text: (
      message.text ??
      message.caption ??
      message.poll?.question ??
      message.document?.file_name ??
      ''
    ).slice(0, 300),
    kind,
  });
  if (entries.size > 1000) entries.delete(entries.keys().next().value!);
  cache.set(bot, entries);
}
export function recent(bot: Bot, id: number) {
  return [...(cache.get(bot) ?? [])]
    .filter(([key]) => key.startsWith(id + '/'))
    .map(([, v]) => v)
    .reverse()
    .slice(0, 40);
}
export function forget(bot: Bot, id: number, ids: number[]) {
  for (const n of ids) cache.get(bot)?.delete(id + '/' + n);
}
const requests = new WeakMap<Bot, Map<string, { name: string; user: number; date: number }>>();
export function recentRequests(bot: Bot, id: number) {
  return [...(requests.get(bot) ?? [])]
    .filter(([key]) => key.startsWith(id + '/'))
    .map(([, r]) => r)
    .reverse()
    .slice(0, 40);
}
export function watchMessages(
  bot: Bot,
  onJoinRequest?: (chatId: string, title: string) => Promise<void>,
) {
  const pending = new Map<string, { name: string; user: number; date: number }>();
  requests.set(bot, pending);

  bot.use(async (ctx, next) => {
    const m = ctx.message ?? ctx.channelPost ?? ctx.editedMessage ?? ctx.editedChannelPost;
    if (m) observe(bot, m);
    const join = ctx.chatJoinRequest;
    if (join) {
      const key = join.chat.id + '/' + join.from.id;
      pending.delete(key);
      pending.set(key, { name: join.from.first_name, user: join.from.id, date: join.date });
      await onJoinRequest?.(String(join.chat.id), join.chat.title);
      if (pending.size > 500) pending.delete(pending.keys().next().value!);
    }
    if (ctx.chatMember)
      pending.delete(ctx.chatMember.chat.id + '/' + ctx.chatMember.new_chat_member.user.id);

    await next();
  });
  bot.api.config.use(async (prev, method, payload, signal) => {
    const response = await prev(method, payload, signal);
    if (
      response.ok &&
      (method.startsWith('send') || method.startsWith('edit') || method.startsWith('forward'))
    ) {
      for (const m of Array.isArray(response.result) ? response.result : [response.result])
        if (m && typeof m === 'object' && 'chat' in m && 'message_id' in m)
          observe(bot, m as Message);
    }
    if (
      response.ok &&
      (method === 'approveChatJoinRequest' || method === 'declineChatJoinRequest') &&
      'chat_id' in payload &&
      'user_id' in payload
    )
      pending.delete(payload.chat_id + '/' + payload.user_id);
    return response;
  });
}
