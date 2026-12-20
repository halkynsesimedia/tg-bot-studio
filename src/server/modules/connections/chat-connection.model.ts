import { safeJsonObjectParse } from '../../common/utils/json.util';
import { Injectable, NotFoundException, ConflictException } from '@nestjs/common';
import type { ChatConnection } from '@prisma/client';
import { PrismaService } from '../../database/prisma.service';
import type { BotGroupEntity } from './chat-connection.entity';

/**
 * Model managing ChatConnection and BotGroup entities via Prisma.
 */
@Injectable()
export class ChatConnectionModel {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Lists connections for a bot ordered by type and title.
   */
  async listConnections(botId: string): Promise<ChatConnection[]> {
    return this.prisma.chatConnection.findMany({
      where: { botId },
      orderBy: [{ type: 'asc' }, { title: 'asc' }],
    });
  }

  /**
   * Finds a connection by botId and numeric primary key id.
   */
  async findConnectionById(botId: string, id: string): Promise<ChatConnection | null> {
    return this.prisma.chatConnection.findFirst({
      where: { botId, id },
    });
  }

  /**
   * Finds a connection by botId and chatId string.
   */
  async findConnectionByChatId(botId: string, chatId: string): Promise<ChatConnection | null> {
    return this.prisma.chatConnection.findUnique({
      where: {
        botId_chatId: { botId, chatId },
      },
    });
  }

  /**
   * Alias for findConnectionByChatId.
   */
  async findByChatId(botId: string, chatId: string): Promise<ChatConnection | null> {
    return this.findConnectionByChatId(botId, chatId);
  }

  /**
   * Creates a chat connection.
   */
  async createConnection(data: {
    botId: string;
    chatId: string;
    title: string;
    type: string;
    username?: string | null;
    isActive?: number;
  }): Promise<ChatConnection> {
    return this.prisma.chatConnection.create({
      data: {
        botId: data.botId,
        chatId: data.chatId,
        title: data.title,
        type: data.type,
        username: data.username ?? null,
        isActive: data.isActive ?? 1,
        createdAt: new Date().toISOString(),
      },
    });
  }

  /**
   * Updates a chat connection.
   */
  async updateConnection(
    id: string,
    data: {
      chatId?: string;
      title?: string;
      type?: string;
      username?: string | null;
      isActive?: number;
    },
  ): Promise<ChatConnection> {
    return this.prisma.chatConnection.update({
      where: { id },
      data: {
        ...(data.chatId !== undefined ? { chatId: data.chatId } : {}),
        ...(data.title !== undefined ? { title: data.title } : {}),
        ...(data.type !== undefined ? { type: data.type } : {}),
        ...(data.username !== undefined ? { username: data.username } : {}),
        ...(data.isActive !== undefined ? { isActive: data.isActive } : {}),
      },
    });
  }

