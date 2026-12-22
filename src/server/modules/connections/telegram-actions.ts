import type { Bot } from 'grammy';
import type { ReactionTypeEmoji, ChatMember } from 'grammy/types';
import type { PrismaService } from '../../database/prisma.service';
import type { UploadsService } from '../../uploads/uploads.service';
import { markupFor } from '../broadcast/dispatch';
import { contentSchema, keyboardSchema } from '../broadcast/announcement';
import {
  adminRights,
  permissions,
  type ChatInfo,
  type Action,
  type Values,
} from './telegram-contract';
import { invalid, json, resolveFile } from './telegram-send';
import { forget } from './telegram-recent';

export function flags(source: object) {
  return Object.entries(source)
    .filter(([k, v]) => k.startsWith('can_') && v === true)
    .map(([k]) => k.slice(4));
}
function member(m: ChatMember) {
  return {
    name: [m.user.first_name, m.user.last_name].filter(Boolean).join(' '),
    user: m.user.id,
    role: m.status,
    rights: flags(m),
    tag: 'custom_title' in m ? m.custom_title : 'tag' in m ? m.tag : undefined,
  };
}
function choices(keys: readonly string[], selected?: string) {
  const values = selected?.split(',');
  return Object.fromEntries(keys.map((k) => ['can_' + k, !!values?.includes(k)]));
}
export async function runAction(
  bot: Bot,
  botId: string,
  c: ChatInfo,
  a: Exclude<Action, 'send'>,
  v: Values,
  db: PrismaService,
  uploads: UploadsService,
) {
  const api = bot.api,
    id = c.id,
    m = Number(v.message),
    u = Number(v.user),
    topic = Number(v.thread);
  const until = v.minutes ? Math.floor(Date.now() / 1000) + Number(v.minutes) * 60 : undefined;
  const link = {
    name: v.name,
    expire_date: until,
    member_limit: v.limit ? Number(v.limit) : undefined,
    creates_join_request: v.approval === 'yes',
  };
  const ids =
    v.ids
      ?.trim()
      .split(/[,\s]+/)
      .map(Number) ?? [];
  const delivery = {
    ...(v.destination &&
      (c.direct
        ? { direct_messages_topic_id: Number(v.destination) }
        : { message_thread_id: Number(v.destination) })),
    disable_notification: v.silent === 'yes',
    protect_content: v.protect === 'yes',
  };
  const parse_mode = v.format === 'HTML' || v.format === 'MarkdownV2' ? v.format : undefined;
  const buttons = keyboardSchema.safeParse(v.buttons?.trim() ? json(v.buttons) : []);
  if (!buttons.success || (c.type !== 'private' && buttons.data.flat().some((b) => b.web_app)))
    invalid();
  const markup = await markupFor(contentSchema.parse({}), buttons.data);
  const reply_markup = markup && 'inline_keyboard' in markup ? markup : undefined;
  const edit = { parse_mode, reply_markup, caption: v.caption };
  switch (a) {
    case 'editText':
      return api.editMessageText(id, m, v.text!, { parse_mode, reply_markup });
    case 'editCaption':
      return api.editMessageCaption(id, m, edit);
    case 'editButtons':
      return api.editMessageReplyMarkup(id, m, { reply_markup });
    case 'editMedia': {
      const file = contentSchema.safeParse({ files: [json(v.media!)] });
      if (!file.success) invalid();
      const { kind, input } = await resolveFile(uploads, botId, file.data.files[0], db);
      if (
        kind !== 'photo' &&
        kind !== 'video' &&
        kind !== 'animation' &&
        kind !== 'audio' &&
        kind !== 'document'
      )
        invalid();
      return api.editMessageMedia(
        id,
        m,
        { type: kind, media: input, caption: v.caption, parse_mode },
        { reply_markup },
      );
    }
    case 'pin':
      return api.pinChatMessage(id, m, { disable_notification: delivery.disable_notification });
    case 'unpin':
      return api.unpinChatMessage(id, m);
    case 'unpinAll':
      return api.unpinAllChatMessages(id);
    case 'deleteMessages': {
      const ok =
        ids.length === 1 ? await api.deleteMessage(id, ids[0]) : await api.deleteMessages(id, ids);
      forget(bot, id, ids);
      return ok;
    }
    case 'react':
      return api.setMessageReaction(
        id,
        m,
        !v.reaction
          ? []
          : /^\d+$/.test(v.reaction)
            ? [{ type: 'custom_emoji', custom_emoji_id: v.reaction }]
            : [{ type: 'emoji', emoji: v.reaction as ReactionTypeEmoji['emoji'] }],
        { is_big: v.big === 'yes' },
      );
    case 'removeReaction':
      return api.deleteMessageReactionUser(id, m, u);
    case 'removeSenderReaction':
      return api.deleteMessageReactionChat(id, m, Number(v.sender));
    case 'stopPoll':
      return api.stopPoll(id, m);
    case 'moveLocation':
      return api.editMessageLiveLocation(id, m, Number(v.latitude), Number(v.longitude));
    case 'stopLocation':
      return api.stopMessageLiveLocation(id, m);
    case 'approvePost':
      return api.approveSuggestedPost(id, m);
    case 'declinePost':
      return api.declineSuggestedPost(id, m, { comment: v.comment });
    case 'copyMany':
    case 'forwardMany': {
      const source = await db.chatConnection.findFirst({
        where: { botId, chatId: v.source!, isActive: 1 },
      });
      if (!source) invalid();
      const results =
        a === 'copyMany'
          ? await api.copyMessages(id, source.chatId, ids, delivery)
          : await api.forwardMessages(id, source.chatId, ids, delivery);
      return { ids: results.map((r) => r.message_id) };
    }
    case 'rename':
      return api.setChatTitle(id, v.title!.trim());
    case 'describe':
      return api.setChatDescription(id, v.description ?? '');
    case 'photo': {
      const file = await uploads.requireComplete(v.photo!);
      if (
        file.purpose !== 'attachment' ||
        (file.libraryBotId && file.libraryBotId !== botId) ||
        !file.mime?.startsWith('image/') ||
        file.size > 10_000_000
      )
        invalid();
      return api.setChatPhoto(id, uploads.inputFile(file));
    }
    case 'removePhoto':
      return api.deleteChatPhoto(id);
    case 'stickers':
      return api.setChatStickerSet(id, v.stickers!);
    case 'removeStickers':
      return api.deleteChatStickerSet(id);
    case 'permissions':
      return api.setChatPermissions(id, choices(permissions, v.rights), {
        use_independent_chat_permissions: true,
      });
    case 'leave': {
      await api.leaveChat(id);
      await db.chatConnection.updateMany({
        where: { botId, chatId: String(id) },
        data: { isActive: 0 },
      });
      return true;
    }
    case 'administrators':
      return { members: (await api.getChatAdministrators(id, { return_bots: true })).map(member) };
    case 'inspect':
      return { members: [member(await api.getChatMember(id, u))] };
    case 'approve':
      return api.approveChatJoinRequest(id, u);
    case 'decline':
      return api.declineChatJoinRequest(id, u);
    case 'ban':
      return api.banChatMember(id, u, { until_date: until, revoke_messages: v.revoke === 'yes' });
    case 'unban':
      return api.unbanChatMember(id, u, { only_if_banned: true });
    case 'restrict':
    case 'restore':
      return api.restrictChatMember(
        id,
        u,
        choices(permissions, a === 'restore' ? permissions.join(',') : v.rights),
        { until_date: until, use_independent_chat_permissions: true },
      );
    case 'tag':
      return api.setChatMemberTag(id, u, v.tag ?? '');
    case 'adminTitle':
      return api.setChatAdministratorCustomTitle(id, u, v.tag ?? '');
    case 'promote':
    case 'demote':
      return api.promoteChatMember(id, u, choices(adminRights(c.type === 'channel'), v.grants));
    case 'banSender':
      return api.banChatSenderChat(id, Number(v.sender));
    case 'unbanSender':
      return api.unbanChatSenderChat(id, Number(v.sender));
    case 'createInvite':
      return api.createChatInviteLink(id, link);
    case 'editInvite':
      return api.editChatInviteLink(id, v.invite!, link);
    case 'replaceInvite':
      return { invite_link: await api.exportChatInviteLink(id) };
    case 'revokeInvite':
      return api.revokeChatInviteLink(id, v.invite!);
    case 'subscription':
      return api.createChatSubscriptionInviteLink(id, 2592000, Number(v.stars), { name: v.name });
    case 'editSubscription':
      return api.editChatSubscriptionInviteLink(id, v.invite!, { name: v.name });
    case 'createTopic':
      return api.createForumTopic(id, v.title!, { icon_custom_emoji_id: v.icon || undefined });
    case 'editTopic':
      return api.editForumTopic(id, topic, {
        name: v.title,
        icon_custom_emoji_id: v.icon || undefined,
      });
    case 'closeTopic':
      return api.closeForumTopic(id, topic);
    case 'openTopic':
      return api.reopenForumTopic(id, topic);
    case 'clearTopic':
      return api.unpinAllForumTopicMessages(id, topic);
    case 'deleteTopic':
      return api.deleteForumTopic(id, topic);
    case 'editGeneral':
      return api.editGeneralForumTopic(id, v.title!);
    case 'closeGeneral':
      return api.closeGeneralForumTopic(id);
    case 'openGeneral':
      return api.reopenGeneralForumTopic(id);
    case 'hideGeneral':
      return api.hideGeneralForumTopic(id);
    case 'showGeneral':
      return api.unhideGeneralForumTopic(id);
    case 'clearGeneral':
      return api.unpinAllGeneralForumTopicMessages(id);
  }
}
