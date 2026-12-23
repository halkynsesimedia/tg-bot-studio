import { Body, Controller, Delete, Get, Param, Patch, Post, Query } from '@nestjs/common';
import { StudioAgentAccess } from '../../common/decorators/agent-access.decorator';
import { YoutubeRssService } from './youtube-rss.service';

/**
 * YouTube RSS channel feed & post draft management endpoints.
 */
@Controller('bots/:botId/youtube-rss')
export class YoutubeRssController {
  constructor(private readonly service: YoutubeRssService) {}

  @StudioAgentAccess('read')
  @Get('feeds')
  listFeeds(@Param('botId') botId: string) {
    return this.service.listFeeds(botId);
  }

  @StudioAgentAccess('write')
  @Post('feeds')
  createFeed(@Param('botId') botId: string, @Body() body: Record<string, unknown>) {
    return this.service.createFeed(botId, body);
  }

  @StudioAgentAccess('write')
  @Patch('feeds/:id')
  updateFeed(
    @Param('botId') botId: string,
    @Param('id') id: string,
    @Body() body: Record<string, unknown>,
  ) {
    return this.service.updateFeed(botId, id, body);
  }

  @StudioAgentAccess('write')
  @Delete('feeds/:id')
  async removeFeed(@Param('botId') botId: string, @Param('id') id: string) {
    await this.service.removeFeed(botId, id);
    return { success: true };
  }

  @StudioAgentAccess('write')
  @Post('feeds/:id/check')
  checkFeedNow(
    @Param('botId') botId: string,
    @Param('id') id: string,
    @Body() body?: Record<string, unknown>,
  ) {
    return this.service.checkFeedNow(botId, id, {
      forceLatestDraft: Boolean(body?.forceLatestDraft),
    });
  }

  @StudioAgentAccess('read')
  @Get('drafts')
  listDrafts(@Param('botId') botId: string, @Query('status') status?: string) {
    return this.service.listDrafts(botId, status);
  }

  @StudioAgentAccess('write')
  @Patch('drafts/:id')
  updateDraft(
    @Param('botId') botId: string,
    @Param('id') id: string,
    @Body() body: Record<string, unknown>,
  ) {
    return this.service.updateDraft(botId, id, body);
  }

  @StudioAgentAccess('write')
  @Post('drafts/:id/prepare-video')
  prepareDraftVideo(
    @Param('botId') botId: string,
    @Param('id') id: string,
    @Body() body?: Record<string, unknown>,
  ) {
    return this.service.prepareDraftVideo(botId, id, body?.videoQuality);
  }

  @StudioAgentAccess('write')
  @Delete('drafts/:id/prepared-video')
  clearDraftVideo(@Param('botId') botId: string, @Param('id') id: string) {
    return this.service.clearDraftVideo(botId, id);
  }

  @StudioAgentAccess('write')
  @Post('drafts/:id/publish')
  publishDraft(
    @Param('botId') botId: string,
    @Param('id') id: string,
    @Body() body?: Record<string, unknown>,
  ) {
    return this.service.publishDraft(botId, id, body);
  }

  @StudioAgentAccess('write')
  @Post('drafts/:id/schedule')
  scheduleDraft(
    @Param('botId') botId: string,
    @Param('id') id: string,
    @Body() body: Record<string, unknown>,
  ) {
    return this.service.scheduleDraft(botId, id, String(body.scheduledAt ?? ''));
  }

  @StudioAgentAccess('write')
  @Post('drafts/:id/dismiss')
  dismissDraft(@Param('botId') botId: string, @Param('id') id: string) {
    return this.service.dismissDraft(botId, id);
  }

  @StudioAgentAccess('write')
  @Delete('drafts/:id')
  async removeDraft(@Param('botId') botId: string, @Param('id') id: string) {
    await this.service.removeDraft(botId, id);
    return { success: true };
  }
}
