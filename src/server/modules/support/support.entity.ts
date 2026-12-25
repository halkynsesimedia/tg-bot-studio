import type { publicDetails } from './support-content';
/**
 * Domain shape for support message with number IDs.
 */
export interface SupportMessageEntity {
  id: string;
  bot_id: string;
  telegram_id: number;
  user_message_id: number | null;
  admin_chat_id: number | null;
  forum_topic_id: number | null;
  direction: string;
  sender_name: string | null;
  message_text: string | null;
  media_type: string | null;
  telegram: ReturnType<typeof publicDetails>;
  created_at: string | null;
}

/**
 * Domain shape for support thread summary.
 */
export interface SupportThreadEntity {
  telegram_id: number;
  sender_name: string | null;
  message_count: number;
  unanswered_count: number;
  latest_id: string;
  unread: boolean;
  read_at: string | null;
  first_activity: string | null;
  last_incoming: string | null;
  last_reply: string | null;
  last_activity: string | null;
  last_message: string | null;
  last_media_type: string | null;
}
