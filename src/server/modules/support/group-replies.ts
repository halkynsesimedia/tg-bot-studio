import { messageContent } from './support-content';
import type { Bot, Composer, Context } from 'grammy';
import { staffGroupId } from '../../bot-engine/restricted-support';
import { ChatNotApprovedError } from '../../bot-engine/chat-approval';
import type { TelegramDetails } from './support-content';

import type { EngineHelpersService } from '../../bot-engine/engine-helpers.service';
import type { SupportModel } from './support.model';
import type { SystemSettingsService } from '../../database/system-settings.service';
import { escapeHtml } from '../../common/utils/telegram-text.util';
import { withDbRetry } from '../../database/db-retry';

type Config = Record<string, unknown>;
// The configured private staff group is the trust boundary.
// Never infer a destination from forwarded text, an unscoped message id or a topic id.
export function registerGroupReplies(
  bot: Bot,
  id: string,
  c: Config,
  model: SupportModel,
  h: EngineHelpersService,
  settings: SystemSettingsService,
  routes: Composer<Context> = bot,
) {
  const admin = staffGroupId(c.adminChatId) ?? 0;
  if (!admin) console.warn('Support staff group missing', id);
  const lookup = (mid: number) => model.replyTarget(id, admin, mid);
  routes.on('message', async (ctx, next) => {
    const m = ctx.msg;
    const from = ctx.from;
    const staff = ctx.chat.id === admin;
    const anonymous = staff && m.sender_chat?.id === admin && !m.is_automatic_forward;
    if (!from || m.business_connection_id || (!anonymous && (from.is_bot || m.sender_chat)))
      return next();
    const tr = c.replyLanguage === 'tr';
    if (!staff && ctx.chat.type !== 'private') return next();
    const cmd = m.text?.trim().toLowerCase();
    // Anonymous staff may answer a mapped ticket, but cannot run operator commands.
    if (anonymous && cmd?.startsWith('/')) return;
    if (staff && (cmd === '/id' || cmd === '/chatid')) {
      await ctx.reply('Chat ID: ' + admin);
      return;
    }
    const ref = m.reply_to_message?.message_id;
    if (staff && !ref) return next();
    const uid = staff ? await lookup(ref!) : from.id;
    if (!uid) return next();
    const content = messageContent(m);
    const kind = content.mediaType;
    const replyTo = staff
      ? await model.staffReplyId(id, admin, ref!, uid)
      : content.telegram.replyTo;
    const reply_parameters = replyTo
      ? { message_id: replyTo, allow_sending_without_reply: true }
      : undefined;
    if (!m.text && kind === 'text') return next();
    const name = [from.first_name, from.last_name].filter(Boolean).join(' ');
    const body = m.text ?? m.caption ?? '[' + kind + ']';
    const base = {
      botId: id,
      telegramId: uid,
      adminChatId: admin || null,
      senderName: name,
      messageText: content.messageText,
      mediaType: kind,
    };
    if (staff) {
      if (cmd?.startsWith('/')) {
        const u = await h.getUser(id, uid);
        if (cmd === '/ban' || cmd === '/engelle') {
          await h.blockUser(
            id,
            {
              id: uid,
              first_name: u?.first_name ?? (tr ? 'Kullanıcı' : 'User'),
              username: u?.username ?? undefined,
              is_bot: false,
            },
            tr ? 'Destek grubundan engellendi' : 'Blocked by support staff',
          );
          await ctx.reply((tr ? '🚫 Engellendi. ' : '🚫 Blocked. ') + uid);
        } else if (cmd === '/unban' || cmd === '/engelkaldir') {
          await h.unblockUser(id, uid);
          await ctx.reply((tr ? '✅ Engel kaldırıldı. ' : '✅ Unblocked. ') + uid);
        } else if (cmd === '/info' || cmd === '/bilgi') {
          await ctx.reply(
            [
              'ID: ' + uid,
              [u?.first_name, u?.last_name].filter(Boolean).join(' '),
              u?.username ? '@' + u.username : '',
              (tr ? 'İlk: ' : 'First: ') + u?.first_seen_at,
              (tr ? 'Son: ' : 'Last: ') + u?.last_seen_at,
              (await h.isBlocked(id, uid)) ? (tr ? 'Engelli' : 'Blocked') : tr ? 'Aktif' : 'Active',
            ].join('\n'),
          );
        }
        return;
      }
      if (await lookup(m.message_id)) return;
      try {
        const sent =
          kind === 'text' && body.length < 4000
            ? await bot.api.sendMessage(
                uid,
                (tr ? '👨‍💼 <b>Destek Ekibi:</b>\n\n' : '<b>Support team</b>\n\n') + escapeHtml(body),
                { parse_mode: 'HTML', reply_parameters },
              )
            : await ctx.copyMessage(uid, { reply_parameters });
        await withDbRetry(
          () =>
            model.createMessage(
              {
                ...base,
                direction: 'out',
                userMessageId: sent.message_id,
                telegram: { ...content.telegram, replyTo },
              },
              async (tx, messageId) => {
                await tx.supportReply.create({
                  data: {
                    botId: id,
                    adminChatId: BigInt(admin),
                    adminMessageId: m.message_id,
                    messageId,
                    operatorId: anonymous ? null : BigInt(from.id),
                  },
                });
              },
            ),
          'support staff reply',
        );
        await ctx.react('👍').catch(() => undefined);
      } catch {
        await ctx.reply(
          tr
            ? 'Teslimat veya kayıt doğrulanamadı. Yeniden göndermeden önce kontrol edin.'
            : 'Delivery or logging uncertain. Check before retrying.',
        );
      }
      return;
    }
    if (m.text?.startsWith('/')) return next();
    if (await model.hasIncoming(id, uid, m.message_id)) return;
    const copy = kind !== 'text' || body.length > 3500;
    const intro =
      (tr ? '📩 Yeni Destek Mesajı\n👤 ' : '📩 Support request\n👤 ') +
      name +
      (from.username ? ' (@' + from.username + ')' : '') +
      '\n🆔 ' +
      uid +
      '\n\n' +
      (copy ? '[' + kind + ']' : body) +
      (tr ? '\n\n👉 Yanıtlamak için bu mesaja yanıt verin.' : '\n\nReply to this message.');
    let saved: string | undefined;
    let stage: NonNullable<TelegramDetails['relay']> = 'unconfirmed';
    try {
      const row = await withDbRetry(
        () =>
          model.createMessage({
            ...base,
            direction: 'in',
            userMessageId: m.message_id,
            telegram: { ...content.telegram, relay: admin ? 'pending' : 'unavailable' },
          }),
        'support inbox',
      );
      saved = row.id;
      if (admin) {
        const card = await bot.api.sendMessage(admin, intro);
        stage = 'mapping';
        await model.recordRelay(id, saved, admin, copy ? 'pending' : undefined, card.message_id);
        if (copy) {
          stage = 'attachment';
          const media = await ctx.copyMessage(admin);
          stage = 'mapping';
          await model.recordRelay(id, saved, admin, undefined, media.message_id);
        }
      }
    } catch (error) {
      if (stage === 'unconfirmed' && error instanceof ChatNotApprovedError) stage = 'unavailable';
      console.warn('Support relay failed', id, saved ? stage : 'inbox');
      if (!saved) {
        await ctx
          .reply(
            tr
              ? 'Mesajınız kaydedilemedi. Lütfen tekrar deneyin.'
              : 'Your message could not be saved. Please try again.',
          )
          .catch(() => undefined);
        return;
      }
      await model
        .recordRelay(id, saved, admin, stage)
        .catch(() => console.warn('Support relay status unavailable', id));
    }
    const key = 'support_last_auto_' + uid;
    const last = Date.parse(settings.getBotSetting(id, key) ?? '');
    const receipt = String(c.welcomeText ?? '');
    if (
      receipt.trim() &&
      (!Number.isFinite(last) ||
        Date.now() - last >= Number(c.autoReplyThrottleMinutes ?? 30) * 60000)
    ) {
      await ctx.reply(receipt);
      await settings.setBotSetting(id, key, new Date().toISOString());
    }
  });
}
