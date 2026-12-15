import { Injectable } from '@nestjs/common';
import type { Prisma, YoutubeChannelFeed, YoutubeVideoDraft } from '@prisma/client';
import { PrismaService } from '../../database/prisma.service';

/**
 * Data access layer for YouTube RSS channel feeds and video drafts.
 */
@Injectable()
export class YoutubeRssModel {
  constructor(private readonly prisma: PrismaService) {}

  listFeeds(botId: string): Promise<YoutubeChannelFeed[]> {
    return this.prisma.youtubeChannelFeed.findMany({
      where: { botId },
      orderBy: { createdAt: 'desc' },
    });
  }

  listAllActiveFeeds(): Promise<YoutubeChannelFeed[]> {
    return this.prisma.youtubeChannelFeed.findMany({
      where: { isActive: 1 },
    });
  }

  findFeed(botId: string, id: string): Promise<YoutubeChannelFeed | null> {
    return this.prisma.youtubeChannelFeed.findFirst({
      where: { id, botId },
    });
  }

  findFeedByChannelId(botId: string, channelId: string): Promise<YoutubeChannelFeed | null> {
    return this.prisma.youtubeChannelFeed.findUnique({
      where: { botId_channelId: { botId, channelId } },
    });
  }

  createFeed(data: Prisma.YoutubeChannelFeedUncheckedCreateInput): Promise<YoutubeChannelFeed> {
    return this.prisma.youtubeChannelFeed.create({ data });
  }

  async updateFeed(
    botId: string,
    id: string,
    data: Prisma.YoutubeChannelFeedUncheckedUpdateInput,
  ): Promise<YoutubeChannelFeed | null> {
    const existing = await this.findFeed(botId, id);
    if (!existing) return null;
    return this.prisma.youtubeChannelFeed.update({ where: { id }, data });
  }

  async removeFeed(botId: string, id: string): Promise<boolean> {
    const result = await this.prisma.youtubeChannelFeed.deleteMany({
      where: { id, botId },
    });
    return result.count > 0;
  }

  listDrafts(botId: string, status?: string): Promise<YoutubeVideoDraft[]> {
    const where: Prisma.YoutubeVideoDraftWhereInput = { botId };
    if (status && status !== 'all') {
      where.status = status;
    } else {
      // Hide silently seeded baseline items from the drafts list
      where.status = { not: 'seen' };
    }
    return this.prisma.youtubeVideoDraft.findMany({
      where,
      orderBy: [{ createdAt: 'desc' }],
      take: 200,
    });
  }

  findDraft(botId: string, id: string): Promise<YoutubeVideoDraft | null> {
    return this.prisma.youtubeVideoDraft.findFirst({
      where: { id, botId },
    });
  }

  findDraftByFeedVideo(feedId: string, videoId: string): Promise<YoutubeVideoDraft | null> {
    return this.prisma.youtubeVideoDraft.findUnique({
      where: { feedId_videoId: { feedId, videoId } },
    });
  }

  async listKnownVideoIds(feedId: string): Promise<Set<string>> {
    const rows = await this.prisma.youtubeVideoDraft.findMany({
      where: { feedId },
      select: { videoId: true },
    });
    return new Set(rows.map((r) => r.videoId));
  }

  createDraft(data: Prisma.YoutubeVideoDraftUncheckedCreateInput): Promise<YoutubeVideoDraft> {
    return this.prisma.youtubeVideoDraft.create({ data });
  }

  async updateDraft(
    botId: string,
    id: string,
    data: Prisma.YoutubeVideoDraftUncheckedUpdateInput,
  ): Promise<YoutubeVideoDraft | null> {
    const existing = await this.findDraft(botId, id);
    if (!existing) return null;
    return this.prisma.youtubeVideoDraft.update({ where: { id }, data });
  }

  async removeDraft(botId: string, id: string): Promise<boolean> {
    const result = await this.prisma.youtubeVideoDraft.deleteMany({
      where: { id, botId },
    });
    return result.count > 0;
  }
}
