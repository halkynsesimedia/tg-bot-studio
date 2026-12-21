import type { Api } from 'grammy';

/**
 * Matches Telegram Bot API 10.1+ Rich Message HTML tags that are only
 * supported by `sendRichMessage` (headings, lists, tables, inline media,
 * dividers, details, math expressions, mark/sub/sup, etc.).
 */
const RICH_ARTICLE_TAG_RE =
  /<\/?(?:h[1-6]|p|ul|ol|li|table|thead|tbody|tr|th|td|hr|footer|aside|figure|figcaption|img|video|audio|details|summary|mark|sub|sup|tg-math|tg-math-block|tg-document|tg-collage|tg-slideshow|tg-map|tg-button|tg-button-row|tg-reference|input)\b/i;

/**
 * Returns true when `text` requires Telegram's `sendRichMessage` API
 * (contains article-level HTML blocks or exceeds the 4096-char standard limit).
 */
export function requiresRichMessage(text: string): boolean {
  if (!text) return false;
  return text.length > 4096 || RICH_ARTICLE_TAG_RE.test(text);
}

/**
 * Sends a text or rich article message, automatically choosing Telegram's
 * `sendRichMessage({ html })` when article blocks or >4096 chars are present.
 */
export async function sendTelegramTextOrRich(
  api: Api,
  chatId: number | string,
  text: string,
  extraOptions: Record<string, unknown> = {},
): Promise<void> {
  if (requiresRichMessage(text)) {
    const richOptions = { ...extraOptions };
    delete richOptions.parse_mode;
    await api.sendRichMessage(chatId, { html: text }, richOptions);
    return;
  }
  await api.sendMessage(chatId, text, {
    parse_mode: 'HTML',
    ...extraOptions,
  });
}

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
