import { randomUUID } from 'node:crypto';
import { changeBatch } from './scheduler-batches';
import { ConflictException, Injectable } from '@nestjs/common';
import type { Prisma, ScheduledPost } from '@prisma/client';
import { PrismaService } from '../../database/prisma.service';

const withFileNames = {
  files: {
    orderBy: { position: 'asc' },
    select: { fileName: true, mime: true, uploadId: true },
  },
} satisfies Prisma.ScheduledPostInclude;

export type ScheduledPostWithFileNames = Prisma.ScheduledPostGetPayload<{
  include: typeof withFileNames;
}>;

export type PostContent = {
  messageText: string;
  mediaUrl?: string | null;
  buttonsJson: string | null;
  scheduledAt: string;
  files?: Prisma.ScheduledPostFileCreateWithoutPostInput[];
};

/**
 * Model managing ScheduledPost entities via Prisma.
 */
@Injectable()
export class SchedulerModel {
  constructor(private readonly prisma: PrismaService) {}
  async knownTarget(botId: string, id: number) {
    return id < 0
      ? this.prisma.chatConnection.findFirst({ where: { botId, chatId: String(id), isActive: 1 } })
      : this.prisma.botUser.findFirst({
          where: { botId, telegramId: BigInt(id), isSimulated: false },
        });
  }

  batch(
    botId: string,
    id: string,
    expected: unknown,
    action: 'edit' | 'retry' | 'cancel' | 'merge',
    edit?: { targets: string[]; content: Partial<PostContent> },
  ) {
    return this.prisma.$transaction((tx) => changeBatch(tx, botId, id, expected, action, edit), {
      timeout: 30000,
    });
  }

  /**
   * Lists scheduled posts for a bot.
   */
  async list(botId: string): Promise<ScheduledPostWithFileNames[]> {
    return this.prisma.scheduledPost.findMany({
      where: { botId },
      orderBy: { scheduledAt: 'desc' },
      include: withFileNames,
    });
  }

  /**
   * Finds a post by botId and id.
   */
  async findById(botId: string, id: string): Promise<ScheduledPostWithFileNames | null> {
    return this.prisma.scheduledPost.findFirst({
      where: { botId, id },
      include: withFileNames,
    });
  }

  /**
   * Creates a scheduled post.
   */
  async createForTargets(
    botId: string,
    targets: string[],
    content: PostContent,
  ): Promise<ScheduledPostWithFileNames[]> {
    const { files, ...post } = content;
    const batchId = randomUUID();
    return this.prisma.$transaction(
      targets.map((targetChatId) =>
        this.prisma.scheduledPost.create({
          data: {
            ...post,
            batchId,
            botId,
            targetChatId,
            status: 'pending',
            files: files?.length ? { create: files } : undefined,
          },
          include: withFileNames,
        }),
      ),
    );
  }

  /**
   * Updates an existing scheduled post.
   */
  async updateForTargets(
    botId: string,
    id: string,
    revision: number,
    [primary, ...additionalTargets]: string[],
    content: PostContent,
  ): Promise<ScheduledPostWithFileNames> {
    const { files, ...post } = content;
    return this.prisma.$transaction(async (tx) => {
      const pending = await tx.scheduledPost.findUnique({
        where: { id, botId, revision, status: 'pending' },
        select: { id: true, batchId: true },
      });
      if (!pending) throw new ConflictException('Only pending posts can be edited');
      const batchId = pending.batchId ?? (additionalTargets.length ? randomUUID() : null);
      if (
        batchId &&
        (await tx.scheduledPost.count({
          where: {
            botId,
            batchId,
            id: { not: id },
            targetChatId: { in: [primary, ...additionalTargets] },
          },
        }))
      )
        throw new ConflictException('Target already in this schedule');
      const updated = await tx.scheduledPost.update({
        where: { id, botId, revision, status: 'pending' },
        data: {
          ...post,
          batchId,
          revision: { increment: 1 },
          targetChatId: primary,
          files: files !== undefined ? { deleteMany: {}, create: files } : undefined,
        },
        include: withFileNames,
      });
      if (!additionalTargets.length) return updated;

      const copies = await tx.scheduledPostFile.findMany({
        where: { postId: id },
        select: { data: true, fileName: true, mime: true, uploadId: true, position: true },
      });
      for (const targetChatId of additionalTargets) {
        await tx.scheduledPost.create({
          data: {
            batchId,
            botId: updated.botId,
            targetChatId,
            messageText: updated.messageText,
            mediaUrl: updated.mediaUrl,
            buttonsJson: updated.buttonsJson,
            scheduledAt: updated.scheduledAt,
            status: 'pending',
            files: copies.length ? { create: copies } : undefined,
          },
        });
      }
      return updated;
    });
  }

