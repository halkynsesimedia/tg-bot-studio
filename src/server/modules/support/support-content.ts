import type { Message } from 'grammy/types';
import type { SupportMessage } from '@prisma/client';

export const fileKinds = [
  'animation',
  'live_photo',
  'video_note',
  'voice',
  'sticker',
  'audio',
  'photo',
  'video',
  'document',
] as const;
export type FileKind = (typeof fileKinds)[number];

// Store only what is needed for the inbox. Telegram file IDs stay on the server.
export interface TelegramDetails {
  fileId?: string;
  name?: string;
  mime?: string;
  size?: number;
  group?: string;
  replyTo?: number;
  details?: string;
  spoiler?: boolean;
  web?: boolean;
  link?: { label: string; url: string };
  deleted?: boolean;
  edited?: boolean;
  reaction?: string;
  relay?: 'pending' | 'unavailable' | 'unconfirmed' | 'attachment' | 'mapping';
}

export function readDetails(row: Pick<SupportMessage, 'telegramJson'>): TelegramDetails {
  return row.telegramJson ? JSON.parse(row.telegramJson) : {};
}

export function messageContent(m: Message) {
  // Telegram also supplies document for GIFs, photo for live photos and location for venues.
  const mediaType =
    fileKinds.find((k) => m[k]) ??
    (['venue', 'contact', 'location', 'poll', 'dice', 'game', 'paid_media', 'story'] as const).find(
      (k) => m[k],
    ) ??
    'text';
  const file =
    m.animation ??
    m.live_photo ??
    m.video_note ??
    m.voice ??
    m.sticker ??
    m.audio ??
    m.photo?.at(-1) ??
    m.video ??
    m.document;
  const details = m.contact
    ? [m.contact.first_name, m.contact.last_name, m.contact.phone_number].filter(Boolean).join(' ')
    : m.venue
      ? [
          m.venue.title,
          m.venue.address,
          m.venue.location.latitude + ', ' + m.venue.location.longitude,
        ].join('\n')
      : m.location
        ? m.location.latitude + ', ' + m.location.longitude
        : m.poll
          ? [m.poll.question, ...m.poll.options.map((o) => '• ' + o.text)].join('\n')
          : m.dice
            ? m.dice.emoji + ' ' + m.dice.value
            : (m.game?.title ?? m.sticker?.emoji);
  const name =
    m.animation?.file_name ?? m.audio?.file_name ?? m.video?.file_name ?? m.document?.file_name;
  const mime =
    m.animation?.mime_type ??
    m.live_photo?.mime_type ??
    m.voice?.mime_type ??
    m.audio?.mime_type ??
    m.video?.mime_type ??
    (m.voice ? 'audio/ogg' : m.live_photo || m.video || m.animation ? 'video/mp4' : undefined) ??
    (m.sticker
      ? m.sticker.is_video
        ? 'video/webm'
        : m.sticker.is_animated
          ? 'application/x-tgsticker'
          : 'image/webp'
      : m.photo
        ? 'image/jpeg'
        : m.video_note
          ? 'video/mp4'
          : m.document?.mime_type);
  const telegram: TelegramDetails = {
    fileId: file?.file_id,
    size: file?.file_size,
    name,
    mime,
    details,
    group: m.media_group_id,
    replyTo: m.reply_to_message?.message_id,
    spoiler: m.has_media_spoiler,
  };
  return { mediaType, messageText: m.text ?? m.caption ?? null, telegram };
}

// Older forum rows stored the staff message ID, which cannot address a user's private chat.
export function privateMessageId(row: SupportMessage) {
  return row.direction === 'in' || row.telegramJson || row.senderName === 'Admin (Web)'
    ? row.userMessageId
    : null;
}

export function publicDetails(row: SupportMessage) {
  const { fileId, ...rest } = readDetails(row);
  return { ...rest, hasFile: Boolean(fileId) };
}
