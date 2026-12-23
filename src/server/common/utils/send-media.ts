import { mediaKinds } from './media-kinds';
import type { Bot, InputFile } from 'grammy';
import type {
  Message,
  ParseMode,
  ReplyParameters,
  InlineKeyboardMarkup,
  ReplyKeyboardMarkup,
  ReplyKeyboardRemove,
  ForceReply,
} from 'grammy/types';
export type MediaInput = { kind: (typeof mediaKinds)[number]; input: string | InputFile };
interface DeliveryOptions {
  message_thread_id?: number;
  direct_messages_topic_id?: number;
  disable_notification?: boolean;
  protect_content?: boolean;
  message_effect_id?: string;
  reply_parameters?: ReplyParameters;
  reply_markup?: InlineKeyboardMarkup | ReplyKeyboardMarkup | ReplyKeyboardRemove | ForceReply;
}
export async function sendMedia(
  api: Bot['api'],
  id: number,
  files: MediaInput[],
  text: string,
  options: DeliveryOptions,
  spoiler?: boolean,
  above?: boolean,
  parse_mode?: ParseMode,
): Promise<Message | Message[]> {
  const { reply_markup: _markup, ...common } = options;
  const { input, kind } = files[0];
  const caption = { ...options, parse_mode, caption: text || undefined };
  const visual = { ...caption, show_caption_above_media: above, has_spoiler: spoiler };
  if (kind === 'live_photo') return api.sendLivePhoto(id, input, files[1].input, visual);
  if (files.length > 1) {
    const items = files.map((file, i) => ({
      media: file.input,
      parse_mode: i === 0 ? parse_mode : undefined,
      caption: i === 0 && text ? text : undefined,
    }));
    if (kind === 'audio')
      return api.sendMediaGroup(
        id,
        items.map((item) => ({ ...item, type: 'audio' as const })),
        common,
      );
    if (kind === 'document')
      return api.sendMediaGroup(
        id,
        items.map((item) => ({ ...item, type: 'document' as const })),
        common,
      );
    return api.sendMediaGroup(
      id,
      items.map((item, i) => ({
        ...item,
        type: files[i].kind === 'photo' ? ('photo' as const) : ('video' as const),
        has_spoiler: spoiler,
        show_caption_above_media: i === 0 ? above : undefined,
      })),
      common,
    );
  }
  switch (kind) {
    case 'photo':
      return api.sendPhoto(id, input, visual);
    case 'video':
      return api.sendVideo(id, input, { ...visual, supports_streaming: true });
    case 'animation':
      return api.sendAnimation(id, input, visual);
    case 'document':
      return api.sendDocument(id, input, { ...caption, disable_content_type_detection: true });
    case 'audio':
      return api.sendAudio(id, input, caption);
    case 'voice':
      return api.sendVoice(id, input, caption);
    case 'video_note':
      return api.sendVideoNote(id, input, options);
    case 'sticker':
      return api.sendSticker(id, input, options);
  }
}
