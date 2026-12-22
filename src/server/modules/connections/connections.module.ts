import { TelegramController } from './telegram.controller';
import { Module } from '@nestjs/common';
import { ConnectionProfileService } from './connection-profile.service';
import { ConnectionsController } from './connections.controller';
import { ConnectionsService } from './connections.service';

/**
 * Chat Connections feature module: the shared group/channel address book.
 * Per-chat module overrides live on the chat-settings controller in the
 * bots module (keyed by Telegram chat id, not connection id).
 */
@Module({
  controllers: [ConnectionsController, TelegramController],
  providers: [ConnectionsService, ConnectionProfileService],
  exports: [ConnectionsService],
})
export class ConnectionsModule {}