  /** Remember removals so that even auto-approval cannot undo them. */
  async deleteConnection(id: string): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      const row = await tx.chatConnection.delete({ where: { id } });
      if (!/^-\d+$/.test(row.chatId) || BigInt(row.chatId) < -(2n ** 63n)) return;
      const key = { botId: row.botId, chatId: BigInt(row.chatId) };
      await tx.botGroup.upsert({
        where: { botId_chatId: key },
        create: {
          ...key,
          title: row.title,
          type: row.type,
          isActive: 0,
          rejected: true,
          createdAt: new Date().toISOString(),
        },
        update: { rejected: true },
      });
    });
  }

  /**
   * Counts active connections for a bot.
   */
  async countActiveConnections(botId: string): Promise<number> {
    return this.prisma.chatConnection.count({
      where: { botId, isActive: 1 },
    });
  }

  /** Only approved destinations belong in the moderation picker. */
  async listGroups(botId: string): Promise<BotGroupEntity[]> {
    const rows = await this.prisma.chatConnection.findMany({
      where: { botId, isActive: 1 },
      orderBy: { title: 'asc' },
    });
    return rows
      .filter((row) => /^-\d+$/.test(row.chatId))
      .map((row) => ({
        chat_id: Number(row.chatId),
        title: row.title,
        type: row.type,
        is_active: row.isActive,
      }));
  }

  /** A BotGroup records discovery. Only an active ChatConnection authorizes work. */
  async observeChat(data: {
    botId: string;
    chatId: string;
    title: string;
    type: string;
    username?: string;
    member?: boolean;
  }): Promise<boolean> {
    const { botId, chatId, title, type, member } = data;
    const key = { botId, chatId: BigInt(chatId) };
    const connection = await this.findConnectionByChatId(botId, chatId);
    if (connection && member === undefined) return connection.isActive === 1;
    const group = await this.prisma.botGroup.findUnique({ where: { botId_chatId: key } });
    const isActive = member === false ? 0 : 1;
    if (group) {
      if (
        group.isActive !== isActive ||
        (member !== undefined && (group.title !== title || group.type !== type))
      ) {
        await this.prisma.botGroup.updateMany({ where: key, data: { isActive, title, type } });
      }
      return member !== false && connection?.isActive === 1;
    }

    // Only the first successful insert can auto-approve. Repeated updates, a restart
    // or switching the preference on must never promote pending or rejected chats.
    return this.prisma.$transaction(async (tx) => {
      const createdAt = new Date().toISOString();
      const inserted = await tx.$executeRaw`
        INSERT INTO bot_groups (bot_id, chat_id, title, type, member_count, is_active, created_at)
        VALUES (${botId}, ${key.chatId}, ${title}, ${type}, 0, ${isActive}, ${createdAt})
        ON CONFLICT(bot_id, chat_id) DO NOTHING
      `;
      if (!isActive) return false;
      const where = { botId_chatId: { botId, chatId } };
      const existing = await tx.chatConnection.findUnique({ where });
      if (existing || !inserted) return existing?.isActive === 1;
      const config = await tx.botModule.findUnique({
        where: { botId_moduleKey: { botId, moduleKey: 'connections' } },
      });
      // The former autoSync default was true, and did not grant runtime access.
      if (safeJsonObjectParse(config?.configJson).autoApprove !== true) return false;
      await tx.chatConnection.create({
        data: { botId, chatId, title, type, username: data.username, isActive: 1, createdAt },
      });
      return true;
    });
  }

  async discoveries(botId: string) {
    const [groups, connected] = await Promise.all([
      this.prisma.botGroup.findMany({
        where: {
          botId,
          isActive: 1,
          chatId: { lt: 0n },
          type: { in: ['group', 'supergroup', 'channel'] },
        },
        orderBy: [{ rejected: 'asc' }, { createdAt: 'desc' }],
      }),
      this.prisma.chatConnection.findMany({ where: { botId }, select: { chatId: true } }),
    ]);
    const ids = new Set(connected.map((row) => row.chatId));
    return groups
      .filter((row) => !ids.has(String(row.chatId)))
      .map((row) => ({
        chatId: String(row.chatId),
        title: row.title,
        type: row.type,
        rejected: row.rejected,
      }));
  }

  async review(botId: string, chatId: string, approve: boolean) {
    return this.prisma.$transaction(async (tx) => {
      const key = { botId, chatId: BigInt(chatId) };
      const group = await tx.botGroup.findUnique({ where: { botId_chatId: key } });
      if (!group?.isActive || !['group', 'supergroup', 'channel'].includes(group.type)) {
        throw new NotFoundException('Chat no longer available');
      }
      if (await tx.chatConnection.findUnique({ where: { botId_chatId: { botId, chatId } } })) {
        throw new ConflictException('Chat already connected');
      }
      await tx.botGroup.update({ where: { botId_chatId: key }, data: { rejected: !approve } });
      if (approve) {
        await tx.chatConnection.create({
          data: {
            botId,
            chatId,
            title: group.title,
            type: group.type,
            isActive: 1,
            createdAt: new Date().toISOString(),
          },
        });
      }
      return { approved: approve };
    });
  }
}
