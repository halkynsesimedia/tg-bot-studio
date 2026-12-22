import type { Response } from 'express';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { createTelegramBot, telegramFileBytes } from '../../common/utils/telegram-api.util';
import { StudioException } from '../../common/errors/studio-error';
import type { TelegramDetails } from './support-content';

const extensions = new Map(
  Object.entries({
    'image/jpeg': 'jpg',
    'image/png': 'png',
    'image/webp': 'webp',
    'image/gif': 'gif',
    'video/mp4': 'mp4',
    'video/webm': 'webm',
    'video/quicktime': 'mov',
    'audio/mpeg': 'mp3',
    'audio/mp4': 'm4a',
    'audio/ogg': 'ogg',
    'audio/wav': 'wav',
    'audio/webm': 'webm',
  }),
);

// Resolve file IDs on the server. Clients never receive Telegram URLs or bot credentials.
export async function streamSupportFile(
  res: Response,
  token: string,
  details: TelegramDetails,
  download: boolean,
) {
  const { fileId, mime } = details;
  if (!fileId) throw new StudioException('SUPPORT_FILE', 'Missing media', 404);
  const controller = new AbortController();
  const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(120000)]);
  res.once('close', () => controller.abort());
  try {
    const file = await createTelegramBot(token).api.getFile(fileId);
    if (!file.file_path) throw new Error('Missing file path');
    const ext = mime && extensions.get(mime);
    const name =
      details.name?.replace(/[\p{Cc}/\\\u202a-\u202e\u2066-\u2069]/gu, '_').slice(0, 180) ||
      'attachment.' + (ext || 'bin');
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
    res.setHeader('X-Content-Type-Options', 'nosniff');
    if (download || !ext) res.attachment(name).type('application/octet-stream');
    else res.type(mime!);
    if (file.file_size) res.setHeader('Content-Length', file.file_size);
    await pipeline(Readable.from(telegramFileBytes(token, file.file_path, signal)), res, {
      signal,
    });
  } catch {
    if (res.headersSent || res.destroyed) {
      res.destroy();
      return;
    }
    throw new StudioException('SUPPORT_FILE', 'Media unavailable', 404);
  }
}
