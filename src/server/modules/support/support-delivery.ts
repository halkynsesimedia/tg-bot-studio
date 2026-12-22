import { sendMedia } from '../../common/utils/send-media';
import type { Bot, InputFile } from 'grammy';
import type { Message } from 'grammy/types';
import { z } from 'zod';
import { StudioException } from '../../common/errors/studio-error';
import { getUploadId, type UploadsService } from '../../uploads/uploads.service';
import { fileKinds, messageContent, privateMessageId, type FileKind } from './support-content';
import type { SupportModel } from './support.model';

const field = z.string().trim().min(1).max(256);
const geo = { latitude: z.number().min(-90).max(90), longitude: z.number().min(-180).max(180) };
const extra = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('location'), ...geo }),
  z.object({ kind: z.literal('venue'), ...geo, title: field, address: field }),
  z.object({ kind: z.literal('contact'), name: field, phone: field }),
  z.object({
    kind: z.literal('poll'),
    question: field,
    options: z.array(field.max(100)).min(2).max(10),
  }),
  z.object({ kind: z.literal('dice'), emoji: z.enum(['🎲', '🎯', '🏀', '⚽', '🎳', '🎰']) }),
]);
const schema = z
  .object({
    telegramId: z.number().int().positive(),
    text: z.string().trim().max(4096).default(''),
    requestId: z
      .string()
      .regex(/^[a-zA-Z0-9_-]{1,100}$/)
      .optional(),
    replyTo: field.optional(),
    silent: z.boolean().optional(),
    spoiler: z.boolean().optional(),
    files: z
      .array(
        z.union([
          z.object({ uploadId: z.string().uuid(), kind: z.enum(fileKinds) }).strict(),
          z.object({ assetId: field, kind: z.enum(fileKinds) }).strict(),
        ]),
      )
      .max(10)
      .default([]),
    extra: extra.optional(),
    link: z
      .object({
        label: field,
        url: z
          .string()
          .url()
          .max(2048)
          .regex(/^https?:\/\//i),
      })
      .optional(),
  })
  .strict();

function invalid(): never {
  throw new StudioException('SUPPORT_INVALID', 'Invalid message or media combination');
}

export function parseSupportReply(body: unknown) {
  const parsed = schema.safeParse(body);
  if (!parsed.success) return invalid();
  const data = parsed.data;
  const { files, text, extra, link, spoiler } = data;
  const kind = files[0]?.kind;
  const album = files.length > 1 && kind !== 'live_photo';
  if (!kind && !extra && !text) throw new StudioException('REPLY_EMPTY', 'Message required');
  if (extra && (text || files.length)) invalid();
  if (text && (kind === 'video_note' || kind === 'sticker' || (kind && text.length > 1024)))
    invalid();
  if (kind === 'live_photo' && (files.length !== 2 || files[1].kind !== 'photo')) invalid();
  if (
    spoiler &&
    (!kind || files.some((f) => !['photo', 'video', 'animation', 'live_photo'].includes(f.kind)))
  )
    invalid();
  if (
    album &&
    (link ||
      !(
        files.every((f) => f.kind === 'photo' || f.kind === 'video') ||
        files.every((f) => f.kind === 'audio') ||
        files.every((f) => f.kind === 'document')
      ))
  )
    invalid();
  return data;
}

type Reply = z.infer<typeof schema>;
type Attachment = { kind: FileKind; input: InputFile | string };

export async function prepareReply(
  model: SupportModel,
  uploads: UploadsService,
  botId: string,
  data: Reply,
) {
  const target = data.replyTo ? await model.getMessage(botId, data.replyTo, data.telegramId) : null;
  const replyTo = target ? privateMessageId(target) : undefined;
  if (target && !replyTo)
    throw new StudioException('SUPPORT_TARGET', 'This message has no Telegram address');
  const files: Attachment[] = [];
  for (const item of data.files) {
    const reference =
      'assetId' in item ? await model.getAsset(botId, item.assetId, item.kind) : undefined;
    const uploadId = 'uploadId' in item ? item.uploadId : getUploadId(reference);
    if (!uploadId && reference) {
      files.push({ kind: item.kind, input: reference });
      continue;
    }
    if (!uploadId) invalid();
    const file = await uploads.requireComplete(uploadId);
    if (file.purpose !== 'attachment' || (file.libraryBotId && file.libraryBotId !== botId))
      invalid();
    if (['photo', 'live_photo'].includes(item.kind) && file.size > 10_000_000)
      throw new StudioException('PAYLOAD_TOO_LARGE', 'Photo exceeds the limit', 413);
    files.push({ kind: item.kind, input: uploads.inputFile(file) });
  }
  return { files, replyTo: replyTo ?? undefined };
}

type Prepared = Awaited<ReturnType<typeof prepareReply>>;
async function send(
  bot: Bot,
  data: Reply,
  { files, replyTo }: Prepared,
): Promise<Message | Message[]> {
  const { api } = bot;
  const { telegramId: id, text, extra, link } = data;
  const common = {
    disable_notification: data.silent,
    reply_parameters: replyTo ? { message_id: replyTo } : undefined,
  };
  const options = {
    ...common,
    reply_markup: link ? { inline_keyboard: [[{ text: link.label, url: link.url }]] } : undefined,
  };
  if (extra) {
    switch (extra.kind) {
      case 'location':
        return api.sendLocation(id, extra.latitude, extra.longitude, options);
      case 'venue':
        return api.sendVenue(
          id,
          extra.latitude,
          extra.longitude,
          extra.title,
          extra.address,
          options,
        );
      case 'contact':
        return api.sendContact(id, extra.phone, extra.name, options);
      case 'poll':
        return api.sendPoll(id, extra.question, extra.options, options);
      case 'dice':
        return api.sendDice(id, extra.emoji, options);
    }
  }
  if (!files.length) return api.sendMessage(id, text, options);
  return sendMedia(api, id, files, text, options, data.spoiler);
}

export async function deliverReply(
  bot: Bot,
  model: SupportModel,
  botId: string,
  data: Reply,
  prepared: Prepared,
) {
  const telegramId = data.telegramId;
  const result = await send(bot, data, prepared);
  const messages = Array.isArray(result) ? result : [result];
  const topic = await model.findLatestTopicForUser(botId, telegramId);
  for (const [index, m] of messages.entries()) {
    const content = messageContent(m);
    const mediaType =
      content.mediaType === 'text'
        ? (data.files[index]?.kind ?? data.extra?.kind ?? 'text')
        : content.mediaType;
    const messageText = content.messageText ?? (index === 0 ? data.text || null : null);
    const telegram = { ...content.telegram, web: true, link: data.link, replyTo: prepared.replyTo };
    await model.createMessage({
      botId,
      telegramId,
      userMessageId: m.message_id,
      adminChatId: topic?.admin_chat_id,
      forumTopicId: topic?.forum_topic_id,
      direction: 'out',
      senderName: 'Admin (Web)',
      messageText,
      mediaType,
      telegram,
    });
  }
  // A staff mirror is best effort. A failure must not re-open an accepted delivery receipt.
  if (topic) {
    const options = { message_thread_id: topic.forum_topic_id };
    if (!data.files.length && !data.extra)
      await bot.api
        .sendMessage(topic.admin_chat_id, '[Web Admin]: ' + data.text, options)
        .catch(() => undefined);
    else
      await bot.api
        .copyMessages(
          topic.admin_chat_id,
          telegramId,
          messages.map((m) => m.message_id),
          options,
        )
        .catch(() => undefined);
  }
  return { messageId: messages[0].message_id };
}