  async getFile(botId: string, postId: string, position: number) {
    return this.prisma.scheduledPostFile.findFirst({
      where: { postId, position, post: { botId } },
      select: { data: true, fileName: true, mime: true, uploadId: true },
    });
  }

  /**
   * Deletes a scheduled post.
   */
  async delete(id: string): Promise<void> {
    const removed = await this.prisma.scheduledPost.deleteMany({
      where: { id, status: { not: 'sending' } },
    });
    if (!removed.count) throw new ConflictException('Dispatch has already started');
  }

  /**
   * Finds pending posts whose scheduledAt has arrived.
   */
  async findDue(nowIso: string, botIds: string[], after?: { scheduledAt: string; id: string }) {
    return this.prisma.scheduledPost.findMany({
      where: {
        status: { in: ['pending', 'partial_retry'] },
        AND: [{ OR: [{ retryAt: null }, { retryAt: { lte: nowIso } }] }],
        botId: { in: botIds },
        scheduledAt: { lte: nowIso },
        ...(after
          ? {
              OR: [
                { scheduledAt: { gt: after.scheduledAt } },
                { scheduledAt: after.scheduledAt, id: { gt: after.id } },
              ],
            }
          : {}),
      },
      select: { id: true, botId: true, scheduledAt: true },
      orderBy: [{ scheduledAt: 'asc' }, { id: 'asc' }],
      take: 100,
    });
  }

  recoverInterrupted() {
    return this.prisma.$transaction([
      this.prisma.scheduledPost.updateMany({
        where: { status: 'sending', followUpText: null },
        data: { status: 'unconfirmed' },
      }),
      this.prisma.scheduledPost.updateMany({
        where: { status: 'sending', followUpText: { not: null } },
        data: { status: 'partial_unknown' },
      }),
    ]);
  }

  async claimDuePost(id: string, nowIso: string) {
    return this.prisma.$transaction(async (tx) => {
      const claimed = await tx.scheduledPost.updateMany({
        where: {
          id,
          status: { in: ['pending', 'partial_retry'] },
          scheduledAt: { lte: nowIso },
          OR: [{ retryAt: null }, { retryAt: { lte: nowIso } }],
        },
        data: { status: 'sending' },
      });
      if (!claimed.count) return null;
      return tx.scheduledPost.findUnique({
        where: { id },
        include: {
          files: {
            orderBy: { position: 'asc' },
            select: { data: true, fileName: true, mime: true, uploadId: true },
          },
        },
      });
    });
  }

  // Persist the rendered message before the second Telegram call. Once set,
  // this job must never upload its files again, even after a process restart.
  recordUpload(id: string, followUpText: string) {
    return this.prisma.scheduledPost.update({
      where: { id, status: 'sending' },
      data: { followUpText },
    });
  }

  async resolveFollowUp(botId: string, id: string, action: 'retry' | 'confirm', attempt: number) {
    const result = await this.prisma.scheduledPost.updateMany({
      where: {
        id,
        botId,
        retryCount: attempt,
        followUpText: { not: null },
        status:
          action === 'confirm' ? 'partial_unknown' : { in: ['partial_unknown', 'partial_failed'] },
      },
      data: {
        status: action === 'confirm' ? 'done' : 'partial_retry',
        retryAt: null,
        retryCount: { increment: 1 },
      },
    });
    if (!result.count) throw new ConflictException('Refresh and check delivery status');
    return { success: true };
  }

  retryLater(id: string, retryAt: string) {
    return this.prisma.scheduledPost.update({
      where: { id, status: 'sending', followUpText: { not: null } },
      data: { status: 'partial_retry', retryAt, retryCount: { increment: 1 } },
    });
  }

  /**
   * Updates the status of a post.
   */
  async updateStatus(
    id: string,
    status: 'done' | 'failed' | 'unconfirmed' | 'partial_failed' | 'partial_unknown',
  ): Promise<ScheduledPost> {
    return this.prisma.scheduledPost.update({
      where: { id, status: 'sending' },
      data: { status, retryAt: null },
    });
  }
}
