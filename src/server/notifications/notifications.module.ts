import { Module } from '@nestjs/common';
import { NotificationsController } from './notifications.controller';
import { DeliveryController, RequestGuard } from './delivery.controller';
import { TelegramDestinationService } from './telegram-destination.service';
import { WebPushService } from './web-push.service';
import { NotificationWorker } from './worker';

@Module({
  controllers: [NotificationsController, DeliveryController],
  providers: [RequestGuard, TelegramDestinationService, WebPushService, NotificationWorker],
})
export class NotificationsModule {}
