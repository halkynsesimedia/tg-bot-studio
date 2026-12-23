import { BadRequestException, ConflictException, Injectable } from '@nestjs/common';
import { hasAudiencePlan, variantScore } from './broadcast-ab.util';
import { withDbRetry } from '../../database/db-retry';
import { type Broadcast, Prisma } from '@prisma/client';
import { PrismaService } from '../../database/prisma.service';
import { LiveEventsService } from '../../common/live/live-events.service';

/**
 * Lean audience member handed to the broadcast queue. Single shape (no
 * duplicated snake/camel copies) to keep per-recipient allocation minimal on
 * large audiences.
 */
export interface AudienceUser {
  telegram_id: number;
  username: string | null;
  first_name: string | null;
  last_name: string | null;
  language_code: string | null;
}

/** Shared filter shape for audience queries. */
export interface AudienceFilter {
  reviewId?: string;
  targetType?: string;
  language?: string;
  recentDays?: number;
}

const AUDIENCE_BATCH_SIZE = 500;

/**
 * Model managing Broadcast entities and audience queries via Prisma.
 */
@Injectable()
export class BroadcastModel {
  constructor(
    private readonly prisma: PrismaService,
    private readonly live: LiveEventsService,
  ) {}

  /** Page by the newest row of each group. Never split an experiment across pages. */
  async page(botId: string, before?: string) {
    let cursor = Prisma.empty;
    if (before) {
      const row = await this.prisma.broadcast.findFirst({
        where: { botId, id: before },
        select: { createdAt: true },
      });
      if (!row) throw new BadRequestException('Invalid broadcast cursor');
      cursor =
        row.createdAt === null
          ? Prisma.sql`AND b.created_at IS NULL AND b.id<${before}`
          : Prisma.sql`AND ((b.created_at,b.id)<(${row.createdAt},${before}) OR b.created_at IS NULL)`;
    }
    // Find group keys first, without hydrating messages, filters, or audience members.
    const groups = await this.prisma.$queryRaw<
      Array<{ id: string; experiment_id: string | null; size: bigint }>
    >`
      SELECT b.id,b.experiment_id,
       CASE WHEN b.experiment_id IS NULL THEN 1 ELSE
         (SELECT count(*) FROM broadcasts g WHERE g.bot_id=b.bot_id AND g.experiment_id=b.experiment_id) END AS size
      FROM broadcasts b
      WHERE b.bot_id=${botId} ${cursor}
      AND (b.experiment_id IS NULL OR b.id=(
        SELECT g.id FROM broadcasts g WHERE g.bot_id=b.bot_id AND g.experiment_id=b.experiment_id
        ORDER BY g.created_at DESC,g.id DESC LIMIT 1
      ))
      ORDER BY b.created_at DESC,b.id DESC LIMIT 51`;
    const ids: string[] = [],
      experiments: string[] = [];
    let count = 0;
    for (const group of groups) {
      if (count + Number(group.size) > 50) break;
      count += Number(group.size);
      if (group.experiment_id) experiments.push(group.experiment_id);
      else ids.push(group.id);
    }
    const used = ids.length + experiments.length;
    const items = await this.prisma.broadcast.findMany({
      where: { botId, OR: [{ id: { in: ids } }, { experimentId: { in: experiments } }] },
      include: { _count: { select: { uncertain: true } } },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: 50,
    });
    const last = groups[used - 1];
    const more = groups.length > used;
    return { items, nextCursor: more && last ? last.id : null };
  }

  findById(botId: string, id: string) {
    return this.prisma.broadcast.findFirst({
      where: { botId, id },
      include: { _count: { select: { uncertain: true } } },
    });
  }

  async unconfirmed(botId: string, id: string, after: number) {
    const records = await this.prisma.broadcastUnconfirmed.findMany({
      where: { broadcastId: id, broadcast: { botId }, telegramId: { gt: BigInt(after) } },
      orderBy: { telegramId: 'asc' },
      take: 50,
    });
    return records.map((r) => ({ telegramId: Number(r.telegramId), at: r.createdAt }));
  }

  notify(botId: string, id: string) {
    this.live.emit('broadcasts', botId, id);
  }

  due(now: string) {
    return this.prisma.broadcast.findMany({
      where: { status: 'scheduled', scheduledAt: { lte: now } },
      select: { id: true, botId: true },
      orderBy: { scheduledAt: 'asc' },
      take: 100,
    });
  }

  async changeStatus(botId: string, id: string, from: string[], status: string) {
    const result = await this.prisma.broadcast.updateMany({
      where: { botId, id, status: { in: from } },
      data: { status },
    });
    if (result.count) this.notify(botId, id);
    return !!result.count;
  }

