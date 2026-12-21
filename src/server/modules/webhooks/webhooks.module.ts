import { WebhookOutboxService } from './webhook-outbox.service';
import { Module } from '@nestjs/common';
import { WebhooksController } from './webhooks.controller';
import { WebhooksService } from './webhooks.service';

/**
 * Webhooks Hub feature module.
 */
@Module({
  controllers: [WebhooksController],
  providers: [WebhooksService, WebhookOutboxService],
  exports: [WebhooksService, WebhookOutboxService],
})
export class WebhooksModule {}
