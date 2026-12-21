import { SIMULATOR_GROUP_ID } from '../../common/utils/chat-targets.util';
import { Injectable } from '@nestjs/common';
import { Prisma, type ScoreSchedule } from '@prisma/client';
import { PrismaService } from '../../database/prisma.service';
import type { LeaderboardEntryEntity } from './message-score.entity';

/**
 * Model managing ChatActivity and ScoreSchedule entities via Prisma.
 */
@Injectable()
export class MessageScoreModel {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Records one activity event for a member in a chat.
   */
  async recordActivity(
    botId: string,
    chatId: string,
    telegramId: number | bigint,
    flags: { reply: boolean; media: boolean },
  ): Promise<void> {
    const day = new Date().toISOString().slice(0, 10);
    const tid = BigInt(telegramId);

    await this.prisma.$executeRaw`
      INSERT INTO chat_activity (bot_id,chat_id,telegram_id,day,message_count,reply_count,media_count)
      VALUES (${botId},${chatId},${tid},${day},1,${Number(flags.reply)},${Number(flags.media)})
      ON CONFLICT(bot_id,chat_id,telegram_id,day) DO UPDATE SET
        message_count=message_count+1,reply_count=reply_count+excluded.reply_count,media_count=media_count+excluded.media_count
    `;
  }

  /** Rank aggregates in SQLite, then enrich only the winners. */
  async getLeaderboard(
    botId: string,
    chatId: string | undefined,
    sinceDay: string,
    limit: number,
    weights: { message: number; reply: number; media: number },
  ): Promise<LeaderboardEntryEntity[]> {
    const safeLimit = Math.min(Math.max(Math.trunc(limit) || 10, 1), 50);

    const chat =
      chatId === undefined
        ? Prisma.sql`chat_id <> ${String(SIMULATOR_GROUP_ID)}`
        : Prisma.sql`chat_id = ${chatId}`;
    const groups = await this.prisma.$queryRaw<
      Array<{
        telegramId: bigint;
        messages: bigint;
        replies: bigint;
        media: bigint;
        score: number | bigint;
      }>
    >`
      SELECT telegram_id AS telegramId, SUM(message_count) AS messages, SUM(reply_count) AS replies,
          SUM(media_count) AS media,
          (SUM(message_count)*${weights.message}+SUM(reply_count)*${weights.reply}+SUM(media_count)*${weights.media}) AS score
      FROM chat_activity WHERE bot_id=${botId} AND day>=${sinceDay} AND ${chat}
      GROUP BY telegram_id ORDER BY score DESC, messages DESC, telegram_id ASC LIMIT ${safeLimit}
    `;

    if (groups.length === 0) return [];

    const telegramIds = groups.map((g) => g.telegramId);
    const users = await this.prisma.botUser.findMany({
      where: {
        botId,
        telegramId: { in: telegramIds },
      },
      select: {
        telegramId: true,
        username: true,
        firstName: true,
        lastName: true,
      },
    });

    const userMap = new Map(users.map((u) => [u.telegramId.toString(), u]));

    return groups.map((g) => {
      const messages = Number(g.messages);
      const replies = Number(g.replies);
      const media = Number(g.media);
      const score = Number(g.score);
      const user = userMap.get(g.telegramId.toString());

      return {
        telegram_id: Number(g.telegramId),
        username: user?.username ?? null,
        first_name: user?.firstName ?? null,
        last_name: user?.lastName ?? null,
        messages,
        replies,
        media,
        score,
      };
    });
  }

  /**
   * Deletes raw activity buckets older than cutoff day.
   */
  async pruneOldActivity(cutoffDay: string): Promise<void> {
    await this.prisma.chatActivity.deleteMany({
      where: {
        day: { lt: cutoffDay },
      },
    });
  }

  /**
   * Lists score schedules for a bot.
   */
  async listSchedules(botId: string): Promise<ScoreSchedule[]> {
    return this.prisma.scoreSchedule.findMany({
      where: { botId },
      orderBy: [{ status: 'desc' }, { runAt: 'asc' }],
    });
  }

  /**
   * Finds a score schedule by id.
   */
  async findScheduleById(botId: string, id: string): Promise<ScoreSchedule | null> {
    return this.prisma.scoreSchedule.findFirst({
      where: { botId, id },
    });
  }

  /**
   * Creates a score schedule.
   */
  async createSchedule(data: {
    botId: string;
    name: string;
    chatIdsJson: string;
    period: string;
    frequency: string;
    timeOfDay?: string | null;
    dayOfWeek?: number | null;
    runAt: string;
    topLimit: number;
    headerText?: string | null;
    rowTemplate?: string | null;
    footerText?: string | null;
    parseMode?: string | null;
    medals?: number;
    disableNotification?: number;
  }): Promise<ScoreSchedule> {
    return this.prisma.scoreSchedule.create({
      data: {
        botId: data.botId,
        name: data.name,
        chatIdsJson: data.chatIdsJson,
        period: data.period,
        frequency: data.frequency,
        timeOfDay: data.timeOfDay ?? '18:00',
        dayOfWeek: data.dayOfWeek ?? 1,
        runAt: data.runAt,
        topLimit: data.topLimit,
        headerText: data.headerText ?? null,
        rowTemplate: data.rowTemplate ?? null,
        footerText: data.footerText ?? null,
        parseMode: data.parseMode ?? 'HTML',
        medals: data.medals ?? 1,
        disableNotification: data.disableNotification ?? 0,
        status: 'active',
        createdAt: new Date().toISOString(),
      },
    });
  }

  /**
   * Updates an existing score schedule.
   */
  async updateSchedule(
    id: string,
    data: {
      name?: string;
      chatIdsJson?: string;
      period?: string;
      frequency?: string;
      timeOfDay?: string | null;
      dayOfWeek?: number | null;
      runAt?: string;
      topLimit?: number;
      headerText?: string | null;
      rowTemplate?: string | null;
      footerText?: string | null;
      parseMode?: string | null;
      medals?: number;
      disableNotification?: number;
      status?: string;
    },
  ): Promise<ScoreSchedule> {
    return this.prisma.scoreSchedule.update({
      where: { id },
      data: { ...data, revision: { increment: 1 }, deliveryJson: null },
    });
  }

  /**
   * Deletes a score schedule.
   */
  async deleteSchedule(id: string): Promise<void> {
    await this.prisma.scoreSchedule.delete({
      where: { id },
    });
  }

  /**
   * Finds due active schedules.
   */
  async findDueSchedules(nowIso: string): Promise<ScoreSchedule[]> {
    return this.prisma.scoreSchedule.findMany({
      where: {
        status: 'active',
        runAt: { lte: nowIso },
      },
    });
  }

  /**
   * Updates result after dispatching a schedule.
   */
  async recordRun(
    id: string,
    revision: number,
    data: {
      runAt: string;
      status: string;
      deliveryJson: string;
      lastResult: string | null;
      lastRunAt?: string;
    },
  ) {
    const updated = await this.prisma.scoreSchedule.updateMany({
      where: { id, revision },
      data: { ...data, revision: { increment: 1 } },
    });
    return updated.count === 1;
  }
}
