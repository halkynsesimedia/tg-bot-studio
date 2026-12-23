import { randomUUID } from 'node:crypto';
import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import type { Prisma, ScheduledPost } from '@prisma/client';
import { StudioException } from '../../common/errors/studio-error';
import type { PostContent } from './scheduler.model';

type Tx = Prisma.TransactionClient;
type Version = Pick<ScheduledPost, 'id' | 'revision' | 'status' | 'retryCount'>;

function checkSnapshot(rows: Version[], expected: unknown) {
  if (
    !Array.isArray(expected) ||
    !expected.length ||
    expected.some((v) => !v || typeof v.id !== 'string')
  )
    throw new BadRequestException('Missing schedule snapshot');
  const versions = new Map(expected.map((v) => [v.id, v]));
  if (
    rows.length !== expected.length ||
    rows.some((row) => {
      const seen = versions.get(row.id);
      return (
        !seen ||
        seen.status !== row.status ||
        seen.revision !== row.revision ||
        seen.retryCount !== row.retryCount
      );
    })
  )
    throw new StudioException(
      'PLAN_CHANGED',
      'Delivery changed. Refresh before trying again.',
      409,
    );
}

export async function changeBatch(
  tx: Tx,
  botId: string,
  id: string,
  expected: unknown,
  action: 'cancel' | 'retry' | 'merge' | 'edit',
  edit?: { targets: string[]; content: Partial<PostContent> },
) {
  const source = await tx.scheduledPost.findFirst({ where: { botId, id } });
  if (!source) throw new NotFoundException('Missing schedule');
  if (action === 'merge') {
    if (source.telegramJson) throw new ConflictException('Chat messages cannot be merged');
    if (!Array.isArray(expected) || expected.length < 2 || !expected.some((row) => row?.id === id))
      throw new BadRequestException('Select pending posts');
    const ids = expected.map((row) => String(row?.id));
    const rows = await tx.scheduledPost.findMany({
      where: { botId, id: { in: ids }, batchId: null, status: 'pending' },
    });
    checkSnapshot(rows, expected);
    if (rows.some((row) => row.telegramJson))
      throw new ConflictException('Chat messages cannot be merged');
    if (new Set(rows.map((row) => row.targetChatId)).size !== rows.length)
      throw new StudioException('PLAN_DUPLICATE', 'Select one post per chat.');
    return tx.scheduledPost.updateMany({
      where: { botId, id: { in: ids }, status: 'pending', batchId: null },
      data: { batchId: randomUUID(), revision: { increment: 1 } },
    });
  }
  const scope = source.batchId ? { botId, batchId: source.batchId } : { botId, id };
  const rows = await tx.scheduledPost.findMany({ where: scope });
  checkSnapshot(rows, expected);
  if (action === 'edit' && rows.some((row) => row.telegramJson))
    throw new ConflictException('Cancel the chat message and create another');
  if (action === 'cancel') {
    return tx.scheduledPost.updateMany({
      where: { ...scope, status: { in: ['pending', 'partial_retry'] } },
      data: { status: 'cancelled', retryAt: null, revision: { increment: 1 } },
    });
  }
  if (action === 'retry') {
    let count = 0;
    for (const partial of [false, true]) {
      const result = await tx.scheduledPost.updateMany({
        where: {
          ...scope,
          status: partial ? 'partial_failed' : 'failed',
          followUpText: partial ? { not: null } : null,
        },
        data: {
          status: partial ? 'partial_retry' : 'pending',
          retryCount: { increment: 1 },
          retryAt: null,
          revision: { increment: 1 },
        },
      });
      count += result.count;
    }
    return { count };
  }
  if (!edit || source.status !== 'pending')
    throw new ConflictException('Only pending posts can be edited');
  const { targets, content } = edit;
  const { files, ...fields } = content;
  const wanted = new Set(targets);
  const pending = rows.filter((row) => row.status === 'pending');
  if (rows.some((row) => row.status !== 'pending' && wanted.has(row.targetChatId)))
    throw new StudioException('PLAN_DUPLICATE', 'Target already has a delivery in this schedule.');
  const batchId = source.batchId ?? randomUUID();
  const keep = pending.filter((row) => wanted.has(row.targetChatId)).map((row) => row.id);
  const added = targets.filter((chat) => !pending.some((row) => row.targetChatId === chat));
  // Read the original files before removing a source that was deselected.
  const copies = added.length
    ? (files ??
      (await tx.scheduledPostFile.findMany({
        where: { postId: id },
        select: { data: true, fileName: true, mime: true, uploadId: true, position: true },
      })))
    : [];
  const removed = pending.filter((row) => !wanted.has(row.targetChatId)).map((row) => row.id);
  if (removed.length)
    await tx.scheduledPost.deleteMany({ where: { botId, id: { in: removed }, status: 'pending' } });
  if (keep.length) {
    await tx.scheduledPost.updateMany({
      where: { botId, id: { in: keep }, status: 'pending' },
      data: { ...fields, batchId, revision: { increment: 1 } },
    });
    if (files !== undefined) {
      await tx.scheduledPostFile.deleteMany({ where: { postId: { in: keep } } });
      for (const postId of keep)
        if (files.length)
          await tx.scheduledPostFile.createMany({
            data: files.map((file) => ({ ...file, postId })),
          });
    }
  }
  for (const targetChatId of added) {
    await tx.scheduledPost.create({
      data: {
        botId,
        batchId,
        targetChatId,
        status: 'pending',
        messageText: source.messageText,
        mediaUrl: source.mediaUrl,
        buttonsJson: source.buttonsJson,
        scheduledAt: source.scheduledAt,
        ...fields,
        files: copies.length ? { create: copies } : undefined,
      },
    });
  }
  return { count: keep.length + added.length };
}
