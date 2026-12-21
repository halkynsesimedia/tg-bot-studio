import { randomUUID } from 'node:crypto';
import { Prisma } from '@prisma/client';
import { collection } from '../achievements/achievement.service';
import { socialScore } from '../social-rating/social-score';
import { Injectable, NotFoundException, type OnModuleInit } from '@nestjs/common';
import { normalizedTags } from './knowledge-index';
export interface KnowledgePart {
  idx: number;
  content: string;
  vectorJson: string | null;
}
import { PrismaService } from '../../database/prisma.service';
import type { AiChatHistoryMessage, AiKnowledgeDocEntity } from './ai.entity';

function spontaneousQuota(bot: string, chat: string, now: number, perHour?: number | string) {
  const requested =
    typeof perHour === 'string' && perHour.trim() !== '' ? Number(perHour) : perHour;
  const limit =
    typeof requested === 'number' && requested >= 1 && requested <= 20 ? Math.floor(requested) : 2;
  const hourAgo = new Date(now - 60 * 60_000).toISOString();
  const pauseCutoff = new Date(now - Math.floor((60 * 60_000) / limit)).toISOString();
  return Prisma.sql`(SELECT COUNT(*) < ${limit} AND COALESCE(MAX(created_at) < ${pauseCutoff}, 1)
    FROM group_ai_usage WHERE bot_id=${bot} AND chat_id=${chat}
    AND created_at>=${hourAgo} AND post_key LIKE 'initiative:%')`;
}

/**
 * Model managing AiChatHistory and AiKnowledgeDoc entities via Prisma.
 */
@Injectable()
export class AiModel implements OnModuleInit {
  constructor(private readonly prisma: PrismaService) {}

  /** Fold historical tags with the same Unicode rules as the editor before serving requests. */
  async onModuleInit() {
    for (;;) {
      const legacy = await this.prisma.aiKnowledgeDoc.findMany({
        where: { revision: 'legacy' },
        select: { id: true, tags: true },
        take: 100,
      });
      if (!legacy.length) return;
      await this.prisma.$transaction(async (tx) => {
        for (const row of legacy) {
          await tx.aiKnowledgeDoc.update({
            where: { id: row.id, revision: 'legacy' },
            data: {
              revision: randomUUID(),
              labels: { create: normalizedTags(row.tags).map((tag) => ({ tag })) },
            },
          });
        }
      });
    }
  }

  async knowledgeVersion(botId: string) {
    return (
      (
        await this.prisma.bot.findUnique({
          where: { id: botId },
          select: { knowledgeVersion: true },
        })
      )?.knowledgeVersion ?? null
    );
  }
  private eligible(botId: string, tags: string[]): Prisma.AiKnowledgeDocWhereInput {
    return {
      botId,
      revision: { not: 'legacy' },
      labels: tags.length
        ? { some: { tag: { in: tags } } }
        : { none: { tag: { startsWith: 'group:' } } },
    };
  }

  async *vectorPages(botId: string, tags: string[]) {
    let cursor: { id: string; docId: string; idx: number } | undefined;
    for (;;) {
      const tail: Prisma.AiKnowledgeChunkWhereInput = cursor
        ? {
            OR: [
              { docId: { gt: cursor.docId } },
              { docId: cursor.docId, idx: { gt: cursor.idx } },
              { docId: cursor.docId, idx: cursor.idx, id: { gt: cursor.id } },
            ],
          }
        : {};
      const page = await this.prisma.aiKnowledgeChunk.findMany({
        where: { botId, doc: this.eligible(botId, tags), vectorJson: { not: null }, ...tail },
        orderBy: [{ docId: 'asc' }, { idx: 'asc' }, { id: 'asc' }],
        take: 256,
        select: { id: true, docId: true, idx: true, vectorJson: true },
      });
      if (!page.length) return;
      yield page;
      if (page.length < 256) return;
      cursor = page.at(-1);
    }
  }

