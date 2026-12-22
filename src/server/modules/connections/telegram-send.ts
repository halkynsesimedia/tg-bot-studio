import type { Message, MessageId } from 'grammy/types';
import type { SupportModel } from '../support/support.model';
import { messageContent } from '../support/support-content';
import type { Bot } from 'grammy';
import { BadRequestException } from '@nestjs/common';
import { z } from 'zod';
import { getUploadId, type UploadsService } from '../../uploads/uploads.service';
import type { PrismaService } from '../../database/prisma.service';
import type { FileRef } from '../broadcast/announcement';
import { keyboardSchema, contentSchema } from '../broadcast/announcement';
import { dispatch, markupFor } from '../broadcast/dispatch';
import { routing } from './telegram-contract';
import type { MediaInput } from '../../common/utils/send-media';

function isMessage(m: MessageId): m is Message {
  return 'chat' in m && 'date' in m;
}
export function invalid(): never {
  throw new BadRequestException('Invalid Telegram operation');
}
export function json(value: string): unknown {
  try {
    return JSON.parse(value);
  } catch {
    invalid();
  }
}
export const envelope = z.object({
  support: z.boolean().optional(),
  text: z.string(),
  content: contentSchema,
  buttons: keyboardSchema,
  route: routing,
  direct: z.boolean(),
  name: z.string(),
  last: z.string().optional(),
  username: z.string().optional(),
});
export type Envelope = z.infer<typeof envelope>;
export async function resolveFile(
  uploads: UploadsService,
  botId: string,
  f: FileRef,
  db?: PrismaService,
): Promise<MediaInput> {
  const kind = f.kind;
  if ('assetId' in f) {
    const asset = await db?.mediaAsset.findFirst({ where: { botId, kind, id: f.assetId } });
    if (!asset) invalid();
    const uploadId = getUploadId(asset.value);
    if (uploadId && asset.source === 'upload')
      return resolveFile(uploads, botId, { kind, uploadId }, db);
    const item = contentSchema.safeParse({ files: [{ kind, value: asset.value }] });
    if (!item.success) invalid();
    return { kind, input: asset.value };
  }
  if ('value' in f) return { kind, input: f.value };
  const file = await uploads.requireComplete(f.uploadId);
  if (
    file.purpose !== 'attachment' ||
    (file.libraryBotId && file.libraryBotId !== botId) ||
    (['photo', 'live_photo'].includes(kind) && file.size > 10_000_000)
  )
    invalid();
  return { kind, input: uploads.inputFile(file) };
}
export async function prepareSend(
  bot: Bot,
  botId: string,
  id: number,
  e: Envelope,
  uploads: UploadsService,
  support?: SupportModel,
  db?: PrismaService,
) {
  const media = await Promise.all(e.content.files.map((f) => resolveFile(uploads, botId, f, db)));
  const markup = await markupFor(e.content, e.buttons);
  const r = e.route;
  if (e.support && (!support || id <= 0)) invalid();
  return async () => {
    const result = await dispatch(
      bot,
      {
        telegram_id: id,
        first_name: e.name,
        last_name: e.last ?? null,
        username: e.username ?? null,
        language_code: null,
      },
      e.text,
      e.content,
      media,
      markup,
      {
        ...(r.thread &&
          (e.direct
            ? { direct_messages_topic_id: Number(r.thread) }
            : { message_thread_id: Number(r.thread) })),
        ...(r.reply && { reply_parameters: { message_id: Number(r.reply), quote: r.quote } }),
        ...(r.live && { live_period: Number(r.live) }),
      },
    );
    if (e.support && support) {
      const topic = await support.findLatestTopicForUser(botId, id);
      for (const m of Array.isArray(result) ? result : [result]) {
        const details = isMessage(m) ? messageContent(m) : undefined;
        await support.createMessage({
          botId,
          telegramId: id,
          userMessageId: m.message_id,
          adminChatId: topic?.admin_chat_id,
          forumTopicId: topic?.forum_topic_id,
          direction: 'out',
          senderName: 'Admin (Web)',
          messageText: details?.messageText ?? (e.text || null),
          mediaType: details?.mediaType ?? 'copy',
          telegram: {
            ...details?.telegram,
            web: true,
            replyTo: r.reply ? Number(r.reply) : undefined,
          },
        });
      }
    }
    return result;
  };
}
