import { Injectable } from '@nestjs/common';
import { PrismaService } from '../database/prisma.service';
import { BotModel } from './bot.model';
import { BotPoolService } from '../bot-engine/bot-pool.service';
import { createTelegramBot, telegramFileBytes } from '../common/utils/telegram-api.util';

const maxAvatarBytes = 1024 * 1024;
const ttl = 5 * 60_000;

interface AvatarCacheEntry {
  token: string;
  expiresAt: number;
  image: Promise<Buffer | null>;
}

@Injectable()
export class BotAvatarService {
  private readonly cache = new Map<string, AvatarCacheEntry>();

  constructor(
    private readonly bots: BotModel,
    private readonly pool: BotPoolService,
    private readonly prisma: PrismaService,
  ) {}

  async get(id: string, connectionId?: string): Promise<Buffer | null> {
    const connection = connectionId
      ? await this.prisma.chatConnection.findFirst({ where: { id: connectionId, botId: id } })
      : null;
    if (connectionId && !connection) return null;
    return this.cached(
      id,
      JSON.stringify([id, connectionId, connection?.chatId]),
      connection?.chatId,
    );
  }

  async supportAvatar(id: string, userId: number) {
    if (!Number.isSafeInteger(userId) || userId <= 0) return null;
    const sender = await this.prisma.supportMessage.findFirst({
      where: { botId: id, telegramId: BigInt(userId), direction: 'in' },
      select: { id: true },
    });
    if (!sender) return null;
    return this.cached(id, JSON.stringify([id, 'support', userId]), undefined, userId);
  }

  private async cached(id: string, cacheKey: string, chatId?: string, userId?: number) {
    const bot = await this.bots.findById(id);
    if (!bot) return null;
    const now = Date.now();
    const cached = this.cache.get(cacheKey);
    if (cached?.token === bot.token && cached.expiresAt > now) return cached.image;

    const image = this.fetchAvatar(id, bot.token, chatId, userId).catch(() => null);
    this.cache.set(cacheKey, { token: bot.token, expiresAt: now + ttl, image });
    if (this.cache.size > 64) {
      for (const [key, entry] of this.cache) {
        if (entry.expiresAt <= now) this.cache.delete(key);
      }
      const first = this.cache.keys().next().value;
      if (this.cache.size > 64 && first) this.cache.delete(first);
    }
    return image;
  }

  private async getPhotoId(
    bot: ReturnType<typeof createTelegramBot>,
    signal: Parameters<typeof bot.api.getMe>[0],
    userId?: number,
  ) {
    const target = userId ?? (bot.isInited() ? bot.botInfo : await bot.api.getMe(signal)).id;
    const result = await bot.api.getUserProfilePhotos(target, { limit: 1 }, signal);
    return (result.photos[0] ?? [])
      .filter((size) => !size.file_size || size.file_size <= maxAvatarBytes)
      .sort((a, b) => Math.abs(a.width - 160) - Math.abs(b.width - 160))[0]?.file_id;
  }

  private async fetchAvatar(
    id: string,
    token: string,
    chatId?: string,
    userId?: number,
  ): Promise<Buffer | null> {
    const bot = this.pool.getBot(id) ?? createTelegramBot(token);
    const signal = AbortSignal.timeout(6000);
    // grammY types Node signals through its abort-controller shim.
    const grammySignal = signal as unknown as Parameters<typeof bot.api.getMe>[0];
    const photoId = chatId
      ? (await bot.api.getChat(/^-?\d+$/.test(chatId) ? Number(chatId) : chatId, grammySignal))
          .photo?.small_file_id
      : await this.getPhotoId(bot, grammySignal, userId);
    if (!photoId) return null;
    const file = await bot.api.getFile(photoId, grammySignal);
    if (!file.file_path) return null;

    const chunks: Uint8Array[] = [];
    let bytes = 0;
    for await (const chunk of telegramFileBytes(token, file.file_path, signal)) {
      bytes += chunk.byteLength;
      if (bytes > maxAvatarBytes) return null;
      chunks.push(chunk);
    }
    const image = Buffer.concat(chunks, bytes);
    return image[0] === 0xff && image[1] === 0xd8 && image[2] === 0xff ? image : null;
  }
}
