/**
 * Pure, side-effect-free helpers for the broadcast A/B engine. Kept separate
 * from the service so the deterministic assignment and winner scoring logic
 * can be unit-tested without Prisma or a Telegram client.
 */

/**
 * Deterministic 0-99 bucket of a telegram id (stable A/B assignment across
 * restarts and audience growth).
 * @param {bigint | number | string} telegramId - Recipient telegram id.
 * @returns {number} Bucket in the range [0, 99].
 */
export function audienceBucket(telegramId: bigint | number | string): number {
  const id = telegramId.toString();
  let hash = 5381;
  for (let i = 0; i < id.length; i++) {
    hash = ((hash << 5) + hash + id.charCodeAt(i)) | 0;
  }
  return Math.abs(hash) % 100;
}

/**
 * Whether a recipient belongs to the experiment's test split.
 * @param {bigint | number | string} telegramId - Recipient telegram id.
 * @param {number} testSplitPercent - Split size in percent (0-100).
 * @returns {boolean} True when the recipient is in the test slice.
 */
export function isInTestSplit(
  telegramId: bigint | number | string,
  testSplitPercent: number,
): boolean {
  return audienceBucket(telegramId) < testSplitPercent;
}

/**
 * Variant index a test-split recipient receives (stable across restarts).
 * @param {bigint | number | string} telegramId - Recipient telegram id.
 * @param {number} variantCount - Number of variants in the experiment.
 * @returns {number} Variant index in [0, variantCount).
 */
export function variantIndexFor(
  telegramId: bigint | number | string,
  variantCount: number,
): number {
  return audienceBucket(telegramId) % variantCount;
}

/**
 * Click-through-first ranking score for a finished variant: CTR dominates,
 * delivery rate breaks near-ties.
 * @param {object} row - Broadcast counters.
 * @param {number} row.clicks - Tracked button clicks.
 * @param {number} row.successCount - Delivered messages.
 * @param {number} row.totalRecipients - Attempted recipients.
 * @returns {number} Ranking score; higher wins.
 */
export function variantScore(row: {
  clicks: number;
  successCount: number;
  totalRecipients: number;
}): number {
  const delivered = Math.max(1, row.successCount);
  const ctr = row.clicks / delivered;
  const deliveryRate = row.totalRecipients > 0 ? row.successCount / row.totalRecipients : 0;
  return ctr * 1000 + deliveryRate;
}

type Plan = Pick<
  import('@prisma/client').Broadcast,
  | 'reviewId'
  | 'phase'
  | 'experimentId'
  | 'variantIndex'
  | 'variantCount'
  | 'splitPercent'
  | 'deliveryVersion'
  | 'rolloutFor'
  | 'winnerBroadcastId'
>;

/** V1 checkpoint gaps have no recipient reservations. Never replay them speculatively. */
export function hasAudiencePlan(row: Plan): row is Plan & { reviewId: string } {
  if (row.deliveryVersion !== 2 || !row.reviewId) return false;
  if (!row.experimentId)
    return (
      !row.phase &&
      !row.rolloutFor &&
      row.variantCount === null &&
      row.variantIndex === null &&
      row.splitPercent === null
    );
  const { variantIndex: i, variantCount: n, splitPercent: p } = row;
  return (
    i !== null &&
    n !== null &&
    p !== null &&
    n >= 2 &&
    n <= 3 &&
    i >= 0 &&
    i < n &&
    p >= 5 &&
    p <= 50 &&
    ((row.phase === 'test' && !row.rolloutFor) ||
      (row.phase === 'final' && row.rolloutFor === row.experimentId && !!row.winnerBroadcastId))
  );
}

/** One selector for the original send, a resumed send and the winner rollout. */
export function audienceSelector(row: Plan) {
  if (!hasAudiencePlan(row)) throw new Error('Missing or incomplete broadcast plan');
  if (!row.experimentId) return () => true;
  const split = row.splitPercent!;
  const count = row.variantCount!;
  const index = row.variantIndex!;
  if (row.phase === 'final') return (id: number) => !isInTestSplit(id, split);
  return (id: number) => isInTestSplit(id, split) && variantIndexFor(id, count) === index;
}
