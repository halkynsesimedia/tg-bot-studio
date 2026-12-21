import { NightModeService } from '../night-mode/night-mode.service';
import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
  OnApplicationBootstrap,
  OnApplicationShutdown,
} from '@nestjs/common';
import type { ChatConnection } from '@prisma/client';
import { PrismaService } from '../../database/prisma.service';
import { ChatConnectionModel } from './chat-connection.model';
import { BotPoolService } from '../../bot-engine/bot-pool.service';
import { StudioException } from '../../common/errors/studio-error';

/**
 * Connection row shape exposing both camelCase and snake_case properties
 * for seamless compatibility across client components.
 */
export interface ChatConnectionRow {
  id: string;
  botId: string;
  bot_id: string;
  chatId: string;
  chat_id: string;
  title: string;
  type: string;
  username: string | null;
  isActive: number;
  is_active: number;
  createdAt: string | null;
  created_at: string | null;
}

export function toChatConnectionRow(item: ChatConnection): ChatConnectionRow {
  return {
    id: item.id,
    botId: item.botId,
    bot_id: item.botId,
    chatId: item.chatId,
    chat_id: item.chatId,
    title: item.title,
    type: item.type,
    username: item.username,
    isActive: item.isActive,
    is_active: item.isActive,
    createdAt: item.createdAt,
    created_at: item.createdAt,
  };
}

/** Allowed connection type values. */
const CHAT_TYPES: readonly string[] = ['channel', 'group', 'supergroup'];

/** Retry interval for manually entered usernames (30 seconds). */
const RESOLVE_INTERVAL_MS = 30_000;

/** Minimum delay between @username resolution attempts for one chat (10 minutes). */
const USERNAME_RESOLVE_RETRY_MS = 10 * 60_000;

/** Minimal chat payload returned by `getChat` enrichment. */
interface DiscoveredChatInfo {
  id?: string;
  title?: string;
  username?: string;
  type?: string;
}

/**
 * Normalizes a user-supplied chat reference.
 */
function normalizeChatId(value: unknown): string {
  const raw = String(value ?? '').trim();
  if (/^-?\d+$/.test(raw)) return raw;
  const username = raw.replace(/^@/, '');
  if (/^[A-Za-z0-9_]{4,}$/.test(username)) return `@${username}`;
  throw new BadRequestException(
    'chatId must be a numeric Telegram chat id (e.g. -1001234567890) or a @username',
  );
}

/**
 * Maps a chat type onto a valid connection type.
 */
function normalizeType(type: unknown): string {
  return CHAT_TYPES.includes(String(type)) ? String(type) : 'group';
}

function activeFlag(data: Record<string, unknown>, fallback: number): number {
  const value = data.isActive !== undefined ? data.isActive : data.is_active;
  if (value === undefined) return fallback;
  if (value === 1 || value === true) return 1;
  if (value === 0 || value === false) return 0;
  throw new BadRequestException('Expected a boolean or numeric active flag');
}

/**
 * Chat Connections: the shared group/channel address book backing every
 * target-chat dropdown in the studio. Backed by ChatConnectionModel and Prisma.
 */
