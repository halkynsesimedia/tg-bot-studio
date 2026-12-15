import type { Api } from 'grammy';

/**
 * Infers a Telegram media kind from a URL path extension when no explicit
 * library asset kind is known.
 */
export function inferMediaKindFromUrl(media: string): string {
  const path = media.split(/[?#]/, 1)[0];
  if (/\.(mp4|mov|webm|mkv)$/i.test(path)) return 'video';
  if (/\.gif$/i.test(path)) return 'animation';
  if (/\.(mp3|m4a|wav|flac)$/i.test(path)) return 'audio';
  if (/\.ogg$/i.test(path)) return 'voice';
  if (/^https?:\/\//i.test(path) && /\.(pdf|zip|rar|7z|doc|docx|xls|xlsx|txt|csv)$/i.test(path)) {
    return 'document';
  }
  return 'photo';
}

/**
 * Sends a Telegram media URL or `file_id` using the Bot API method matching
 * its `kind` (photo, video, animation, document, audio, voice, video_note, sticker).
 */
export async function sendTelegramMediaByKind(
  api: Api,
  chatId: number | string,
  media: string,
  kind: string | null | undefined,
  caption: string,
  extraOptions: Record<string, unknown> = {},
): Promise<void> {
  const effectiveKind = (kind || inferMediaKindFromUrl(media)).toLowerCase();
  const captionOptions = {
    ...(caption ? { caption } : {}),
    ...extraOptions,
  };

  switch (effectiveKind) {
    case 'video':
      await api.sendVideo(chatId, media, captionOptions);
      return;
    case 'animation':
      await api.sendAnimation(chatId, media, captionOptions);
      return;
    case 'document':
      await api.sendDocument(chatId, media, captionOptions);
      return;
    case 'audio':
      await api.sendAudio(chatId, media, captionOptions);
      return;
    case 'voice':
      await api.sendVoice(chatId, media, captionOptions);
      return;
    case 'video_note':
      await api.sendVideoNote(chatId, media, extraOptions);
      if (caption) await api.sendMessage(chatId, caption, extraOptions);
      return;
    case 'sticker':
      await api.sendSticker(chatId, media, extraOptions);
      if (caption) await api.sendMessage(chatId, caption, extraOptions);
      return;
    default:
      await api.sendPhoto(chatId, media, captionOptions);
  }
}
