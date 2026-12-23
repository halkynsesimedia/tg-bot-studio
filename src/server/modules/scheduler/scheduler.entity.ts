export interface ScheduledPostRow {
  telegram?: boolean;
  batchId: string | null;
  revision: number;
  id: string;
  bot_id: string;
  target_chat_id: string | number;
  message_text: string;
  media_url: string | null;
  media_file_name: string | null;
  media_mime: string | null;
  mediaPreviewUrl: string | null;
  albumFileNames: string[];
  albumUploadIds: Array<string | null>;
  buttons_json: string | null;
  scheduled_at: string;
  status: string;
  retryAt: string | null;
  retryCount: number;
  botId: string;
  targetChatId: string;
  messageText: string;
  mediaUrl: string | null;
  buttonsJson: string | null;
  scheduledAt: string;
}
