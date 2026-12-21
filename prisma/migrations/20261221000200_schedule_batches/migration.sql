-- Historical rows have no reliable grouping key. Keep them independent.
ALTER TABLE "scheduled_posts" ADD COLUMN "batch_id" TEXT;
ALTER TABLE "scheduled_posts" ADD COLUMN "revision" INTEGER NOT NULL DEFAULT 0;
CREATE UNIQUE INDEX "scheduled_posts_bot_id_batch_id_target_chat_id_key"
  ON "scheduled_posts"("bot_id", "batch_id", "target_chat_id");

ALTER TABLE "score_schedules" ADD COLUMN "delivery_json" TEXT;
ALTER TABLE "score_schedules" ADD COLUMN "revision" INTEGER NOT NULL DEFAULT 0;
