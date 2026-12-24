import {
  publicDetails,
  privateMessageId,
  readDetails,
  type TelegramDetails,
} from './support-content';
import { StudioException } from '../../common/errors/studio-error';
import type { Bot } from 'grammy';
import { safeJsonObjectParse } from '../../common/utils/json.util';
import { withDbRetry } from '../../database/db-retry';
import { Injectable } from '@nestjs/common';
import { Prisma, type SupportMessage } from '@prisma/client';
import { PrismaService } from '../../database/prisma.service';
import { LiveEventsService } from '../../common/live/live-events.service';
import type { SupportMessageEntity, SupportThreadEntity } from './support.entity';

/**
 * Model managing SupportMessage entities via Prisma.
 */
@Injectable()
export class SupportModel {
  constructor(
    private readonly prisma: PrismaService,
    private readonly live: LiveEventsService,
  ) {}

  private toEntity(r: SupportMessage): SupportMessageEntity {
    return {
      id: r.id,
      bot_id: r.botId,
      telegram_id: Number(r.telegramId),
      user_message_id: privateMessageId(r),
      telegram: publicDetails(r),
      admin_chat_id: r.adminChatId ? Number(r.adminChatId) : null,
      forum_topic_id: r.forumTopicId,
      direction: r.direction,
      sender_name: r.senderName,
      message_text: r.messageText,
      media_type: r.mediaType,
      created_at: r.createdAt,
    };
  }

  /**
   * Lists support messages for a bot.
   */
  async listMessages(
    botId: string,
    limit = 500,
    telegramId?: number,
  ): Promise<SupportMessageEntity[]> {
    const member =
      telegramId === undefined ? Prisma.empty : Prisma.sql`AND telegram_id=${BigInt(telegramId)}`;
    const rows = await this.prisma.$queryRaw<SupportMessage[]>`
      SELECT id,bot_id AS botId,telegram_id AS telegramId,user_message_id AS userMessageId,
        admin_chat_id AS adminChatId,forum_topic_id AS forumTopicId,direction,sender_name AS senderName,
        message_text AS messageText,media_type AS mediaType,telegram_json AS telegramJson,created_at AS createdAt
      FROM support_messages WHERE bot_id=${botId} ${member}
      ORDER BY created_at DESC,rowid DESC LIMIT ${limit}`;
    return rows.map((r) => this.toEntity(r));
  }

  /**
   * Return one row per conversation. Row order resolves same-millisecond ties
   * consistently with the draft history, even when an operator replied last.
   */
  async listThreads(botId: string): Promise<SupportThreadEntity[]> {
    const threads = await this.prisma.$queryRaw<
      Array<
        Omit<
          SupportThreadEntity,
          'telegram_id' | 'message_count' | 'unanswered_count' | 'unread'
        > & {
          unread: bigint;
          telegram_id: bigint;
          message_count: bigint;
          unanswered_count: bigint;
        }
      >
    >`
      WITH ranked AS (
        SELECT rowid AS seq, telegram_id,direction,created_at,read_at,media_type, row_number() OVER recent AS pos,
          sum(CASE WHEN direction='out' AND coalesce(media_type,'')!='deleted' THEN 1 ELSE 0 END)
            OVER recent AS newer_replies
        FROM support_messages WHERE bot_id=${botId}
        WINDOW recent AS (PARTITION BY telegram_id ORDER BY created_at DESC,rowid DESC)
      ), totals AS (
        SELECT telegram_id, max(CASE WHEN pos=1 THEN seq END) AS latest,count(*) AS message_count,
          min(created_at) AS first_activity, max(read_at) AS read_at,
          max(CASE WHEN direction='in' THEN created_at END) AS last_incoming,
          max(CASE WHEN direction='out' AND coalesce(media_type,'')!='deleted' THEN created_at END) AS last_reply,
          sum(CASE WHEN direction='in' AND newer_replies=0 THEN 1 ELSE 0 END) AS unanswered_count
        FROM ranked GROUP BY telegram_id
      )
      SELECT t.telegram_id,t.message_count,t.unanswered_count,t.first_activity,t.read_at,t.last_incoming,t.last_reply,
        m.id AS latest_id,(m.marked_unread=1 OR (m.direction='in' AND m.read_at IS NULL)) AS unread,
        m.created_at AS last_activity,m.message_text AS last_message,m.media_type AS last_media_type,
        (SELECT n.sender_name FROM support_messages n
          WHERE n.bot_id=${botId} AND n.telegram_id=t.telegram_id AND n.direction='in'
            AND n.sender_name IS NOT NULL AND trim(n.sender_name)<>''
          ORDER BY n.created_at DESC,n.rowid DESC LIMIT 1) AS sender_name
      FROM totals t JOIN support_messages m ON m.rowid=t.latest
      ORDER BY (t.unanswered_count > 0) DESC,m.created_at DESC,m.rowid DESC`;
    return threads.map((row) => ({
      ...row,
      telegram_id: Number(row.telegram_id),
      unread: Boolean(row.unread),
      message_count: Number(row.message_count),
      unanswered_count: Number(row.unanswered_count),
    }));
  }