  async matchedChunks(botId: string, tags: string[], ids: string[]) {
    if (!ids.length) return [];
    return this.prisma.aiKnowledgeChunk.findMany({
      where: { botId, id: { in: ids }, doc: this.eligible(botId, tags) },
      select: { id: true, docId: true, content: true, doc: { select: { title: true } } },
    });
  }

  async *documentPages(botId: string, tags: string[]) {
    let cursor: { id: string; createdAt: string } | undefined;
    for (;;) {
      const tail: Prisma.AiKnowledgeDocWhereInput = cursor
        ? {
            OR: [
              { createdAt: { lt: cursor.createdAt } },
              { createdAt: cursor.createdAt, id: { lt: cursor.id } },
            ],
          }
        : {};
      const page = await this.prisma.aiKnowledgeDoc.findMany({
        where: { ...this.eligible(botId, tags), ...tail },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: 32,
      });
      if (!page.length) return;
      yield page;
      if (page.length < 32) return;
      cursor = page.at(-1);
    }
  }

  async groupProfile(bot: string, chat: string, user: string) {
    const [score, rows] = await Promise.all([
      socialScore(this.prisma, bot, chat, user),
      collection(this.prisma, bot, chat, user, false),
    ]);
    return {
      score,
      opened: rows.filter((r) => r.unlocked).length,
      total: rows.length,
      achievements: rows.map((r) => ({
        title: r.title,
        condition: r.condition,
        value: r.value,
        target: r.threshold,
        remaining: r.unlocked ? 0 : Math.max(0, r.threshold - r.value),
        unlocked: !!r.unlocked,
      })),
    };
  }

  async usernameCandidate(bot: string, username: string) {
    const rows = await this.prisma.$queryRaw<
      { id: bigint }[]
    >`SELECT telegram_id AS id FROM bot_users
      WHERE bot_id=${bot} AND username=${username} COLLATE NOCASE ORDER BY last_seen_at DESC LIMIT 1`;
    return rows[0] ? Number(rows[0].id) : undefined;
  }

  async spontaneousAvailable(bot: string, chat: string, perHour?: number) {
    const [row] = await this.prisma.$queryRaw<{ available: number }[]>`
      SELECT ${spontaneousQuota(bot, chat, Date.now(), perHour)} AS available`;
    return Boolean(row.available);
  }

  async startGroupCall(
    a: {
      bot: string;
      chat: string;
      user: number;
      message: number;
      postKey?: string;
      spontaneous?: boolean;
      perHour?: number;
    },
    model: string,
  ) {
    const id = randomUUID();
    if (a.spontaneous) {
      const now = Date.now();
      const reserved = await this.prisma.$executeRaw`INSERT OR IGNORE INTO group_ai_usage
        (id,bot_id,chat_id,user_id,message_id,model,created_at,status,post_key)
        SELECT ${id},${a.bot},${a.chat},${String(a.user)},${a.message},${model},${new Date(now).toISOString()},'pending',${'initiative:' + a.message}
        WHERE ${spontaneousQuota(a.bot, a.chat, now, a.perHour)}`;
      return reserved ? id : null;
    }
    const inserted = await this.prisma
      .$executeRaw`INSERT INTO group_ai_usage(id,bot_id,chat_id,user_id,message_id,model,created_at,status,post_key)
      VALUES(${id},${a.bot},${a.chat},${String(a.user)},${a.message},${model},${new Date().toISOString()},'pending',${a.postKey ?? null})
      ON CONFLICT DO NOTHING`;
    return inserted ? id : null;
  }

  async endGroupCall(
    id: string,
    usage: { prompt_tokens?: number; completion_tokens?: number } | null,
    error: boolean,
  ) {
    await this.prisma
      .$executeRaw`UPDATE group_ai_usage SET status=${error ? 'error' : 'ok'},prompt_tokens=${usage?.prompt_tokens ?? null},completion_tokens=${usage?.completion_tokens ?? null} WHERE id=${id}`;
  }

