import type { ScheduledPostRow } from './scheduler.entity';
import type { ScheduledPostWithFileNames } from './scheduler.model';

export function toScheduledPostRow(p: ScheduledPostWithFileNames): ScheduledPostRow {
  const target = p.targetChatId;
  const single = p.files.length === 1 ? p.files[0] : undefined;
  const targetChatId =
    target.startsWith('@') || Number.isNaN(Number(target)) ? target : Number(target);
  return {
    id: p.id,
    telegram: Boolean(p.telegramJson),
    batchId: p.batchId,
    revision: p.revision,
    bot_id: p.botId,
    target_chat_id: targetChatId,
    message_text: p.messageText,
    media_url: p.mediaUrl,
    media_file_name: single?.fileName ?? null,
    media_mime: single?.mime ?? null,
    mediaPreviewUrl: single?.uploadId
      ? `/api/uploads/${single.uploadId}/file`
      : single
        ? `/api/bots/${p.botId}/scheduler/posts/${p.id}/album/0/preview`
        : null,
    albumFileNames: p.files.length > 1 ? p.files.map((file) => file.fileName) : [],
    albumUploadIds: p.files.length > 1 ? p.files.map((file) => file.uploadId) : [],
    buttons_json: p.buttonsJson,
    scheduled_at: p.scheduledAt,
    status: p.status,
    retryAt: p.retryAt,
    retryCount: p.retryCount,
    botId: p.botId,
    targetChatId: p.targetChatId,
    messageText: p.messageText,
    mediaUrl: p.mediaUrl,
    buttonsJson: p.buttonsJson,
    scheduledAt: p.scheduledAt,
  };
}