  async ensurePlan(row: Broadcast) {
    if (!hasAudiencePlan(row))
      throw new BadRequestException('Cannot safely resume an incomplete broadcast plan');
    const review = await this.prisma.broadcastReview.findFirst({
      where: { botId: row.botId, id: row.reviewId },
      select: { resultIds: true },
    });
    if (
      !review?.resultIds ||
      !JSON.parse(review.resultIds).includes(row.winnerBroadcastId ?? row.id)
    )
      throw new BadRequestException('Audience snapshot unavailable');
  }

  /** A send cannot begin after cancellation, on a stale cursor, or with an unresolved reservation. */
  async reserve(id: string, telegramId: number) {
    const next = BigInt(telegramId);
    return (
      (
        await withDbRetry(
          () =>
            this.prisma.broadcast.updateMany({
              where: {
                id,
                status: 'running',
                sendingTo: null,
                OR: [{ sentCursor: null }, { sentCursor: { lt: next } }],
              },
              data: { sendingTo: next },
            }),
          'Reserve broadcast recipient',
        )
      ).count === 1
    );
  }

  async record(id: string, telegramId: number, outcome: 'success' | 'failed' | 'uncertain') {
    const sentCursor = BigInt(telegramId);
    const where = { id, sendingTo: sentCursor };
    const data = {
      sentCursor,
      sendingTo: null,
      successCount: { increment: outcome === 'success' ? 1 : 0 },
      failedCount: { increment: outcome === 'failed' ? 1 : 0 },
    };
    const result = await withDbRetry(async () => {
      if (outcome !== 'uncertain') return this.prisma.broadcast.updateMany({ where, data });
      return this.prisma.$transaction(async (tx) => {
        const updated = await tx.broadcast.updateMany({ where, data });
        if (updated.count)
          await tx.broadcastUnconfirmed.create({
            data: { broadcastId: id, telegramId: sentCursor },
          });
        return updated;
      });
    }, 'Record broadcast delivery');
    if (!result.count) throw new ConflictException('No matching recipient reservation');
  }

  async finish(botId: string, id: string) {
    await this.prisma.$executeRaw`UPDATE broadcasts SET status='done',
      total_recipients=success_count+failed_count+(SELECT count(*) FROM broadcast_unconfirmed WHERE broadcast_id=${id})
      WHERE id=${id} AND bot_id=${botId} AND status='running' AND sending_to IS NULL`;
    this.notify(botId, id);
  }

  async initializeTotal(row: Broadcast) {
    if (row.totalRecipients > 0 || row.sentCursor !== null) return;
    const count = await this.countAudience(row.botId, { reviewId: row.reviewId! });
    const fraction =
      row.phase === 'test'
        ? row.splitPercent! / 100 / row.variantCount!
        : row.phase === 'final'
          ? 1 - row.splitPercent! / 100
          : 1;
    await this.prisma.broadcast.updateMany({
      where: { id: row.id, status: 'running' },
      data: { totalRecipients: Math.round(count * fraction) },
    });
    this.notify(row.botId, row.id);
  }

  /**
   * Builds the Prisma `where` clause for an audience filter.
   * @param {number} botId - Owning bot id.
   * @param {AudienceFilter} data - Target filters.
   * @returns {Prisma.BotUserWhereInput} Prisma where clause.
   */
  async receipt(botId: string, id: string) {
    // Resolve an uncertain send atomically: a delayed create cannot claim a discarded review.
    return this.prisma.$transaction(async (tx) => {
      await tx.broadcastReview.deleteMany({ where: { botId, id, resultIds: null } });
      const item = await tx.broadcastReview.findFirst({
        where: { botId, id },
        select: { resultIds: true },
      });
      return { queued: Boolean(item?.resultIds) };
    });
  }
  async review(botId: string, filters: AudienceFilter) {
    return this.prisma.$transaction(async (tx) => {
      await tx.broadcastReview.deleteMany({
        where: { botId, resultIds: null, createdAt: { lt: new Date(Date.now() - 86400000) } },
      });
      const review = await tx.broadcastReview.create({ data: { botId } });
      const condition =
        filters.targetType === 'language'
          ? Prisma.sql`AND language_code = ${filters.language ?? 'en'}`
          : filters.targetType === 'recent'
            ? Prisma.sql`AND last_seen_at >= ${new Date(Date.now() - (filters.recentDays ?? 7) * 86400000).toISOString()}`
            : Prisma.empty;
      const count =
        await tx.$executeRaw`INSERT INTO broadcast_review_members (review_id,bot_id,telegram_id)
        SELECT ${review.id},bot_id,telegram_id FROM bot_users WHERE bot_id=${botId} AND is_simulated=0 ${condition}`;
      return { reviewId: review.id, count };
    });
  }

