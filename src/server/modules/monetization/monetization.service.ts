import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
  OnApplicationShutdown,
} from '@nestjs/common';
import { getUploadId, UploadsService } from '../../uploads/uploads.service';
import type { VipSubscription } from '@prisma/client';
import { DeliveryReceiptsService } from '../../database/delivery-receipts.service';
import { PrismaService } from '../../database/prisma.service';
import { MonetizationModel } from './monetization.model';
import { type VipSubscriptionEntity } from './monetization.entity';
import { BotPoolService } from '../../bot-engine/bot-pool.service';
import { StudioException } from '../../common/errors/studio-error';

/**
 * VIP subscription row shape.
 */
export type VipSubscriptionRow = VipSubscriptionEntity;

/** Expiry sweep interval (60 seconds). */
const TICK_INTERVAL_MS = 60_000;

/**
 * Monetization service: Telegram Stars paid-media paywall sends and VIP
 * channel subscription lifecycle. Backed by MonetizationModel and Prisma.
 */
@Injectable()
export class MonetizationService implements OnApplicationShutdown {
  private readonly logger = new Logger(MonetizationService.name);
  private readonly ticker: ReturnType<typeof setInterval>;
  private isRunning = false;

  /**
   * @param {MonetizationModel} monetizationModel - Domain model for VIP subscriptions.
   * @param {PrismaService} prisma - Prisma ORM access service.
   * @param {BotPoolService} pool - Multi-bot runtime pool.
   */
  constructor(
    private readonly monetizationModel: MonetizationModel,
    private readonly prisma: PrismaService,
    private readonly pool: BotPoolService,
    private readonly receipts: DeliveryReceiptsService,
    private readonly uploads?: UploadsService,
  ) {
    this.ticker = setInterval(() => {
      void this.reconcileDue().catch(() => this.logger.error('VIP reconciliation failed'));
    }, TICK_INTERVAL_MS);
  }

  /**
   * Stops the expiry sweeper on shutdown.
   */
  onApplicationShutdown(): void {
    clearInterval(this.ticker);
  }

  /**
   * Sends a Stars-locked paid media message to a chat.
   */
  async sendPaidMedia(
    botId: string,
    data: Record<string, unknown>,
  ): Promise<{ messageId: number }> {
    const bot = this.pool.getBot(botId);
    if (!bot) throw new StudioException('BOT_NOT_RUNNING', 'Bot is not running');

    const mediaType = String(data.mediaType ?? 'photo');
    const rawChatId = data.chatId;
    const chatId =
      typeof rawChatId === 'string' && rawChatId.startsWith('@')
        ? rawChatId
        : Number(rawChatId ?? 0);
    const params: Record<string, unknown> = {
      chat_id: chatId,
      star_count: Number(data.starCount ?? 25),
      media: [{ type: mediaType, media: String(data.mediaUrl ?? '') }],
      caption: data.caption ? String(data.caption) : undefined,
      protect_content: data.protectCaption !== false,
      parse_mode: 'HTML',
    };

    const id = getUploadId(String(data.mediaUrl ?? ''));
    const file = id ? await this.uploads?.requireComplete(id) : undefined;
    if (
      id &&
      (!file ||
        file.purpose !== 'attachment' ||
        (file.libraryBotId && file.libraryBotId !== botId) ||
        !['photo', 'video'].includes(mediaType))
    )
      throw new BadRequestException('Invalid paid media');
    const input = file ? this.uploads?.inputFile(file) : undefined;
    return this.receipts.send(botId, 'paid-media', data.requestId, params, async () => {
      const result = (await (
        bot.api.raw as unknown as {
          sendPaidMedia: (params: Record<string, unknown>) => Promise<{ message_id: number }>;
        }
      ).sendPaidMedia(
        input ? { ...params, media: [{ type: mediaType, media: input }] } : params,
      )) as { message_id: number };
      return { messageId: result.message_id };
    });
  }