  /** Compare every selected head before writing. A new arrival aborts the whole batch. */
  async changeThreads(
    botId: string,
    action: 'read' | 'unread' | 'delete',
    threads: { telegramId: number; latestId: string }[],
  ) {
    // Drive the lookup by the selected IDs, even for a large message archive.
    const batch = JSON.stringify(threads);
    const selection = Prisma.sql`SELECT m.telegram_id FROM json_each(${batch}) j
      CROSS JOIN support_messages m ON m.id=json_extract(j.value,'$.latestId')
      WHERE m.bot_id=${botId} AND m.telegram_id=json_extract(j.value,'$.telegramId')
      AND m.rowid=(SELECT n.rowid FROM support_messages n
        WHERE n.bot_id=m.bot_id AND n.telegram_id=m.telegram_id
        ORDER BY n.created_at DESC,n.rowid DESC LIMIT 1)`;
    await this.prisma.$transaction(async (tx) => {
      const rows = await tx.$queryRaw<{ telegram_id: bigint }[]>(selection);
      if (rows.length !== threads.length)
        throw new StudioException('SUPPORT_CHANGED', 'Conversation changed', 409);
      if (action === 'delete') {
        // The support_replies foreign key also retires staff card mappings.
        await tx.$executeRaw`DELETE FROM support_messages WHERE bot_id=${botId}
          AND telegram_id IN (SELECT json_extract(value,'$.telegramId') FROM json_each(${batch}))`;
      } else {
        const state =
          action === 'read'
            ? Prisma.sql`read_at=${new Date().toISOString()}, marked_unread=0`
            : Prisma.sql`marked_unread=1`;
        await tx.$executeRaw`UPDATE support_messages SET ${state} WHERE bot_id=${botId}
          AND id IN (SELECT json_extract(value,'$.latestId') FROM json_each(${batch}))`;
      }
    });
    this.live.emit('support', botId);
    return { count: threads.length };
  }

  /**
   * Creates a new support message.
   */
  async createMessage(
    data: {
      botId: string;
      telegramId: number | bigint;
      userMessageId?: number | null;
      adminChatId?: number | bigint | null;
      forumTopicId?: number | null;
      direction: 'in' | 'out';
      senderName?: string | null;
      messageText?: string | null;
      mediaType?: string | null;
      telegram?: TelegramDetails;
    },
    enqueue?: (tx: Prisma.TransactionClient, id: string) => Promise<void>,
  ): Promise<SupportMessageEntity> {
    const insert = (tx: Prisma.TransactionClient) =>
      tx.supportMessage.create({
        data: {
          botId: data.botId,
          telegramId: BigInt(data.telegramId),
          userMessageId: data.userMessageId ?? null,
          adminChatId: data.adminChatId ? BigInt(data.adminChatId) : null,
          forumTopicId: data.forumTopicId ?? null,
          direction: data.direction,
          senderName: data.senderName ?? null,
          messageText: data.messageText ?? null,
          mediaType: data.mediaType ?? null,
          telegramJson: data.telegram ? JSON.stringify(data.telegram) : null,
          createdAt: new Date().toISOString(),
        },
      });
    const created = enqueue
      ? await this.prisma.$transaction(async (tx) => {
          const row = await insert(tx);
          await enqueue(tx, row.id);
          return row;
        })
      : await insert(this.prisma);
    this.live.emit('support', data.botId);
    return this.toEntity(created);
  }

  /** Save each delivered card/attachment immediately so partial sends remain replyable. */
  async recordRelay(
    botId: string,
    messageId: string,
    admin: number,
    status: TelegramDetails['relay'],
    adminMessageId?: number,
  ) {
    await withDbRetry(
      () =>
        this.prisma.$transaction(async (tx) => {
          if (adminMessageId !== undefined) {
            await tx.supportReply.create({
              data: {
                botId,
                adminChatId: BigInt(admin),
                adminMessageId,
                messageId,
              },
            });
          }
          // Patch only the relay flag. A simultaneous reaction may have updated other fields.
          await tx.$executeRaw`UPDATE support_messages
        SET telegram_json=json_patch(coalesce(telegram_json,'{}'),json_object('relay',${status ?? null}))
        WHERE bot_id=${botId} AND id=${messageId} AND direction='in'`;
        }),
      'support relay',
    );
    this.live.emit('support', botId);
  }

  async getAsset(botId: string, id: string, kind: string) {
    const asset = await this.prisma.mediaAsset.findFirst({ where: { botId, id, kind } });
    if (!asset) throw new StudioException('SUPPORT_FILE', 'Missing library asset', 404);
    return asset.value;
  }

  async getMessage(botId: string, id: string, telegramId?: number) {
    const row = await this.prisma.supportMessage.findFirst({
      where: { botId, id, telegramId: telegramId === undefined ? undefined : BigInt(telegramId) },
    });
    if (!row || readDetails(row).deleted)
      throw new StudioException('SUPPORT_TARGET', 'Message unavailable', 404);
    return row;
  }

