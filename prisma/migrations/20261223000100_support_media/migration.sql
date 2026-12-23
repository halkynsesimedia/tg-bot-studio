-- Existing messages have no recoverable Telegram file reference.
ALTER TABLE "support_messages" ADD COLUMN "telegram_json" TEXT;
