ALTER TABLE scheduled_posts ADD COLUMN follow_up_text TEXT;
ALTER TABLE scheduled_posts ADD COLUMN retry_at TEXT;
ALTER TABLE scheduled_posts ADD COLUMN retry_count INTEGER NOT NULL DEFAULT 0;
