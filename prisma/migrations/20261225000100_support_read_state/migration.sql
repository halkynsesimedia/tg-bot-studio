-- Only the current last message controls the thread badge. Older timestamps
-- remain available for last-read ordering until the messages expire.
ALTER TABLE support_messages ADD COLUMN read_at TEXT;
ALTER TABLE support_messages ADD COLUMN marked_unread INTEGER NOT NULL DEFAULT 0;
