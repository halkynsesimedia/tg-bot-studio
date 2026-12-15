import { Module } from '@nestjs/common';
import { SchedulerModule } from '../scheduler/scheduler.module';
import { YoutubeRssController } from './youtube-rss.controller';
import { YoutubeRssRuntime } from './youtube-rss.runtime';
import { YoutubeRssService } from './youtube-rss.service';

/**
 * YouTube Channel RSS watcher, alert notifier, and Telegram post draft module.
 */
@Module({
  imports: [SchedulerModule],
  controllers: [YoutubeRssController],
  providers: [YoutubeRssService, YoutubeRssRuntime],
  exports: [YoutubeRssService],
})
export class YoutubeRssModule {}
