import { Injectable } from '@nestjs/common';
import { GrammyError, type Api } from 'grammy';
import type { ChatFullInfo, ChatMember } from 'grammy/types';
import { createTelegramBot } from '../common/utils/telegram-api.util';
import { PrismaService } from '../database/prisma.service';
import { SystemSettingsService } from '../database/system-settings.service';
import type { Destination } from './contract';
import { DeliveryProblem, appOrigin, type Payload, type Target } from './policy';

export function checkPrivate(chat: ChatFullInfo, topic: number) {
  if (
    chat.type === 'private' ||
    ('is_direct_messages' in chat && chat.is_direct_messages) ||
    ('username' in chat && chat.username) ||
    ('active_usernames' in chat && chat.active_usernames?.length) ||
    ('linked_chat_id' in chat && chat.linked_chat_id) ||
    ('location' in chat && chat.location)
  )
    throw new DeliveryProblem('privacy', 'blocked');
  if (topic && !(chat.type === 'supergroup' && chat.is_forum))
    throw new DeliveryProblem('topicError', 'blocked');
}
export function canPost(chat: ChatFullInfo, m: ChatMember) {
  if (m.status === 'creator') return true;
  if (chat.type === 'channel') return m.status === 'administrator' && !!m.can_post_messages;
  if (m.status === 'administrator') return true;
  if (m.status === 'restricted') return m.is_member && m.can_send_messages;
  return m.status === 'member' && 'permissions' in chat && !!chat.permissions?.can_send_messages;
}
function telegramError(error: unknown, sending: boolean): never {
  if (error instanceof GrammyError) {
    if (error.parameters.retry_after)
      throw new DeliveryProblem('rate', 'retry', error.parameters.retry_after);
    if (error.error_code === 429) throw new DeliveryProblem('rate', 'retry', 60);
    if (error.error_code < 500)
      throw new DeliveryProblem(
        /thread|topic/i.test(error.description) ? 'topicError' : 'permission',
        'blocked',
      );
  }
  throw new DeliveryProblem('network', sending ? 'unknown' : 'retry');
}
@Injectable()
export class TelegramDestinationService {
  constructor(
    private db: PrismaService,
    private settings: SystemSettingsService,
  ) {}
  get operator() {
    return (
      process.env.HEALTH_ALERT_BOT_TOKEN || this.settings.getSetting('health_operator_bot_token')
    );
  }
  async defaultSender() {
    return (
      (await this.db.systemSetting.findUnique({ where: { key: 'notifications_sender' } }))?.value ||
      'operator'
    );
  }
  async verify(d: Destination) {
    const sender = d.sender === 'default' ? await this.defaultSender() : d.sender;
    const bot =
      sender === 'operator'
        ? null
        : await this.db.bot.findFirst({ where: { id: sender, isActive: 1 } });
    const token = sender === 'operator' ? this.operator : bot?.token;
    if (!token) throw new DeliveryProblem('sender', 'blocked');
    const registered = bot ?? (await this.db.bot.findUnique({ where: { token } }));
    if (registered) {
      const link = await this.db.chatConnection.findUnique({
        where: { botId_chatId: { botId: registered.id, chatId: d.chatId } },
      });
      if (!registered.isActive || link?.isActive !== 1)
        throw new DeliveryProblem('connection', 'blocked');
    }
    const api = createTelegramBot(token).api;
    try {
      const signal = AbortSignal.timeout(12000) as unknown as Parameters<Api['getMe']>[0];
      const me = await api.getMe(signal);
      const chat = await api.getChat(d.chatId, signal);
      if (String(chat.id) !== d.chatId) throw new DeliveryProblem('privacy', 'blocked');
      checkPrivate(chat, d.topic);
      const member = await api.getChatMember(chat.id, me.id, signal);
      if (!canPost(chat, member)) throw new DeliveryProblem('permission', 'blocked');
      return {
        api,
        identity: String(me.id),
        name: ('title' in chat && chat.title) || d.chatId,
        username: me.username,
      };
    } catch (e) {
      if (e instanceof DeliveryProblem) throw e;
      return telegramError(e, false);
    }
  }
  async prepare(t: Target, p: Payload) {
    const d = t.telegram!;
    const origin = appOrigin();
    if (!origin) throw new DeliveryProblem('origin', 'blocked');
    const { api, identity } = await this.verify(d);
    if (identity !== d.identity) throw new DeliveryProblem('sender', 'blocked');
    const current = await this.db.notificationTarget.findFirst({
      where: { id: t.id, enabled: true, version: t.version },
    });
    if (!current) throw new DeliveryProblem('changed', 'cancelled');
    return () => this.post(api, d, p, origin);
  }
  async post(api: Api, d: Destination, p: Payload, origin: string) {
    const buttons = [{ text: p.label, url: origin + p.open }];
    if (p.read) buttons.push({ text: p.read, url: origin + p.open + '?action=read' });
    try {
      await api.sendMessage(
        d.chatId,
        p.title + '\n\n' + p.body,
        {
          message_thread_id: d.topic || undefined,
          link_preview_options: { is_disabled: true },
          reply_markup: { inline_keyboard: [buttons] },
        },
        AbortSignal.timeout(15000) as unknown as Parameters<Api['getMe']>[0],
      );
      return 'sent';
    } catch (e) {
      return telegramError(e, true);
    }
  }
}