  async enqueueReviewed(
    botId: string,
    reviewId: string,
    request: string,
    rows: Prisma.BroadcastUncheckedCreateInput[],
    freeze?: (tx: Prisma.TransactionClient, json: string) => Promise<string>,
  ) {
    return this.prisma.$transaction(async (tx) => {
      const claimed = await tx.broadcastReview.updateMany({
        where: { id: reviewId, botId, requestJson: null },
        data: { requestJson: request },
      });
      if (!claimed.count) {
        const review = await tx.broadcastReview.findFirst({ where: { id: reviewId, botId } });
        if (!review) throw new BadRequestException('Review the audience again');
        if (review.requestJson !== request || !review.resultIds)
          throw new ConflictException('This review belongs to a different message');
        const ids = JSON.parse(review.resultIds) as string[];
        return {
          fresh: false,
          items: await tx.broadcast.findMany({
            where: { botId, id: { in: ids } },
            orderBy: { variantIndex: 'asc' },
          }),
        };
      }
      const items: Broadcast[] = [];
      for (const row of rows) {
        if (row.scheduledAt && Date.parse(row.scheduledAt) <= Date.now())
          throw new BadRequestException('Choose a future delivery time');
        if (row.contentJson && freeze) row.contentJson = await freeze(tx, row.contentJson);
      }
      for (const row of rows)
        items.push(await tx.broadcast.create({ data: { ...row, botId, reviewId } }));
      await tx.broadcastReview.update({
        where: { id: reviewId },
        data: { resultIds: JSON.stringify(items.map((row) => row.id)) },
      });
      return { fresh: true, items };
    });
  }

  private audienceWhere(botId: string, data: AudienceFilter): Prisma.BotUserWhereInput {
    const audience = { botId, isSimulated: false };
    if (data.reviewId)
      return { ...audience, reviewMemberships: { some: { reviewId: data.reviewId } } };
    const targetType = data.targetType ?? 'all';
    if (targetType === 'language') {
      return { ...audience, languageCode: data.language ?? 'en' };
    }
    if (targetType === 'recent') {
      const days = Number(data.recentDays ?? 7);
      const since = new Date(Date.now() - days * 86_400_000).toISOString();
      return { ...audience, lastSeenAt: { gte: since } };
    }
    return audience;
  }

  /**
   * Counts the audience for a filter with a database-side COUNT — no row
   * hydration. Used for upfront `totalRecipients`.
   */
  async countAudience(botId: string, data: AudienceFilter): Promise<number> {
    return this.prisma.botUser.count({
      where: this.audienceWhere(botId, data),
    });
  }

  /**
   * Iterates the audience in deterministic telegram-id order using cursor
   * pagination, so a million-user broadcast never hydrates the whole table
   * into memory. Each batch is fetched only after the previous one is
   * consumed.
   * @param {number} botId - Owning bot id.
   * @param {AudienceFilter} data - Target filters.
   * @param {number} [startAfterId] - Resume cursor: only ids greater than this are yielded.
   * @yields {AudienceUser} Next audience member.
   */
  async *iterateAudience(
    botId: string,
    data: AudienceFilter,
    startAfterId = 0,
  ): AsyncGenerator<AudienceUser, void, unknown> {
    let cursor = BigInt(startAfterId);
    for (;;) {
      const rows = await this.prisma.botUser.findMany({
        where: { ...this.audienceWhere(botId, data), telegramId: { gt: cursor } },
        orderBy: { telegramId: 'asc' },
        take: AUDIENCE_BATCH_SIZE,
        select: {
          telegramId: true,
          username: true,
          firstName: true,
          lastName: true,
          languageCode: true,
        },
      });
      if (rows.length === 0) return;
      for (const r of rows) {
        cursor = r.telegramId;
        yield {
          telegram_id: Number(r.telegramId),
          username: r.username,
          first_name: r.firstName,
          last_name: r.lastName,
          language_code: r.languageCode,
        };
      }
      if (rows.length < AUDIENCE_BATCH_SIZE) return;
    }
  }

