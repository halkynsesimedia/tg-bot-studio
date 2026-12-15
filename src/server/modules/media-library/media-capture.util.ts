/**
 * Pure helpers for extracting Telegram `file_id` metadata from incoming
 * messages and matching allowed uploader user IDs.
 * @module modules/media-library/media-capture.util
 */

import type { MEDIA_KINDS } from './media-asset.constants';

export type MediaKind = (typeof MEDIA_KINDS)[number];

export interface CapturedTelegramMedia {
  kind: MediaKind;
  fileId: string;
  name: string;
  mimeType: string | null;
  fileSize: number | null;
}

interface TelegramFileLike {
  file_id: string;
  file_size?: number;
  mime_type?: string;
  file_name?: string;
  title?: string;
}

export interface TelegramMediaMessageLike {
  caption?: string;
  photo?: TelegramFileLike[];
  video?: TelegramFileLike;
  animation?: TelegramFileLike;
  document?: TelegramFileLike;
  audio?: TelegramFileLike;
  voice?: TelegramFileLike;
  video_note?: TelegramFileLike;
  sticker?: TelegramFileLike;
}

/**
 * Parses `allowedUserIds` config (array or comma/newline/space-separated string)
 * into a Set of numeric Telegram user ID strings.
 */
export function parseAllowedUserIds(raw: unknown): Set<string> {
  const result = new Set<string>();
  const items: string[] = Array.isArray(raw)
    ? raw.map((v) => String(v))
    : typeof raw === 'string'
      ? raw.split(/[\s,;]+/)
      : [];

  for (const item of items) {
    const cleaned = item.trim();
    if (/^\d{4,20}$/.test(cleaned)) {
      result.add(cleaned);
    }
  }
  return result;
}

/**
 * Derives a clean asset name from caption, filename, audio title, or timestamp fallback.
 */
function buildAssetName(
  kind: MediaKind,
  caption: string | undefined,
  fileName: string | undefined,
  title: string | undefined,
  now: Date,
): string {
  const captionFirstLine = (caption ?? '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .find(Boolean);
  if (captionFirstLine) return captionFirstLine.slice(0, 80);

  const cleanFileName = (fileName ?? '').trim();
  if (cleanFileName) return cleanFileName.slice(0, 80);

  const cleanTitle = (title ?? '').trim();
  if (cleanTitle) return cleanTitle.slice(0, 80);

  const pad = (n: number) => String(n).padStart(2, '0');
  const stamp = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
  return `${kind}-${stamp}`;
}

/**
 * Extracts the primary media attachment from a Telegram message, if any.
 * Note: Telegram sends `animation` together with a `document` mirror, so
 * `animation` is checked before `document`.
 */
export function extractTelegramMedia(
  msg: TelegramMediaMessageLike | undefined,
  now: Date = new Date(),
): CapturedTelegramMedia | null {
  if (!msg) return null;

  if (Array.isArray(msg.photo) && msg.photo.length > 0) {
    const best = msg.photo[msg.photo.length - 1];
    if (!best?.file_id) return null;
    return {
      kind: 'photo',
      fileId: best.file_id,
      name: buildAssetName('photo', msg.caption, undefined, undefined, now),
      mimeType: 'image/jpeg',
      fileSize: best.file_size ?? null,
    };
  }

  const ordered: Array<[MediaKind, TelegramFileLike | undefined]> = [
    ['video', msg.video],
    ['animation', msg.animation],
    ['audio', msg.audio],
    ['voice', msg.voice],
    ['video_note', msg.video_note],
    ['document', msg.document],
    ['sticker', msg.sticker],
  ];

  for (const [kind, item] of ordered) {
    if (!item?.file_id) continue;
    return {
      kind,
      fileId: item.file_id,
      name: buildAssetName(kind, msg.caption, item.file_name, item.title, now),
      mimeType: item.mime_type ?? null,
      fileSize: item.file_size ?? null,
    };
  }

  return null;
}

/**
 * Escapes HTML special characters for Telegram HTML parse_mode replies.
 */
export function escapeMediaHtml(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}