@Injectable()
export class ConnectionsService implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger(ConnectionsService.name);
  private readonly ticker: ReturnType<typeof setInterval>;
  private isRunning = false;
  /** Last @username resolution attempt per chat ref, throttling retries. */
  private readonly usernameAttempts = new Map<string, number>();

  /**
   * @param {ChatConnectionModel} connectionModel - Model for chat connections and groups.
   * @param {PrismaService} prisma - Prisma ORM access service.
   * @param {BotPoolService} pool - Multi-bot runtime pool (getChat enrichment).
   */
  constructor(
    private readonly connectionModel: ChatConnectionModel,
    private readonly prisma: PrismaService,
    private readonly pool: BotPoolService,
    private readonly night: NightModeService,
  ) {
    this.ticker = setInterval(() => {
      void this.resolveAllUsernames().catch((error: Error) =>
        this.logger.error(`Username resolution failed: ${error.message}`),
      );
    }, RESOLVE_INTERVAL_MS);
  }

  /**
   * Resolves manually entered usernames at startup.
   */
  async onApplicationBootstrap(): Promise<void> {
    await this.resolveAllUsernames().catch(() => undefined);
  }

  /**
   * Stops the auto-sync ticker on shutdown.
   */
  onApplicationShutdown(): void {
    clearInterval(this.ticker);
  }

  /**
   * Reading the address book never grants access.
   */
  async list(botId: string): Promise<ChatConnectionRow[]> {
    const list = await this.connectionModel.listConnections(botId);
    return list.map(toChatConnectionRow);
  }

  /** Explicit approval from the scheduler. Pin the verified channel ID even for public aliases. */
  async connectChannel(botId: string, reference: unknown): Promise<ChatConnectionRow> {
    const bot = this.pool.getBot(botId);
    if (!bot)
      throw new StudioException('BOT_NOT_RUNNING', 'Start the bot before connecting a channel');
    const ref = normalizeChatId(reference);
    const chat = await bot.api.getChat(ref).catch(() => null);
    if (chat?.type !== 'channel' || !Number.isSafeInteger(chat.id) || chat.id >= 0)
      throw new StudioException(
        'CHANNEL_LOOKUP',
        'Check the channel ID or username and bot access',
      );
    const member = await bot.api.getChatMember(chat.id, bot.botInfo.id).catch(() => null);
    if (
      member?.status !== 'creator' &&
      !(member?.status === 'administrator' && member.can_post_messages)
    )
      throw new StudioException(
        'CHANNEL_POST_RIGHTS',
        'Could not verify permission to post in this channel',
      );
    const chatId = String(chat.id);
    const existing = await this.connectionModel.findConnectionByChatId(botId, chatId);
    if (existing?.isActive === 1) return toChatConnectionRow(existing);
    return this.create(botId, {
      chatId,
      type: 'channel',
      title: chat.title,
      username: chat.username,
    });
  }

  /**
   * Creates a connection.
   */
  async create(botId: string, data: Record<string, unknown>): Promise<ChatConnectionRow> {
    const rawChatId = data.chatId !== undefined ? data.chatId : data.chat_id;
    let chatId = normalizeChatId(rawChatId);
    // Resolve @username refs to numeric ids via the live bot: per-chat module
    // settings only accept numeric ids, so an unresolved ref would stay
    // unconfigurable. Unresolvable refs (bot not in the chat yet) are kept
    // as-is and retried by the username resolver.
    let resolvedInfo: DiscoveredChatInfo | null = null;
    if (chatId.startsWith('@')) {
      resolvedInfo = await this.fetchChatInfo(botId, chatId);
      if (resolvedInfo?.id) chatId = resolvedInfo.id;
    }
    const type = normalizeType(data.type);
    const title = String(data.title ?? '').trim() || resolvedInfo?.title || chatId;

    const existing = await this.connectionModel.findConnectionByChatId(botId, chatId);
    if (existing) {
      throw new StudioException('CHAT_ALREADY_CONNECTED', `${chatId} is already connected`);
    }

    const isActive = activeFlag(data, 1);

    const row = await this.connectionModel.createConnection({
      botId,
      chatId,
      title,
      type,
      username: data.username
        ? String(data.username).replace(/^@/, '')
        : (resolvedInfo?.username ?? (chatId.startsWith('@') ? chatId.slice(1) : null)),
      isActive,
    });

    return toChatConnectionRow(row);
  }

  /**
   * Updates a connection.
   */
  async update(
    botId: string,
    id: string,
    data: Record<string, unknown>,
  ): Promise<ChatConnectionRow> {
    const existing = await this.getOrFail(botId, id);
    const rawChatId = data.chatId !== undefined ? data.chatId : data.chat_id;
    let chatId = rawChatId === undefined ? existing.chatId : normalizeChatId(rawChatId);
    if (chatId !== existing.chatId && chatId.startsWith('@')) {
      // Same numeric-id requirement as create: resolve when the live bot
      // knows the chat, otherwise keep the ref for the username resolver.
      const info = await this.fetchChatInfo(botId, chatId);
      if (info?.id) chatId = info.id;
    }

    if (chatId !== existing.chatId) {
      const duplicate = await this.connectionModel.findConnectionByChatId(botId, chatId);
      if (duplicate) {
        throw new StudioException('CHAT_ALREADY_CONNECTED', `${chatId} is already connected`);
      }
    }

    const username =
      data.username !== undefined
        ? data.username
          ? String(data.username).replace(/^@/, '')
          : null
        : existing.username;

    const isActive = activeFlag(data, existing.isActive);

    const targetType = data.type === undefined ? existing.type : normalizeType(data.type);
    const targetTitle =
      data.title === undefined ? existing.title : String(data.title).trim() || chatId;

    const change = () =>
      this.connectionModel.updateConnection(id, {
        chatId,
        title: targetTitle,
        type: targetType,
        username,
        isActive,
      });

    const row =
      !isActive || existing.chatId !== chatId || existing.type !== targetType
        ? await this.night.beforeDisconnect(botId, existing.chatId, change)
        : await change();
    return toChatConnectionRow(row);
  }

  /**
   * Deletes a connection.
   */
  async remove(botId: string, id: string): Promise<void> {
    const row = await this.getOrFail(botId, id);
    await this.night.beforeDisconnect(botId, row.chatId, () =>
      this.connectionModel.deleteConnection(id),
    );
  }

  discoveries(botId: string) {
    return this.connectionModel.discoveries(botId);
  }

  review(botId: string, chatId: string, approve: unknown) {
    if (
      !/^-[1-9]\d{0,18}$/.test(chatId) ||
      BigInt(chatId) < -(2n ** 63n) ||
      typeof approve !== 'boolean'
    ) {
      throw new BadRequestException('Expected a numeric group id and a boolean approval decision');
    }
    return this.connectionModel.review(botId, chatId, approve);
  }

  /** Refreshing the picker or dashboard must not approve pending discoveries. */
  async syncFromBot(botId: string): Promise<{ synced: number }> {
    await this.resolveUsernameConnections(botId);
    const rows = await this.connectionModel.discoveries(botId);
    return { synced: rows.filter((row) => !row.rejected).length };
  }

  private async resolveAllUsernames(): Promise<void> {
    if (this.isRunning) return;
    this.isRunning = true;
    try {
      const bots = await this.prisma.chatConnection.findMany({
        where: { chatId: { startsWith: '@' } },
        select: { botId: true },
        distinct: ['botId'],
      });
      for (const { botId } of bots) {
        await this.resolveUsernameConnections(botId).catch((error: Error) =>
          this.logger.warn(`Username resolution skipped for bot ${botId}: ${error.message}`),
        );
      }
    } finally {
      this.isRunning = false;
    }
  }

  /**
   * Rewrites @username connection rows to their numeric chat ids once the
   * live bot can resolve them (bot joined the chat), so the numeric-only
   * per-chat module settings become available for those chats. Retries are
   * throttled per chat ref; a numeric twin row absorbs the duplicate.
   */
  private async resolveUsernameConnections(botId: string): Promise<void> {
    const rows = await this.prisma.chatConnection.findMany({
      where: { botId, chatId: { startsWith: '@' } },
    });
    for (const row of rows) {
      if (!row.chatId.startsWith('@')) continue;
      const attemptKey = `${botId}:${row.chatId}`;
      const lastAttempt = this.usernameAttempts.get(attemptKey) ?? 0;
      if (Date.now() - lastAttempt < USERNAME_RESOLVE_RETRY_MS) continue;
      this.usernameAttempts.set(attemptKey, Date.now());

      const info = await this.fetchChatInfo(botId, row.chatId);
      if (!info?.id) continue;
      try {
        const twin = await this.connectionModel.findConnectionByChatId(botId, info.id);
        if (twin && twin.id !== row.id) {
          await this.prisma.chatConnection.deleteMany({
            where: { botId, id: row.id, chatId: row.chatId },
          });
        } else {
          // A delayed lookup must not override a pending or rejected discovery,
          // or move a connection the operator has since edited to another chat.
          const chatId = info.id;
          const resolved = await this.prisma.$transaction(async (tx) => {
            const discovery = await tx.botGroup.findUnique({
              where: { botId_chatId: { botId, chatId: BigInt(chatId) } },
            });
            if (discovery) return false;
            await tx.chatConnection.updateMany({
              where: { botId, id: row.id, chatId: row.chatId },
              data: { chatId, username: row.username ?? info.username ?? null },
            });
            return true;
          });
          if (!resolved) continue;
        }
        this.usernameAttempts.delete(attemptKey);
      } catch (error) {
        this.logger.warn(
          `Resolving ${row.chatId} to ${info.id} failed for bot ${botId}: ${error instanceof Error ? error.message : String(error)}`,
        );
      }
    }
  }

  /**
   * Fetches chat info (numeric id, title, username, type) via live bot instance.
   */
  private async fetchChatInfo(botId: string, chatId: string): Promise<DiscoveredChatInfo | null> {
    const bot = this.pool.getBot(botId);
    if (!bot) return null;
    try {
      const info = (await bot.api.getChat(chatId)) as {
        id?: number | bigint;
        title?: string;
        username?: string;
        type?: string;
      };
      return {
        id: info.id !== undefined ? String(info.id) : undefined,
        title: info.title,
        username: info.username,
        type: info.type,
      };
    } catch {
      return null;
    }
  }

  /**
   * Fetches a single connection or throws.
   */
  private async getOrFail(botId: string, id: string): Promise<ChatConnectionRow> {
    const row = await this.connectionModel.findConnectionById(botId, id);
    if (!row) throw new NotFoundException(`Connection ${id} not found`);
    return toChatConnectionRow(row);
  }
}
