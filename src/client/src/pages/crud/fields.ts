export function serverKeyFor(key: string): string {
  const mapped: Record<string, string> = {
    responseText: 'response_text',
    mediaUrl: 'media_url',
    mediaData: 'media_data',
    mediaMime: 'media_mime',
    mediaFileName: 'media_file_name',
    messageText: 'message_text',
    targetChatId: 'target_chat_id',
    chatId: 'chat_id',
    matchMode: 'match_mode',
    adminOnly: 'admin_only',
    repeatSeconds: 'repeat_seconds',
    deletePreviousResponse: 'delete_previous_response',
    replyToMessage: 'reply_to_message',
    scheduledAt: 'scheduled_at',
    winnersCount: 'winners_count',
    prizeDetails: 'prize_details',
    requiredChannels: 'required_channels_json',
    endsAt: 'ends_at',
    orderIndex: 'order_index',
  };
  return mapped[key] ?? key;
}
