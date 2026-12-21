import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Query,
  StreamableFile,
} from '@nestjs/common';
import { StarsReviewService } from './stars-review.service';
import { StarsFulfilmentService } from './stars-fulfilment.service';
import { MiniAppsService } from './mini-apps.service';
import { Readable } from 'node:stream';

/**
 * Dashboard-facing Mini App studio endpoints (CRUD, publish, orders, forms).
 */
@Controller('bots/:botId/mini-apps')
export class MiniAppsController {
  /**
   * @param {MiniAppsService} service - Mini App studio service.
   */
  constructor(
    private readonly service: MiniAppsService,
    private readonly stars: StarsFulfilmentService,
    private readonly history: StarsReviewService,
  ) {}

  private pageNumber(page: string) {
    return Math.max(0, Math.min(1000000, Math.floor(Number(page) || 0)));
  }

  @Get('payments')
  payments(
    @Param('botId') botId: string,
    @Query('unresolved') unresolved?: string,
    @Query('page') page?: string,
  ) {
    if (page !== undefined)
      return this.stars.page(botId, unresolved === '1', this.pageNumber(page));
    return this.stars.list(botId, unresolved === '1');
  }

  @Post('payments/review')
  review(@Param('botId') botId: string, @Body() body: { offset?: number }) {
    return this.history.review(botId, body?.offset ?? 0);
  }

  @Post('payments/retry')
  retry(
    @Param('botId') botId: string,
    @Body() body: { chargeId: string; checkedHistory?: boolean },
  ) {
    return this.stars.settle(
      botId,
      String(body?.chargeId ?? ''),
      true,
      body?.checkedHistory === true,
    );
  }

  /**
   * Lists Mini Apps for the bot.
   * @param {number} botId - Owning bot id.
   * @returns {object[]} App rows with parsed config.
   */
  @Get()
  list(@Param('botId') botId: string) {
    return this.service.list(botId);
  }

  /**
   * Creates a Mini App.
   * @param {number} botId - Owning bot id.
   * @param {Record<string, unknown>} body - name, slug, templateType, title, config, theme.
   * @returns {Promise<object>} Created app.
   */
  @Post()
  create(@Param('botId') botId: string, @Body() body: Record<string, unknown>) {
    return this.service.create(botId, body);
  }

  /**
   * Updates a Mini App.
   * @param {number} botId - Owning bot id.
   * @param {number} id - App identifier.
   * @param {Record<string, unknown>} body - Patch fields.
   * @returns {Promise<object>} Updated app.
   */
  @Patch(':id')
  update(
    @Param('botId') botId: string,
    @Param('id') id: string,
    @Body() body: Record<string, unknown>,
  ) {
    return this.service.update(botId, id, body);
  }

  /**
   * Deletes a Mini App.
   * @param {number} botId - Owning bot id.
   * @param {number} id - App identifier.
   * @returns {{success: boolean}} Confirmation payload.
   */
  @Delete(':id')
  async remove(@Param('botId') botId: string, @Param('id') id: string) {
    await this.service.remove(botId, id);
    return { success: true };
  }

  /**
   * Publishes the app to the chat menu button.
   * @param {number} botId - Owning bot id.
   * @param {number} id - App identifier.
   * @param {Record<string, unknown>} body - `{ publicBaseUrl: string }`.
   * @returns {Promise<{menuUrl: string}>} Configured menu button URL.
   */
  @Post(':id/publish')
  publish(
    @Param('botId') botId: string,
    @Param('id') id: string,
    @Body() body: { publicBaseUrl?: string },
  ) {
    return this.service.publish(botId, id, body.publicBaseUrl ?? '');
  }

  /**
   * Lists orders for an app.
   * @param {number} botId - Owning bot id.
   * @param {number} id - App identifier.
   * @returns {object[]} Order rows.
   */
  @Get(':id/orders')
  orders(@Param('botId') botId: string, @Param('id') id: string, @Query('page') page?: string) {
    if (page !== undefined) return this.service.orderPage(botId, id, this.pageNumber(page));
    return this.service.listOrders(botId, id);
  }

  /**
   * Lists form submissions for an app, optionally serialized as CSV.
   * @param {number} botId - Owning bot id.
   * @param {number} id - App identifier.
   * @param {string} [format] - Set to `download` for streamed CSV or `csv` for the existing JSON-wrapped response.
   * @returns {object[]|string} Submissions as JSON rows or a CSV document.
   */
  @Get(':id/forms')
  async forms(
    @Param('botId') botId: string,
    @Param('id') id: string,
    @Query('format') format?: string,
    @Query('page') page?: string,
  ) {
    if (format === 'download') {
      return new StreamableFile(
        Readable.from(this.service.formCsv(botId, id, true), { objectMode: false }),
        {
          type: 'text/csv; charset=utf-8',
          disposition: 'attachment; filename="submissions.csv"',
        },
      );
    }
    if (format === 'csv') {
      const lines: string[] = [];
      for await (const line of this.service.formCsv(botId, id)) lines.push(line);
      return lines.join('');
    }
    if (page !== undefined) return this.service.formPage(botId, id, this.pageNumber(page));
    return this.service.listFormSubmissions(botId, id);
  }
}
