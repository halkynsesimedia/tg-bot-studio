-- Add optional CTA / inline button storage to YouTube RSS feeds and drafts
ALTER TABLE "youtube_channel_feeds" ADD COLUMN "buttons_json" TEXT NOT NULL DEFAULT '[]';
ALTER TABLE "youtube_video_drafts" ADD COLUMN "buttons_json" TEXT NOT NULL DEFAULT '[]';