  async groupUsage(bot: string, since: string) {
    const rows = await this.prisma.$queryRaw<
      {
        user: string;
        chat: string;
        model: string;
        requests: bigint;
        errors: bigint;
        missing: bigint;
        input: bigint;
        output: bigint;
      }[]
    >`
      SELECT user_id user,chat_id chat,model,COUNT(*) requests,SUM(status='error') errors,
        SUM(prompt_tokens IS NULL OR completion_tokens IS NULL) missing,
        COALESCE(SUM(prompt_tokens),0) input,COALESCE(SUM(completion_tokens),0) output
      FROM group_ai_usage WHERE bot_id=${bot} AND created_at>=${since}
      GROUP BY chat_id,user_id,model ORDER BY requests DESC,user_id`;
    return rows.map((r) => ({
      ...r,
      requests: Number(r.requests),
      errors: Number(r.errors),
      missing: Number(r.missing),
      input: Number(r.input),
      output: Number(r.output),
    }));
  }

  /**
   * Loads persisted conversation turns for a user from Prisma.
   */
  async getHistory(
    botId: string,
    telegramId: number | bigint,
    limit = 10,
  ): Promise<AiChatHistoryMessage[]> {
    const rows = await this.prisma.aiChatHistory.findMany({
      where: {
        botId,
        telegramId: BigInt(telegramId),
      },
      orderBy: { createdAt: 'desc' },
      take: limit,
      select: {
        role: true,
        content: true,
      },
    });

    return rows.reverse().map((r) => ({
      role: r.role as 'system' | 'user' | 'assistant',
      content: r.content,
    }));
  }

  /**
   * Appends a message to persistent chat history and returns its row id
   * (used to attach usage metrics afterwards).
   */
  async saveMessage(
    botId: string,
    telegramId: number | bigint,
    role: 'user' | 'assistant',
    content: string,
  ): Promise<string> {
    const created = await this.prisma.aiChatHistory.create({
      data: {
        botId,
        telegramId: BigInt(telegramId),
        role,
        content,
        createdAt: new Date().toISOString(),
      },
      select: { id: true },
    });
    return created.id;
  }

  /**
   * Lists all knowledge documents for a bot.
   */
  async listDocs(botId: string): Promise<AiKnowledgeDocEntity[]> {
    const rows = await this.prisma.aiKnowledgeDoc.findMany({
      where: { botId },
      orderBy: { createdAt: 'desc' },
    });
    return rows.map((r) => ({
      id: r.id,
      bot_id: r.botId,
      title: r.title,
      content: r.content,
      tags: r.tags,
      created_at: r.createdAt,
    }));
  }

  /**
   * Adds a new knowledge document.
   */
  async addDoc(
    botId: string,
    title: string,
    content: string,
    tags?: string,
    chunks: KnowledgePart[] = [],
  ) {
    const id = randomUUID();
    await this.prisma.$transaction(
      async (tx) => {
        await tx.aiKnowledgeDoc.create({
          data: {
            id,
            botId,
            title,
            content,
            tags: tags ?? null,
            createdAt: new Date().toISOString(),
            revision: randomUUID(),
            labels: { create: normalizedTags(tags).map((tag) => ({ tag })) },
          },
        });
        await this.writeChunks(tx, botId, id, chunks);
      },
      { timeout: 30000 },
    );
    return { id };
  }

  async updateDoc(
    botId: string,
    docId: string,
    title: string,
    content: string,
    tags?: string,
    chunks: KnowledgePart[] = [],
  ) {
    await this.prisma.$transaction(
      async (tx) => {
        const updated = await tx.aiKnowledgeDoc.updateMany({
          where: { id: docId, botId },
          data: { title, content, tags: tags ?? null, revision: randomUUID() },
        });
        if (!updated.count) throw new NotFoundException('Unknown document');
        await tx.aiKnowledgeTag.deleteMany({ where: { docId } });
        const labels = normalizedTags(tags).map((tag) => ({ docId, tag }));
        if (labels.length) await tx.aiKnowledgeTag.createMany({ data: labels });
        await this.writeChunks(tx, botId, docId, chunks);
      },
      { timeout: 30000 },
    );
  }

