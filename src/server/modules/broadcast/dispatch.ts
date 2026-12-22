import type { Bot } from 'grammy';
import type {
  InlineKeyboardMarkup,
  ReplyKeyboardMarkup,
  ReplyKeyboardRemove,
  ForceReply,
} from 'grammy/types';
import { sendMedia, type MediaInput } from '../../common/utils/send-media';
import { escapeHtml } from '../../common/utils/telegram-text.util';
import type { Content, Buttons } from './announcement';
import { keyboardRows } from './announcement';
import type { AudienceUser } from './broadcast.model';

function personalize(message: string, user: AudienceUser, format: Content['format']) {
  const html = format === 'HTML' || format === 'richHTML';
  const encode = (text: string) =>
    html
      ? escapeHtml(text)
      : format === 'plain'
        ? text
        : text.replace(/[\\_*[\]()~`>#+\-=|{}.!]/g, '\\$&');
  const name = encode(user.first_name || String(user.telegram_id));
  const mention = user.username
    ? '@' + encode(user.username)
    : html
      ? '<a href="tg://user?id=' + user.telegram_id + '">' + name + '</a>'
      : name;
  const values: Record<string, string> = {
    first_name: encode(user.first_name ?? ''),
    last_name: encode(user.last_name ?? ''),
    username: encode(user.username ?? ''),
    user_id: String(user.telegram_id),
    mention,
  };
  return message.replace(
    /\{(first_name|last_name|username|user_id|mention)\}/g,
    (_, key: string) => values[key],
  );
}

export async function markupFor(
  c: Content,
  buttons: Buttons,
  track?: (url: string, index: number) => Promise<string>,
): Promise<
  InlineKeyboardMarkup | ReplyKeyboardMarkup | ReplyKeyboardRemove | ForceReply | undefined
> {
  if (c.keyboard === 'remove') return { remove_keyboard: true };
  if (c.keyboard === 'force') return { force_reply: true };
  if (c.keyboard === 'custom')
    return { keyboard: c.keys!.map((row) => row.map((text) => ({ text }))), resize_keyboard: true };
  if (!buttons.length) return;
  const rows = keyboardRows(buttons);
  let index = 0;
  for (const row of rows)
    for (const b of row) {
      if (track && b.url && /^https?:\/\//i.test(b.url)) b.url = await track(b.url, index);
      index++;
    }
  // The contract enforces exactly one action per button.
  return { inline_keyboard: rows } as InlineKeyboardMarkup;
}

type DeliveryRoute = {
  message_thread_id?: number;
  direct_messages_topic_id?: number;
  reply_parameters?: import('grammy/types').ReplyParameters;
  live_period?: number;
};
export async function dispatch(
  bot: Bot,
  user: AudienceUser,
  template: string,
  c: Content,
  files: MediaInput[],
  reply_markup: Awaited<ReturnType<typeof markupFor>>,
  route: DeliveryRoute = {},
) {
  return deliverContent(
    bot.api,
    user.telegram_id,
    personalize(template, user, c.format),
    c,
    files,
    reply_markup,
    route,
  );
}

// Receives rendered text. A greeting targets the group but mentions the member.
export async function deliverContent(
  api: Bot['api'],
  id: number,
  text: string,
  c: Content,
  files: MediaInput[],
  reply_markup: Awaited<ReturnType<typeof markupFor>>,
  route: DeliveryRoute = {},
) {
  const parse_mode = c.format === 'HTML' || c.format === 'MarkdownV2' ? c.format : undefined;
  const common = {
    ...route,
    disable_notification: c.silent,
    protect_content: c.protect,
    message_effect_id: c.effect,
  };
  const options = { ...common, reply_markup };
  const caption = {
    ...options,
    caption: text || undefined,
    parse_mode,
    show_caption_above_media: c.above,
  };
  const x = c.extra;
  if (x)
    switch (x.kind) {
      case 'location':
        return api.sendLocation(id, x.latitude, x.longitude, options);
      case 'venue':
        return api.sendVenue(id, x.latitude, x.longitude, x.title, x.address, options);
      case 'contact':
        return api.sendContact(id, x.phone, x.name, {
          ...options,
          last_name: x.lastName,
          vcard: x.vcard,
        });
      case 'dice':
        return api.sendDice(id, x.emoji, options);
      case 'poll':
        return api.sendPoll(id, x.question, x.options, {
          ...options,
          type: x.correct ? 'quiz' : 'regular',
          correct_option_ids: x.correct,
          allows_multiple_answers: x.multiple,
          is_anonymous: x.anonymous,
          shuffle_options: x.shuffle,
          hide_results_until_closes: x.hideResults,
          explanation: x.explanation,
          open_period: x.duration,
        });
      case 'game':
        return api.sendGame(id, x.game, common);
      case 'forward':
        return api.forwardMessage(id, x.source, x.messageId, common);
      case 'copy':
        return api.copyMessage(id, x.source, x.messageId, caption);
      case 'widget':
        return api.sendWidget(id, x.html, caption);
      case 'sharedWidget':
        return api.sendSharedWidget(id, x.widgetId, caption);
    }
  if (c.stars)
    return api.sendPaidMedia(
      id,
      c.stars,
      files.map((f) => ({
        type: f.kind === 'photo' ? ('photo' as const) : ('video' as const),
        media: f.input,
      })),
      caption,
    );
  if (files.length) return sendMedia(api, id, files, text, options, c.spoiler, c.above, parse_mode);
  if (c.format === 'richHTML' || c.format === 'richMarkdown')
    return api.sendRichMessage(
      id,
      c.format === 'richHTML' ? { html: text } : { markdown: text },
      options,
    );
  return api.sendMessage(id, text, {
    ...options,
    parse_mode,
    link_preview_options: c.preview
      ? {
          is_disabled: c.preview === 'off',
          show_above_text: c.preview === 'above',
          prefer_small_media: c.preview === 'small',
          prefer_large_media: c.preview === 'large',
        }
      : undefined,
  });
}
