import { Injectable } from '@nestjs/common';
import type { VipSubscription } from '@prisma/client';
import { PrismaService } from '../../database/prisma.service';
import type { VipSubscriptionEntity } from './monetization.entity';

/**
 * Model managing VipSubscription entities via Prisma.
 */
@Injectable()
export class MonetizationModel {
  constructor(private readonly prisma: PrismaService) {}

  private toEntity(r: VipSubscription): VipSubscriptionEntity {
    return {
      id: r.id,
      bot_id: r.botId,
      telegram_id: Number(r.telegramId),
      channel_id: Number(r.channelId),
      expires_at: r.expiresAt,
      is_active: r.isActive,
      invite_status: r.inviteStatus,
      state: r.state,
      next_check_at: r.nextCheckAt,
    };
  }

  /**
   * Creates a VIP subscription record.
   */
  async createSubscription(data: {
    botId: string;
    telegramId: number | bigint;
    channelId: number | bigint;
    inviteLink: string;
  }): Promise<VipSubscriptionEntity> {
    const created = await this.prisma.vipSubscription.create({
      data: {
        botId: data.botId,
        telegramId: BigInt(data.telegramId),
        channelId: BigInt(data.channelId),
        inviteLink: data.inviteLink,
        inviteStatus: 'created',
        state: 'waiting',
        expiresAt: '',
        isActive: 0,
        nextCheckAt: new Date(Date.now() + 60000).toISOString(),
      },
    });
    return this.toEntity(created);
  }

  /**
   * Lists VIP subscriptions for a bot newest first.
   */
  async listSubscriptions(botId: string): Promise<VipSubscriptionEntity[]> {
    const rows = await this.prisma.vipSubscription.findMany({
      where: { botId },
      orderBy: { expiresAt: 'desc' },
    });
    return rows.map((r) => this.toEntity(r));
  }

  /**
   * Finds a subscription by botId and id.
   */
  async findById(botId: string, id: string): Promise<VipSubscriptionEntity | null> {
    const row = await this.prisma.vipSubscription.findFirst({
      where: { botId, id },
    });
    return row ? this.toEntity(row) : null;
  }

  async due(nowIso: string) {
    return this.prisma.vipSubscription.findMany({
      where: {
        state: { not: 'revoked' },
        OR: [{ nextCheckAt: null }, { nextCheckAt: { lte: nowIso } }],
      },
      orderBy: [{ nextCheckAt: 'asc' }, { id: 'asc' }],
      take: 40,
    });
  }
}
