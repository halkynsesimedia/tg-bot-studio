CREATE TABLE "night_mode_locks" (
    "chat_id" TEXT NOT NULL PRIMARY KEY,
    "bot_id" TEXT NOT NULL,
    "permissions" TEXT NOT NULL,
    "applied" BOOLEAN NOT NULL DEFAULT false,
    CONSTRAINT "night_mode_locks_bot_id_fkey" FOREIGN KEY ("bot_id") REFERENCES "bots" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