  async removeDoc(botId: string, docId: string) {
    await this.prisma.$transaction(async (tx) => {
      const removed = await tx.aiKnowledgeDoc.deleteMany({ where: { id: docId, botId } });
      if (removed.count) await this.bump(tx, botId);
    });
  }

  private async bump(tx: Prisma.TransactionClient, botId: string) {
    await tx.bot.update({
      where: { id: botId },
      data: { knowledgeVersion: randomUUID() },
      select: { id: true },
    });
  }

  private async writeChunks(
    tx: Prisma.TransactionClient,
    botId: string,
    docId: string,
    chunks: KnowledgePart[],
  ) {
    await tx.aiKnowledgeChunk.deleteMany({ where: { botId, docId } });
    const createdAt = new Date().toISOString();
    for (let i = 0; i < chunks.length; i += 100) {
      await tx.aiKnowledgeChunk.createMany({
        data: chunks.slice(i, i + 100).map((chunk) => ({ ...chunk, botId, docId, createdAt })),
      });
    }
    await this.bump(tx, botId);
  }

  /** A delayed reindex must not restore content from a removed or replaced document. */
  async replaceChunks(botId: string, docId: string, chunks: KnowledgePart[], revision: string) {
    return this.prisma.$transaction(
      async (tx) => {
        const current = await tx.aiKnowledgeDoc.updateMany({
          where: { id: docId, botId, revision },
          data: { revision: randomUUID() },
        });
        if (!current.count) return false;
        await this.writeChunks(tx, botId, docId, chunks);
        return true;
      },
      { timeout: 30000 },
    );
  }

  /**
   * Number of indexed chunks for a bot (0 = semantic index missing).
   */
  async countChunks(botId: string): Promise<number> {
    return this.prisma.aiKnowledgeChunk.count({ where: { botId } });
  }

  /**
   * Records per-request AI usage metrics alongside the chat turn.
   */
  async recordMetrics(
    historyId: string | null,
    metrics: {
      promptTokens?: number;
      completionTokens?: number;
      latencyMs?: number;
      isError?: boolean;
    },
  ): Promise<void> {
    if (historyId === null) return;
    await this.prisma.aiChatHistory
      .update({
        where: { id: historyId },
        data: {
          promptTokens: metrics.promptTokens ?? null,
          completionTokens: metrics.completionTokens ?? null,
          latencyMs: metrics.latencyMs ?? null,
          isError: metrics.isError ?? false,
        },
      })
      .catch(() => undefined);
  }

  /**
   * Aggregate AI usage for a bot over the trailing window (days).
   */
  async usageSummary(
    botId: string,
    days: number,
  ): Promise<{
    requests: number;
    errors: number;
    promptTokens: number;
    completionTokens: number;
    avgLatencyMs: number;
  }> {
    const since = new Date(Date.now() - days * 86_400_000).toISOString();
    const rows = await this.prisma.aiChatHistory.findMany({
      where: { botId, createdAt: { gte: since } },
      select: {
        role: true,
        promptTokens: true,
        completionTokens: true,
        latencyMs: true,
        isError: true,
      },
    });
    const assistantTurns = rows.filter((row) => row.role === 'assistant');
    const promptTokens = assistantTurns.reduce((sum, row) => sum + (row.promptTokens ?? 0), 0);
    const completionTokens = assistantTurns.reduce(
      (sum, row) => sum + (row.completionTokens ?? 0),
      0,
    );
    const latencies = assistantTurns.map((row) => row.latencyMs ?? 0).filter((ms) => ms > 0);
    return {
      requests: assistantTurns.length,
      errors: assistantTurns.filter((row) => row.isError).length,
      promptTokens,
      completionTokens,
      avgLatencyMs:
        latencies.length > 0
          ? Math.round(latencies.reduce((sum, ms) => sum + ms, 0) / latencies.length)
          : 0,
    };
  }
}