  async updateMessage(row: SupportMessage, telegram: TelegramDetails, text?: string | null) {
    await this.prisma.supportMessage.update({
      where: { id: row.id, botId: row.botId },
      data: {
        telegramJson: JSON.stringify(telegram),
        messageText: text,
        ...(telegram.deleted ? { mediaType: 'deleted' } : {}),
      },
    });
    this.live.emit('support', row.botId);
  }

  async staffReplyId(botId: string, admin: number, mid: number, uid: number) {
    const entry = await this.prisma.supportReply.findFirst({
      where: {
        botId,
        adminChatId: BigInt(admin),
        adminMessageId: mid,
        message: { botId, telegramId: BigInt(uid) },
      },
      include: { message: true },
    });
    if (!entry || readDetails(entry.message).deleted) return undefined;
    return privateMessageId(entry.message) ?? undefined;
  }

  async hasIncoming(botId: string, uid: number, mid: number) {
    return !!(await this.prisma.supportMessage.findFirst({
      where: { botId, direction: 'in', telegramId: BigInt(uid), userMessageId: mid },
      select: { id: true },
    }));
  }

  async replyTarget(botId: string, admin: number, mid: number) {
    const rows = await this.prisma.$queryRaw<
      { uid: bigint }[]
    >`SELECT m.telegram_id AS uid FROM support_replies r JOIN support_messages m ON m.id=r.message_id AND m.bot_id=r.bot_id AND m.admin_chat_id=r.admin_chat_id
    WHERE r.bot_id=${botId} AND r.admin_chat_id=${BigInt(admin)} AND r.admin_message_id=${mid}`;
    return rows.length === 1 ? Number(rows[0].uid) : 0;
  }

  async groupReplies(botId: string) {
    const row = await this.prisma.botModule.findUnique({
      where: { botId_moduleKey: { botId, moduleKey: 'support' } },
    });
    return (
      row?.isEnabled === 1 &&
      safeJsonObjectParse(row.configJson, {}, 'support').groupReplies === true
    );
  }

  async activeAdminChat(botId: string) {
    const module = await this.prisma.botModule.findUnique({
      where: { botId_moduleKey: { botId, moduleKey: 'support' } },
    });
    if (module?.isEnabled !== 1) return 0;
    const config = safeJsonObjectParse(module.configJson, {}, 'support:admin');
    const id = Number(config.adminChatId ?? 0);
    return Number.isSafeInteger(id) ? id : 0;
  }

  /** An old administrator must not continue receiving copies after the group changes. */
  async findLatestTopicForUser(botId: string, telegramId: number | bigint) {
    const chat = await this.activeAdminChat(botId);
    if (!chat || (await this.groupReplies(botId))) return null;
    const row = await this.prisma.supportTopic.findUnique({
      where: {
        botId_adminChatId_telegramId: {
          botId,
          adminChatId: BigInt(chat),
          telegramId: BigInt(telegramId),
        },
      },
    });
    return row ? { admin_chat_id: chat, forum_topic_id: row.forumTopicId } : null;
  }

  async findTopicUser(botId: string, adminChatId: number, forumTopicId: number) {
    const row = await this.prisma.supportTopic.findUnique({
      where: {
        botId_adminChatId_forumTopicId: { botId, adminChatId: BigInt(adminChatId), forumTopicId },
      },
    });
    return row ? Number(row.telegramId) : null;
  }

  /**
   * Gets conversation history for copilot draft generation.
   */
  async getThreadHistory(
    botId: string,
    telegramId: number | bigint,
    limit = 10,
  ): Promise<Array<{ direction: string; message_text: string }>> {
    const rows = await this.prisma.$queryRaw<Array<{ direction: string; message_text: string }>>`
      SELECT direction,message_text FROM support_messages
      WHERE bot_id=${botId} AND telegram_id=${BigInt(telegramId)} AND message_text IS NOT NULL
      ORDER BY created_at DESC,rowid DESC LIMIT ${limit}`;
    return rows.reverse();
  }

  private readonly pendingTopics = new Map<string, Promise<number>>();

  /** The bot and Mini App may contact the same help desk simultaneously. */
  async ensureTopic(
    bot: Bot,
    botId: string,
    adminChatId: number,
    telegramId: number,
    firstName: string,
    username: string | null,
  ): Promise<number> {
    const key = JSON.stringify([botId, adminChatId, telegramId]);
    const pending = this.pendingTopics.get(key);
    if (pending) return pending;
    const resolveTopic = async () => {
      const scope = { botId, adminChatId: BigInt(adminChatId), telegramId: BigInt(telegramId) };
      const row = await this.prisma.supportTopic.findUnique({
        where: { botId_adminChatId_telegramId: scope },
      });
      if (row) return row.forumTopicId;
      const title = username ? `@${username} (${telegramId})` : `${firstName} (${telegramId})`;
      const topic = await bot.api.createForumTopic(adminChatId, title.slice(0, 120));
      const forumTopicId = topic.message_thread_id;
      await withDbRetry(
        () => this.prisma.supportTopic.create({ data: { ...scope, forumTopicId } }),
        'Save support topic',
      );
      return forumTopicId;
    };
    const work = resolveTopic().finally(() => this.pendingTopics.delete(key));
    this.pendingTopics.set(key, work);
    return work;
  }
}
