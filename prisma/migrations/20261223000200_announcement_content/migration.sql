ALTER TABLE "broadcasts" ADD COLUMN "content_json" TEXT;
ALTER TABLE "broadcasts" ADD COLUMN "scheduled_at" TEXT;
CREATE INDEX "broadcasts_status_scheduled_at_idx" ON "broadcasts"("status","scheduled_at");
