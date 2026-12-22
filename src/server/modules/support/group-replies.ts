import { messageContent } from './support-content';
import type { Bot } from 'grammy';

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
) {
  const admin = Number(c.adminChatId);
  if (!Number.isSafeInteger(admin) || admin >= 0) return;
  const lookup = (mid: number) => model.replyTarget(id, admin, mid);
  bot.on('message', async (ctx, next) => {
    const m = ctx.msg;
    const from = ctx.from;
    if (!from || from.is_bot || m.business_connection_id) return next();
    const tr = c.replyLanguage === 'tr';
    const staff = ctx.chat.id === admin;
    if (!staff && ctx.chat.type !== 'private') return next();
    const cmd = m.text?.trim().toLowerCase();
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
    const save = async (mids: number[], delivered?: number) =>
      withDbRetry(
        () =>
          model.createMessage(
            {
              botId: id,
              telegramId: uid,
              adminChatId: admin,
              userMessageId: staff ? delivered : m.message_id,
              telegram: { ...content.telegram, replyTo },
              direction: staff ? 'out' : 'in',
              senderName: name,
              messageText: content.messageText,
              mediaType: kind,
            },
            async (tx, key) => {
              for (const mid of mids)
                await tx.$executeRaw`INSERT INTO support_replies(bot_id,admin_chat_id,admin_message_id,message_id,operator_id)
   VALUES(${id},${BigInt(admin)},${mid},${key},${staff ? BigInt(from.id) : null})`;
            },
          ),
        'registerGroupReplies',
      );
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
        await save([m.message_id], sent.message_id);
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
    const refs: number[] = [];
    try {
      refs.push((await bot.api.sendMessage(admin, intro)).message_id);
      if (copy) {
        try {
          refs.push((await ctx.copyMessage(admin)).message_id);
        } catch (error) {
          // The staff card was already delivered. Keep that card replyable.
          await save(refs);
          throw error;
        }
      }
      await save(refs);
    } catch {
      await ctx
        .reply(
          tr ? '⚠️ Mesajınızın iletildiğini doğrulayamadık.' : 'Delivery could not be confirmed.',
        )
        .catch(() => undefined);
      console.warn('Group support delivery or persistence uncertain', id);
      return;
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
