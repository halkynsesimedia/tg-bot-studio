import { StudioAgentAccess } from '../../common/decorators/agent-access.decorator';
import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Res,
} from '@nestjs/common';
import type { Response } from 'express';
import { sendAttachmentPreview } from '../../common/utils/attachment-preview.util';
import { SchedulerService } from './scheduler.service';

/**
 * Scheduled channel post CRUD endpoints.
 */
@Controller('bots/:botId/scheduler/posts')
export class SchedulerController {
  /**
   * @param {SchedulerService} service - Scheduler service.
   */
  constructor(private readonly service: SchedulerService) {}

  /**
   * Lists scheduled posts.
   * @param {number} botId - Owning bot id.
   * @returns {object[]} Post rows.
   */
  @StudioAgentAccess('read')
  @Get()
  list(@Param('botId') botId: string) {
    return this.service.list(botId);
  }

  @StudioAgentAccess('write')
  @Post(':id/batch')
  batch(
    @Param('botId') botId: string,
    @Param('id') id: string,
    @Body() body: Record<string, unknown>,
  ) {
    return this.service.batch(botId, id, body);
  }

  @Post(':id/follow-up')
  resolveFollowUp(
    @Param('botId') botId: string,
    @Param('id') id: string,
    @Body() body: { action?: unknown; attempt?: unknown },
  ) {
    return this.service.resolveFollowUp(botId, id, body?.action, body?.attempt);
  }

  @Get(':id/album/:position/preview')
  async getAttachmentPreview(
    @Param('botId') botId: string,
    @Param('id') id: string,
    @Param('position', ParseIntPipe) position: number,
    @Res() res: Response,
  ) {
    const file = await this.service.getFile(botId, id, position);
    if (file?.uploadId) return res.redirect(`/api/uploads/${file.uploadId}/file`);
    return sendAttachmentPreview(res, file);
  }

  /**
   * Schedules posts. `targetChatId` accepts one chat id or an array of them
   * (multi-select picker); one post row is created per target chat.
   * @param {number} botId - Owning bot id.
   * @param {Record<string, unknown>} body - targetChatId (id or ids), messageText, mediaUrl, buttons, scheduledAt.
   * @returns {object[]} Created post rows.
   */
  @StudioAgentAccess('write')
  @Post('test-send')
  testSend(@Param('botId') botId: string, @Body() body: Record<string, unknown>) {
    return this.service.testSend(botId, body);
  }

  @StudioAgentAccess('write')
  @Post()
  create(@Param('botId') botId: string, @Body() body: Record<string, unknown>) {
    return this.service.create(botId, body);
  }

  /**
   * Updates a pending post.
   * @param {number} botId - Owning bot id.
   * @param {number} id - Post identifier.
   * @param {Record<string, unknown>} body - Patch fields.
   * @returns {object} Updated post row.
   */
  @StudioAgentAccess('write')
  @Patch(':id')
  update(
    @Param('botId') botId: string,
    @Param('id') id: string,
    @Body() body: Record<string, unknown>,
  ) {
    return this.service.update(botId, id, body);
  }

  /**
   * Cancels a scheduled post.
   * @param {number} botId - Owning bot id.
   * @param {number} id - Post identifier.
   * @returns {{success: boolean}} Confirmation payload.
   */
  @StudioAgentAccess('write')
  @Delete(':id')
  async remove(@Param('botId') botId: string, @Param('id') id: string) {
    await this.service.remove(botId, id);
    return { success: true };
  }
}
