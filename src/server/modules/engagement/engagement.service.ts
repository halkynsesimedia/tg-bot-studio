import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import type { Prisma } from '@prisma/client';
import { PrismaService } from '../../database/prisma.service';
import { withDbRetry } from '../../database/db-retry';

/**
 * Quiz definition. Scores, answer receipts and poll IDs are stored separately.
 * @interface QuizDefinition
 * @property {string} id - Unique quiz identifier (slug).
 * @property {string} question - Quiz question text.
 * @property {string[]} options - Answer options.
 * @property {number} correctOptionId - Zero-based index of the correct option.
 * @property {number} points - Points awarded per correct answer.
 * @property {boolean} [isAnonymous] - Poll anonymity (default false for scoring).
 */
export interface QuizDefinition {
  id: string;
  question: string;
  options: string[];
  correctOptionId: number;
  points: number;
  isAnonymous?: boolean;
}

async function award(
  tx: Prisma.TransactionClient,
  botId: string,
  telegramId: bigint,
  points: number,
) {
  if (!Number.isSafeInteger(points) || points < 0 || points > 2147483647)
    throw new BadRequestException('Invalid reward amount');
  if (!points) return;
  await tx.botUser.upsert({
    where: { botId_telegramId: { botId, telegramId } },
    create: { botId, telegramId, points },
    update: { points: { increment: points } },
  });
}

@Injectable()
export class EngagementService {
  constructor(private readonly prisma: PrismaService) {}

  async listQuizzes(botId: string): Promise<QuizDefinition[]> {
    const rows = await this.prisma.quiz.findMany({ where: { botId }, orderBy: { id: 'asc' } });
    return rows.map((row) => JSON.parse(row.definition) as QuizDefinition);
  }

  async createQuiz(botId: string, data: Omit<QuizDefinition, 'id'>): Promise<QuizDefinition> {
    if (
      !data.question.trim() ||
      !Array.isArray(data.options) ||
      data.options.length < 2 ||
      data.options.some((o) => typeof o !== 'string' || !o.trim()) ||
      !Number.isInteger(data.correctOptionId) ||
      data.correctOptionId < 0 ||
      data.correctOptionId >= data.options.length ||
      !Number.isSafeInteger(data.points) ||
      data.points < 0 ||
      data.points > 2147483647
    )
      throw new BadRequestException('Choose a correct answer and a nonnegative integer reward');
    const quiz = { ...data, id: 'quiz_' + randomUUID() };
    await this.prisma.quiz.create({
      data: { id: quiz.id, botId, definition: JSON.stringify(quiz) },
    });
    return quiz;
  }

  async removeQuiz(botId: string, id: string) {
    const deleted = await this.prisma.quiz.deleteMany({ where: { botId, id } });
    if (!deleted.count) throw new NotFoundException(`Quiz ${id} not found`);
  }

  async trackPoll(botId: string, quizId: string, pollId: string) {
    await this.prisma.quizPoll.create({ data: { botId, quizId, pollId } });
  }

  /** Persisting the poll binding lets a delayed answer survive a process restart. */
  async recordAnswer(botId: string, pollId: string, userId: number, options: number[]) {
    if (options.length !== 1) return false;
    const telegramId = BigInt(userId);
    return withDbRetry(
      () =>
        this.prisma.$transaction(async (tx) => {
          const poll = await tx.quizPoll.findUnique({
            where: { botId_pollId: { botId, pollId } },
            include: { quiz: true },
          });
          if (!poll) return false;
          const quiz = JSON.parse(poll.quiz.definition) as QuizDefinition;
          if (quiz.correctOptionId !== options[0]) return false;
          const claimed = await tx.$executeRaw`INSERT INTO quiz_answers(bot_id,poll_id,telegram_id)
        VALUES (${botId},${pollId},${telegramId}) ON CONFLICT DO NOTHING`;
          if (!claimed) return false;
          const quizId = poll.quizId;
          await tx.quizScore.upsert({
            where: { botId_quizId_telegramId: { botId, quizId, telegramId } },
            create: { botId, quizId, telegramId, correct: 1 },
            update: { correct: { increment: 1 } },
          });
          await award(tx, botId, telegramId, quiz.points);
          return true;
        }),
      'quiz answer',
    );
  }

  async getScoreboard(
    botId: string,
    quizId: string,
    take?: number,
  ): Promise<Record<string, number>> {
    const rows = await this.prisma.quizScore.findMany({
      where: { botId, quizId },
      orderBy: [{ correct: 'desc' }, { telegramId: 'asc' }],
      take,
    });
    return Object.fromEntries(rows.map((row) => [String(row.telegramId), row.correct]));
  }

  async getReactionSummary(botId: string): Promise<Record<string, number>> {
    const rows = await this.prisma.reactionCount.findMany({ where: { botId } });
    return Object.fromEntries(rows.map((row) => [row.emoji, row.count]));
  }

  /** Count a user's first addition of an emoji to a message. Toggling or replaying
   * an update cannot award points twice. Anonymous reactions have no actor. */
  async recordReaction(
    botId: string,
    chatId: number,
    messageId: number,
    userId: number,
    emoji: string,
    points: number,
  ) {
    const telegramId = BigInt(userId);
    return withDbRetry(
      () =>
        this.prisma.$transaction(async (tx) => {
          const claimed =
            await tx.$executeRaw`INSERT INTO reaction_credits(bot_id,chat_id,message_id,telegram_id,emoji)
        VALUES (${botId},${String(chatId)},${messageId},${telegramId},${emoji}) ON CONFLICT DO NOTHING`;
          if (!claimed) return false;
          await tx.reactionCount.upsert({
            where: { botId_emoji: { botId, emoji } },
            create: { botId, emoji, count: 1 },
            update: { count: { increment: 1 } },
          });
          await award(tx, botId, telegramId, points);
          return true;
        }),
      'reaction credit',
    );
  }
}
