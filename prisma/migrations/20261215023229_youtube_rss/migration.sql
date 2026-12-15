-- CreateTable
CREATE TABLE "youtube_channel_feeds" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "bot_id" TEXT NOT NULL,
    "channel_id" TEXT NOT NULL,
    "channel_handle" TEXT,
    "channel_title" TEXT NOT NULL,
    "target_chat_ids_json" TEXT NOT NULL DEFAULT '[]',
    "notify_chat_id" TEXT NOT NULL DEFAULT '',
    "template" TEXT NOT NULL,
    "include_thumbnail" INTEGER NOT NULL DEFAULT 1,
    "skip_shorts" INTEGER NOT NULL DEFAULT 0,
    "check_interval_minutes" INTEGER NOT NULL DEFAULT 30,
    "active_from" TEXT,
    "active_to" TEXT,
    "timezone" TEXT NOT NULL DEFAULT 'Europe/Istanbul',
    "is_active" INTEGER NOT NULL DEFAULT 1,
    "last_checked_at" TEXT,
    "last_video_id" TEXT,
    "last_error" TEXT,
    "created_at" TEXT,
    "updated_at" TEXT,
    CONSTRAINT "youtube_channel_feeds_bot_id_fkey" FOREIGN KEY ("bot_id") REFERENCES "bots" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "youtube_video_drafts" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "bot_id" TEXT NOT NULL,
    "feed_id" TEXT NOT NULL,
    "video_id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "video_url" TEXT NOT NULL,
    "thumbnail_url" TEXT,
    "channel_title" TEXT NOT NULL,
    "published_at" TEXT,
    "draft_text" TEXT NOT NULL,
    "target_chat_ids_json" TEXT NOT NULL DEFAULT '[]',
    "include_thumbnail" INTEGER NOT NULL DEFAULT 1,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "notify_chat_id" TEXT,
    "notify_message_id" INTEGER,
    "scheduled_post_ids_json" TEXT,
    "published_at_telegram" TEXT,
    "created_at" TEXT,
    "updated_at" TEXT,
    CONSTRAINT "youtube_video_drafts_bot_id_fkey" FOREIGN KEY ("bot_id") REFERENCES "bots" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "youtube_video_drafts_feed_id_fkey" FOREIGN KEY ("feed_id") REFERENCES "youtube_channel_feeds" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateIndex
CREATE INDEX "youtube_channel_feeds_bot_id_is_active_idx" ON "youtube_channel_feeds"("bot_id", "is_active");

-- CreateIndex
CREATE UNIQUE INDEX "youtube_channel_feeds_bot_id_channel_id_key" ON "youtube_channel_feeds"("bot_id", "channel_id");

-- CreateIndex
CREATE INDEX "youtube_video_drafts_bot_id_status_created_at_idx" ON "youtube_video_drafts"("bot_id", "status", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "youtube_video_drafts_feed_id_video_id_key" ON "youtube_video_drafts"("feed_id", "video_id");