  /**
   * Grants a VIP subscription by creating a Star-priced invite link.
   */
  async grantVip(botId: string, data: Record<string, unknown>) {
    const bot = this.pool.getBot(botId);
    if (!bot) throw new StudioException('BOT_NOT_RUNNING', 'Bot is not running');

    const moduleRow = await this.prisma.botModule.findUnique({
      where: {
        botId_moduleKey: { botId, moduleKey: 'vip-subs' },
      },
    });
    const stored = moduleRow?.configJson
      ? (JSON.parse(moduleRow.configJson) as Record<string, unknown>)
      : {};
    const channelChatId = Number(data.channelChatId ?? stored.channelChatId ?? 0);
    const periodDays = Number(data.periodDays ?? 30);
    const starPrice = Number(data.starPrice ?? stored.starPrice ?? 50);
    const telegramId = Number(data.telegramId ?? 0);
    if (
      !Number.isSafeInteger(channelChatId) ||
      channelChatId >= 0 ||
      !Number.isSafeInteger(telegramId) ||
      telegramId <= 0
    ) {
      throw new StudioException('VIP_GRANT_REQUIRED', 'channelChatId and telegramId are required');
    }

    if (periodDays !== 30 || !Number.isInteger(starPrice) || starPrice < 1 || starPrice > 10000)
      throw new BadRequestException('VIP subscriptions require 30 days and 1–10000 Stars');
    const link = await bot.api
      .createChatSubscriptionInviteLink(channelChatId, 2592000, starPrice, { name: 'VIP 30d' })
      .catch(() => {
        throw new BadRequestException(
          'Unable to create the subscription invite. Check the channel and bot permissions.',
        );
      });
    if (!link.invite_link) throw new BadRequestException('Missing subscription invite');
    const inviteLink = link.invite_link;
    const row = await this.monetizationModel
      .createSubscription({ botId, telegramId, channelId: channelChatId, inviteLink })
      .catch(async (error) => {
        // A link without a local record cannot be managed later.
        await bot.api
          .revokeChatInviteLink(channelChatId, inviteLink)
          .catch(() => this.logger.warn('Could not revoke unrecorded VIP invite'));
        throw error;
      });
    const delivered = await bot.api
      .sendMessage(
        telegramId,
        `Your VIP subscription invite link (renews at ${starPrice} Stars / 30 days):\n${inviteLink}`,
      )
      .then(
        () => true,
        () => false,
      );
    const inviteStatus = delivered ? 'sent' : 'failed';
    await this.prisma.vipSubscription.update({ where: { id: row.id }, data: { inviteStatus } });
    return { id: row.id, inviteLink, inviteStatus, delivered, state: 'waiting', expiresAt: null };
  }

  listVip(botId: string) {
    return this.monetizationModel.listSubscriptions(botId);
  }

  private async lookup(botId: string, id: string) {
    const row = await this.prisma.vipSubscription.findFirst({ where: { botId, id } });
    if (!row) throw new NotFoundException('Subscription not found');
    return row;
  }

  /** Explicit operator action only. Never remove a user when an invitation was merely sent. */
  async revokeVip(botId: string, id: string) {
    const row = await this.lookup(botId, id);
    if (row.state === 'revoked') return;
    const bot = this.pool.getBot(botId);
    if (!bot) throw new StudioException('BOT_NOT_RUNNING', 'Bot is not running');
    if (row.inviteLink) {
      await bot.api.revokeChatInviteLink(Number(row.channelId), row.inviteLink);
      await this.prisma.vipSubscription.update({ where: { id }, data: { inviteLink: null } });
    }
    if (row.state === 'active') {
      // Telegram removes a member without a permanent ban with the default unbanChatMember operation.
      await bot.api.unbanChatMember(Number(row.channelId), Number(row.telegramId));
    }
    await this.prisma.vipSubscription.update({
      where: { id },
      data: { state: 'revoked', isActive: 0, nextCheckAt: null },
    });
  }

  async checkVip(botId: string, id: string) {
    const row = await this.lookup(botId, id);
    if (row.state !== 'revoked' && !(await this.reconcile(row)))
      throw new BadRequestException(
        'Unable to verify membership. Check the bot and its admin rights.',
      );
    return this.monetizationModel.findById(botId, id);
  }

  /** Only Telegram can establish a subscription expiration or confirm a renewal. */
  private async reconcile(row: VipSubscription) {
    const bot = this.pool.getBot(row.botId);
    const now = Date.now();
    const member = await bot?.api
      .getChatMember(Number(row.channelId), Number(row.telegramId))
      .catch(() => null);
    const where = { id: row.id, state: row.state, nextCheckAt: row.nextCheckAt };
    if (!member) {
      await this.prisma.vipSubscription.updateMany({
        where,
        data: { nextCheckAt: new Date(now + 300000).toISOString() },
      });
      return false;
    }
    let expiresAt = row.expiresAt;
    let state = 'unverified';
    if (member.status === 'member' && member.until_date) {
      const until = member.until_date * 1000;
      expiresAt = new Date(until).toISOString();
      state = until > now ? 'active' : 'expired';
    } else if (member.status === 'left' || member.status === 'kicked') {
      state = !expiresAt ? 'waiting' : Date.parse(expiresAt) <= now ? 'expired' : 'left';
    }
    const interval = state === 'waiting' ? 900000 : state === 'active' ? 3600000 : 21600000;
    const due =
      state === 'active' ? Math.min(now + interval, Date.parse(expiresAt) + 1000) : now + interval;
    await this.prisma.vipSubscription.updateMany({
      where,
      data: {
        state,
        isActive: state === 'active' ? 1 : 0,
        expiresAt,
        nextCheckAt: new Date(due).toISOString(),
      },
    });
    return true;
  }

  async reconcileDue() {
    if (this.isRunning) return;
    this.isRunning = true;
    try {
      for (const row of await this.monetizationModel.due(new Date().toISOString()))
        await this.reconcile(row);
    } finally {
      this.isRunning = false;
    }
  }
}
