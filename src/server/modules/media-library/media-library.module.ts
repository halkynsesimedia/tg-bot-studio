import { Module } from '@nestjs/common';
import { MediaLibraryController } from './media-library.controller';
import { MediaLibraryRuntime } from './media-library.runtime';
import { MediaLibraryService } from './media-library.service';

/**
 * Shared media library feature module. The `MediaAssetModel` domain model is
 * provided globally by the database module.
 */
@Module({
  controllers: [MediaLibraryController],
  providers: [MediaLibraryService, MediaLibraryRuntime],
  exports: [MediaLibraryService],
})
export class MediaLibraryModule {}