  /** Transfer uncertain sends to a durable review list before making the queue resumable. */
  async sweepInterrupted(id?: string) {
    return this.prisma.$transaction(async (tx) => {
      const restrict = id ? Prisma.sql`AND id=${id}` : Prisma.empty;
      await tx.$executeRaw`INSERT OR IGNORE INTO broadcast_unconfirmed(broadcast_id,telegram_id,created_at)
        SELECT id,sending_to,${new Date().toISOString()} FROM broadcasts WHERE sending_to IS NOT NULL ${restrict}`;
      await tx.$executeRaw`UPDATE broadcasts SET sent_cursor=sending_to,sending_to=NULL WHERE sending_to IS NOT NULL ${restrict}`;
      const res = await tx.broadcast.updateMany({
        where: { id, status: { in: ['running', 'queued'] } },
        data: { status: 'interrupted' },
      });
      return res.count;
    });
  }

  /** Winner identity, group identity, selection parameters and final content are one row. */
  async concludeExperiment(botId: string, experimentId: string, override?: string) {
    return withDbRetry(
      () =>
        this.prisma.$transaction(async (tx) => {
          const group = await tx.broadcast.findMany({
            where: { botId, experimentId },
            orderBy: { variantIndex: 'asc' },
            include: { _count: { select: { uncertain: true } } },
          });
          if (group.some((r) => r.phase === 'final'))
            throw new ConflictException('Winner already selected');
          if (
            group.length < 2 ||
            group.some(
              (r, i) =>
                !hasAudiencePlan(r) ||
                r.variantIndex !== i ||
                r.variantCount !== group.length ||
                r.reviewId !== group[0].reviewId ||
                r.splitPercent !== group[0].splitPercent ||
                r.phase !== 'test' ||
                r.status !== 'done',
            )
          )
            throw new BadRequestException(
              'Complete all test variants on the same audience before choosing a winner',
            );
          const winner = override
            ? group.find((r) => r.id === override)
            : group.reduce((a, b) => (variantScore(b) > variantScore(a) ? b : a));
          if (!winner) throw new BadRequestException('Invalid winner');
          const review = await tx.broadcastReview.findFirst({
            where: { id: winner.reviewId!, botId },
          });
          if (
            !review?.resultIds ||
            group.some((r) => !JSON.parse(review.resultIds!).includes(r.id))
          )
            throw new BadRequestException('Missing review');
          const rollout = await tx.broadcast.create({
            data: {
              botId,
              experimentId,
              deliveryVersion: 2,
              rolloutFor: experimentId,
              winnerBroadcastId: winner.id,
              phase: 'final',
              variantLabel: `${winner.variantLabel} (final)`,
              variantIndex: winner.variantIndex,
              variantCount: winner.variantCount,
              reviewId: winner.reviewId,
              splitPercent: winner.splitPercent,
              targetType: winner.targetType,
              targetFilterJson: winner.targetFilterJson,
              messageText: winner.messageText,
              contentJson: winner.contentJson,
              mediaUrl: winner.mediaUrl,
              buttonsJson: winner.buttonsJson,
              status: 'queued',
              createdAt: new Date().toISOString(),
            },
          });
          return { winner, rollout };
        }),
      'Conclude experiment',
    );
  }

  /**
   * Creates a click-tracking redirect link for a broadcast button.
   * @param {number} botId - Owning bot id.
   * @param {number} broadcastId - Broadcast the button belongs to.
   * @param {number} index - Button position (stable link identity).
   * @param {string} url - Destination URL.
   * @returns {Promise<number>} Created link id.
   */
  async createTrackingLink(
    botId: string,
    broadcastId: string,
    index: number,
    url: string,
  ): Promise<string> {
    const existing = await this.prisma.link.findFirst({
      where: { botId, title: `bc:${broadcastId}:${index}` },
    });
    if (existing) return existing.id;
    const link = await this.prisma.link.create({
      data: {
        botId,
        title: `bc:${broadcastId}:${index}`,
        url,
        type: 'broadcast-tracking',
        orderIndex: index,
        isActive: 1,
        createdAt: new Date().toISOString(),
      },
    });
    return link.id;
  }

  /**
   * Credits a tracked-redirect click to the owning broadcast. Called from the
   * public redirect endpoint so `broadcasts.clicks` stays current without
   * per-read reconciliation queries on the dashboard list.
   * @param {number} linkId - Clicked link id.
   * @returns {Promise<void>} Resolves once counters are updated.
   */
  async creditTrackingClick(linkId: string): Promise<void> {
    const link = await this.prisma.link.findUnique({
      where: { id: linkId },
      select: { id: true, title: true, botId: true },
    });
    if (!link || !link.title.startsWith('bc:')) return;
    const broadcastId = link.title.split(':')[1];
    if (!broadcastId) return;
    const changed = await this.prisma.broadcast.updateMany({
      where: { id: broadcastId, botId: link.botId },
      data: { clicks: { increment: 1 } },
    });
    if (changed.count) this.notify(link.botId, broadcastId);
  }
}
