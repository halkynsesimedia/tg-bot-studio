import type { Broadcast } from '@prisma/client';
import { hasAudiencePlan } from './broadcast-ab.util';
import type { BroadcastRow } from './broadcast.entity';

export function toBroadcastRow(b: Broadcast & { _count?: { uncertain: number } }): BroadcastRow {
  const content = b.contentJson ? JSON.parse(b.contentJson) : null;
  return {
    scheduledAt: b.scheduledAt,
    contentKind:
      content?.extra?.kind ?? content?.files?.[0]?.kind ?? (b.mediaUrl ? 'photo' : 'text'),
    id: b.id,
    bot_id: b.botId,
    target_type: b.targetType,
    message_text: b.messageText,
    media_url: b.mediaUrl,
    buttons_json: b.buttonsJson,
    total_recipients: b.totalRecipients,
    success_count: b.successCount,
    failed_count: b.failedCount,
    status: b.status,
    created_at: b.createdAt,
    target_filter_json: b.targetFilterJson,
    targetFilterJson: b.targetFilterJson,
    botId: b.botId,
    targetType: b.targetType,
    messageText: b.messageText,
    mediaUrl: b.mediaUrl,
    buttonsJson: b.buttonsJson,
    totalRecipients: b.totalRecipients,
    successCount: b.successCount,
    failedCount: b.failedCount,
    createdAt: b.createdAt,
    experiment_id: b.experimentId,
    variant_label: b.variantLabel,
    variantIndex: b.variantIndex,
    variantCount: b.variantCount,
    splitPercent: b.splitPercent,
    reviewId: b.reviewId,
    canResume: b.status === 'interrupted' && hasAudiencePlan(b),
    unconfirmedCount: b._count?.uncertain ?? 0,
    winnerBroadcastId: b.winnerBroadcastId,
    experimentId: b.experimentId,
    variantLabel: b.variantLabel,
    phase: b.phase,
    clicks: b.clicks,
  };
}
