BEGIN IMMEDIATE;
ALTER TABLE bots ADD COLUMN knowledge_version TEXT NOT NULL DEFAULT '0';
ALTER TABLE ai_knowledge_docs ADD COLUMN revision TEXT NOT NULL DEFAULT 'legacy';
CREATE TABLE ai_knowledge_tags(
  doc_id TEXT NOT NULL, tag TEXT NOT NULL, PRIMARY KEY(doc_id,tag),
  CONSTRAINT ai_knowledge_tags_doc_id_fkey FOREIGN KEY(doc_id) REFERENCES ai_knowledge_docs(id)
    ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX ai_knowledge_tags_tag_doc_id_idx ON ai_knowledge_tags(tag,doc_id);
DROP INDEX ai_knowledge_chunks_bot_id_idx;
CREATE INDEX ai_knowledge_chunks_bot_id_doc_id_idx_id_idx ON ai_knowledge_chunks(bot_id,doc_id,idx,id);

-- DropIndex
DROP INDEX "group_file_index_bot_id_chat_id_idx";

-- AlterTable
ALTER TABLE "broadcasts" ADD COLUMN "review_id" TEXT;
ALTER TABLE "broadcasts" ADD COLUMN "rollout_for" TEXT;
ALTER TABLE "broadcasts" ADD COLUMN "winner_broadcast_id" TEXT;
ALTER TABLE "broadcasts" ADD COLUMN "delivery_version" INTEGER NOT NULL DEFAULT 1;
ALTER TABLE "broadcasts" ADD COLUMN "sending_to" BIGINT;
ALTER TABLE "broadcasts" ADD COLUMN "split_percent" INTEGER;
ALTER TABLE "broadcasts" ADD COLUMN "variant_count" INTEGER;
ALTER TABLE "broadcasts" ADD COLUMN "variant_index" INTEGER;

-- AlterTable
ALTER TABLE "stored_uploads" ADD COLUMN "orphaned_at" DATETIME;

-- Persist only the scoped charge reference, even if we have not seen the invoice yet.
CREATE TABLE "stars_refunds" (
    "bot_id" TEXT NOT NULL,
    "charge_id" TEXT NOT NULL,
    PRIMARY KEY ("bot_id", "charge_id"),
    CONSTRAINT "stars_refunds_bot_id_fkey" FOREIGN KEY ("bot_id") REFERENCES "bots" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "stars_payments" (
    "bot_id" TEXT NOT NULL,
    "charge_id" TEXT NOT NULL,
    "order_id" TEXT NOT NULL,
    "telegram_id" BIGINT NOT NULL,
    "total_amount" INTEGER NOT NULL,
    "currency" TEXT NOT NULL,
    "state" TEXT NOT NULL DEFAULT 'pending',
    "reason" TEXT,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "settled_at" DATETIME,

    PRIMARY KEY ("bot_id", "charge_id"),
    CONSTRAINT "stars_payments_bot_id_fkey" FOREIGN KEY ("bot_id") REFERENCES "bots" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "webhook_deliveries" (
    "subject_id" BIGINT,
    "id" TEXT NOT NULL PRIMARY KEY,
    "bot_id" TEXT NOT NULL,
    "event_id" TEXT NOT NULL,
    "endpoint_id" TEXT NOT NULL,
    "event" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "state" TEXT NOT NULL DEFAULT 'pending',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "status" INTEGER,
    "next_attempt_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" DATETIME NOT NULL,
    CONSTRAINT "webhook_deliveries_bot_id_fkey" FOREIGN KEY ("bot_id") REFERENCES "bots" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "form_submissions" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "app_id" TEXT NOT NULL,
    "telegram_id" BIGINT NOT NULL,
    "answers_json" TEXT NOT NULL,
    "fields_json" TEXT,
    "created_at" TEXT NOT NULL,
    CONSTRAINT "form_submissions_app_id_fkey" FOREIGN KEY ("app_id") REFERENCES "mini_apps" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "reward_claims" (
    "bot_id" TEXT NOT NULL,
    "scope" TEXT NOT NULL,
    "telegram_id" BIGINT NOT NULL,
    "day" TEXT NOT NULL,
    "points" INTEGER NOT NULL,

    PRIMARY KEY ("bot_id", "scope", "telegram_id", "day"),
    CONSTRAINT "reward_claims_bot_id_fkey" FOREIGN KEY ("bot_id") REFERENCES "bots" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "broadcast_unconfirmed" (
    "broadcast_id" TEXT NOT NULL,
    "telegram_id" BIGINT NOT NULL,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,

    PRIMARY KEY ("broadcast_id", "telegram_id"),
    CONSTRAINT "broadcast_unconfirmed_broadcast_id_fkey" FOREIGN KEY ("broadcast_id") REFERENCES "broadcasts" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- Add columns without copying existing subscriptions or touching their ids.
ALTER TABLE "vip_subscriptions" ADD COLUMN "state" TEXT NOT NULL DEFAULT 'legacy';
ALTER TABLE "vip_subscriptions" ADD COLUMN "invite_status" TEXT NOT NULL DEFAULT 'legacy';
ALTER TABLE "vip_subscriptions" ADD COLUMN "invite_link" TEXT;
ALTER TABLE "vip_subscriptions" ADD COLUMN "next_check_at" TEXT;
UPDATE "vip_subscriptions" SET state = 'revoked' WHERE is_active = 0;
UPDATE "vip_subscriptions" SET is_active = 0 WHERE state = 'legacy';
CREATE INDEX "vip_subscriptions_state_next_check_at_idx" ON "vip_subscriptions"("state", "next_check_at");

-- CreateIndex
CREATE INDEX "stars_payments_bot_id_order_id_idx" ON "stars_payments"("bot_id", "order_id");

-- CreateIndex
CREATE INDEX "stars_payments_state_created_at_idx" ON "stars_payments"("state", "created_at");

-- CreateIndex
CREATE INDEX "webhook_deliveries_state_next_attempt_at_idx" ON "webhook_deliveries"("state", "next_attempt_at");

-- CreateIndex
CREATE INDEX "webhook_deliveries_bot_id_updated_at_idx" ON "webhook_deliveries"("bot_id", "updated_at");

-- CreateIndex
CREATE UNIQUE INDEX "webhook_deliveries_bot_id_event_id_endpoint_id_key" ON "webhook_deliveries"("bot_id", "event_id", "endpoint_id");

-- CreateIndex
CREATE INDEX "form_submissions_app_id_created_at_id_idx" ON "form_submissions"("app_id", "created_at", "id");

-- CreateIndex
CREATE INDEX "reward_claims_day_idx" ON "reward_claims"("day");

-- CreateIndex
CREATE UNIQUE INDEX "broadcasts_rollout_for_key" ON "broadcasts"("rollout_for");

-- CreateIndex
CREATE INDEX "broadcasts_bot_id_created_at_id_idx" ON "broadcasts"("bot_id", "created_at", "id");

-- CreateIndex
CREATE INDEX "broadcasts_review_id_idx" ON "broadcasts"("review_id");

-- CreateIndex
CREATE INDEX "group_file_index_bot_id_chat_id_sent_at_id_idx" ON "group_file_index"("bot_id", "chat_id", "sent_at", "id");

-- Recover the exact reviewed audience of older sends. Never guess a missing split.
UPDATE broadcasts SET review_id = json_extract(target_filter_json,'$.reviewId')
WHERE json_valid(target_filter_json);
UPDATE support_messages SET direction='in' WHERE direction='user';

-- Only reuse topics whose owner and admin group are established by the inbox.
-- An old unscoped setting by itself cannot identify the owning group.
CREATE TABLE support_topics (
  bot_id TEXT NOT NULL, admin_chat_id BIGINT NOT NULL, telegram_id BIGINT NOT NULL, forum_topic_id INTEGER NOT NULL,
  PRIMARY KEY(bot_id,admin_chat_id,telegram_id),
  CONSTRAINT support_topics_bot_id_fkey FOREIGN KEY(bot_id) REFERENCES bots(id)
    ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX support_topics_bot_id_admin_chat_id_forum_topic_id_key
  ON support_topics(bot_id,admin_chat_id,forum_topic_id);
WITH latest AS (
  SELECT bot_id,admin_chat_id,telegram_id,forum_topic_id,
    row_number() OVER (
      PARTITION BY bot_id,admin_chat_id,telegram_id ORDER BY created_at DESC,rowid DESC
    ) AS position
  FROM support_messages WHERE admin_chat_id IS NOT NULL AND forum_topic_id IS NOT NULL
), owners AS (
  SELECT bot_id,admin_chat_id,forum_topic_id FROM support_messages
  WHERE admin_chat_id IS NOT NULL AND forum_topic_id IS NOT NULL
  GROUP BY bot_id,admin_chat_id,forum_topic_id HAVING count(DISTINCT telegram_id)=1
)
INSERT INTO support_topics(bot_id,admin_chat_id,telegram_id,forum_topic_id)
SELECT l.bot_id,l.admin_chat_id,l.telegram_id,l.forum_topic_id
FROM latest l JOIN owners o USING(bot_id,admin_chat_id,forum_topic_id) WHERE l.position=1;

-- Import the entire list or retain the original for manual recovery. Never drop
-- unrelated keys or corrupt lists. Include the original index in each stable id.
INSERT INTO form_submissions(id, app_id, telegram_id, answers_json, fields_json, created_at)
SELECT 'legacy:' || a.id || ':' || printf('%08d', 99999999 - item.key), a.id,
       json_extract(item.value,'$.telegramId'), json_extract(item.value,'$.answers'),
       json_extract(item.value,'$.fields'), json_extract(item.value,'$.at')
FROM mini_apps a JOIN bot_settings b ON b.bot_id = a.bot_id AND b.key = 'forms_' || a.id
JOIN json_each(CASE WHEN json_valid(b.value) THEN b.value ELSE '[]' END) item
WHERE json_type(CASE WHEN json_valid(b.value) THEN b.value ELSE 'null' END)='array'
AND NOT EXISTS (
  SELECT 1 FROM json_each(CASE WHEN json_valid(b.value) THEN b.value ELSE '[]' END) bad
  WHERE CASE WHEN bad.type != 'object' THEN 1 ELSE
    json_type(bad.value,'$.telegramId') IS NOT 'integer'
    OR json_type(bad.value,'$.answers') IS NOT 'object'
    OR json_type(bad.value,'$.at') IS NOT 'text' END
);
DELETE FROM bot_settings WHERE key GLOB 'forms_*' AND json_valid(value)
AND EXISTS (
  SELECT 1 FROM mini_apps a WHERE a.bot_id = bot_settings.bot_id AND 'forms_' || a.id = bot_settings.key
    AND json_type(bot_settings.value)='array'
    AND json_array_length(bot_settings.value) = (SELECT count(*) FROM form_submissions f WHERE f.app_id=a.id)
);

-- Old check-in and spin markers carried a UTC date but no amount.
INSERT OR IGNORE INTO reward_claims(bot_id,scope,telegram_id,day,points)
SELECT bot_id,'checkin',cast(substr(key,9) AS INTEGER),json_extract(value,'$'),0
FROM bot_settings WHERE key GLOB 'checkin_[0-9]*' AND json_valid(value)
AND json_extract(value,'$') GLOB '????-??-??';
INSERT OR IGNORE INTO reward_claims(bot_id,scope,telegram_id,day,points)
SELECT b.bot_id,'spin:' || a.id,cast(substr(b.key,length(a.id)+7) AS INTEGER),json_extract(b.value,'$'),0
FROM bot_settings b JOIN mini_apps a ON a.bot_id=b.bot_id AND b.key GLOB 'spin_' || a.id || '_[0-9]*'
WHERE json_valid(b.value) AND json_extract(b.value,'$') GLOB '????-??-??';
DELETE FROM bot_settings WHERE json_valid(value) AND EXISTS (
 SELECT 1 FROM reward_claims r WHERE r.bot_id=bot_settings.bot_id AND r.day=json_extract(bot_settings.value,'$')
 AND bot_settings.key= CASE WHEN r.scope='checkin' THEN 'checkin_'||r.telegram_id ELSE 'spin_'||substr(r.scope,6)||'_'||r.telegram_id END
);
DROP INDEX "drip_subscribers_next_run_at_idx";
CREATE INDEX "drip_subscribers_next_run_at_campaign_id_telegram_id_idx" ON "drip_subscribers"("next_run_at","campaign_id","telegram_id");
DROP INDEX "scheduled_posts_status_scheduled_at_idx";
CREATE INDEX "scheduled_posts_status_scheduled_at_id_idx" ON "scheduled_posts"("status","scheduled_at","id");
CREATE TABLE "upload_exports" (
 "export_id" TEXT NOT NULL,
 "upload_id" TEXT NOT NULL,
 "created_at" TEXT NOT NULL,
 PRIMARY KEY ("export_id","upload_id"),
 CONSTRAINT "upload_exports_upload_id_fkey" FOREIGN KEY ("upload_id") REFERENCES "stored_uploads" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE INDEX "upload_exports_upload_id_idx" ON "upload_exports"("upload_id");
-- DropIndex
DROP INDEX "flow_states_resume_at_idx";

-- CreateTable
CREATE TABLE "giveaway_participants" (
    "giveaway_id" TEXT NOT NULL,
    "telegram_id" BIGINT NOT NULL,

    PRIMARY KEY ("giveaway_id", "telegram_id"),
    CONSTRAINT "giveaway_participants_giveaway_id_fkey" FOREIGN KEY ("giveaway_id") REFERENCES "giveaways" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "quizzes" (
    "bot_id" TEXT NOT NULL,
    "id" TEXT NOT NULL,
    "definition" TEXT NOT NULL,

    PRIMARY KEY ("bot_id", "id"),
    CONSTRAINT "quizzes_bot_id_fkey" FOREIGN KEY ("bot_id") REFERENCES "bots" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "quiz_polls" (
    "bot_id" TEXT NOT NULL,
    "quiz_id" TEXT NOT NULL,
    "poll_id" TEXT NOT NULL,

    PRIMARY KEY ("bot_id", "poll_id"),
    CONSTRAINT "quiz_polls_bot_id_quiz_id_fkey" FOREIGN KEY ("bot_id", "quiz_id") REFERENCES "quizzes" ("bot_id", "id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "quiz_answers" (
    "bot_id" TEXT NOT NULL,
    "poll_id" TEXT NOT NULL,
    "telegram_id" BIGINT NOT NULL,

    PRIMARY KEY ("bot_id", "poll_id", "telegram_id"),
    CONSTRAINT "quiz_answers_bot_id_poll_id_fkey" FOREIGN KEY ("bot_id", "poll_id") REFERENCES "quiz_polls" ("bot_id", "poll_id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "quiz_scores" (
    "bot_id" TEXT NOT NULL,
    "quiz_id" TEXT NOT NULL,
    "telegram_id" BIGINT NOT NULL,
    "correct" INTEGER NOT NULL DEFAULT 0,

    PRIMARY KEY ("bot_id", "quiz_id", "telegram_id"),
    CONSTRAINT "quiz_scores_bot_id_quiz_id_fkey" FOREIGN KEY ("bot_id", "quiz_id") REFERENCES "quizzes" ("bot_id", "id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "reaction_counts" (
    "bot_id" TEXT NOT NULL,
    "emoji" TEXT NOT NULL,
    "count" INTEGER NOT NULL DEFAULT 0,

    PRIMARY KEY ("bot_id", "emoji"),
    CONSTRAINT "reaction_counts_bot_id_fkey" FOREIGN KEY ("bot_id") REFERENCES "bots" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "reaction_credits" (
    "bot_id" TEXT NOT NULL,
    "chat_id" TEXT NOT NULL,
    "message_id" INTEGER NOT NULL,
    "telegram_id" BIGINT NOT NULL,
    "emoji" TEXT NOT NULL,

    PRIMARY KEY ("bot_id", "chat_id", "message_id", "telegram_id", "emoji"),
    CONSTRAINT "reaction_credits_bot_id_fkey" FOREIGN KEY ("bot_id") REFERENCES "bots" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateIndex
CREATE INDEX "quiz_polls_bot_id_quiz_id_idx" ON "quiz_polls"("bot_id", "quiz_id");

-- CreateIndex
CREATE INDEX "quiz_scores_bot_id_quiz_id_correct_idx" ON "quiz_scores"("bot_id", "quiz_id", "correct");

-- CreateIndex
CREATE INDEX "flow_states_bot_id_resume_at_flow_id_telegram_id_idx" ON "flow_states"("bot_id", "resume_at", "flow_id", "telegram_id");


-- Keep malformed or orphaned legacy records for manual recovery. Remove a source
-- collection only after its cardinality agrees with the new, bot-scoped rows.
INSERT OR IGNORE INTO giveaway_participants(giveaway_id,telegram_id)
 SELECT g.id,cast(e.value AS INTEGER) FROM giveaways g
 JOIN bot_settings b ON b.bot_id=g.bot_id AND b.key='giveaway_participants_'||g.id
 JOIN json_each(CASE WHEN json_valid(b.value) THEN b.value ELSE '[]' END) e
 WHERE e.type='integer';
DELETE FROM bot_settings AS b WHERE b.key GLOB 'giveaway_participants_*' AND json_valid(b.value) AND json_type(b.value)='array'
 AND EXISTS(SELECT 1 FROM giveaways g WHERE g.bot_id=b.bot_id AND b.key='giveaway_participants_'||g.id
 AND json_array_length(b.value)=(SELECT count(*) FROM giveaway_participants p WHERE p.giveaway_id=g.id));
INSERT OR IGNORE INTO quizzes(bot_id,id,definition)
 SELECT b.bot_id,json_extract(q.value,'$.id'),q.value FROM bot_settings b,
 json_each(CASE WHEN b.key='quizzes' AND json_valid(b.value) THEN b.value ELSE '[]' END) q
 WHERE q.type='object' AND json_type(q.value,'$.id')='text' AND json_type(q.value,'$.options')='array';
DELETE FROM bot_settings AS b WHERE b.key='quizzes' AND json_valid(b.value) AND json_type(b.value)='array'
 AND json_array_length(b.value)=(SELECT count(*) FROM quizzes q WHERE q.bot_id=b.bot_id);
INSERT OR IGNORE INTO quiz_scores(bot_id,quiz_id,telegram_id,correct)
 SELECT q.bot_id,q.id,CAST(e.key AS INTEGER),e.value FROM quizzes q
 JOIN bot_settings b ON q.bot_id=b.bot_id AND b.key='quiz_scores_'||q.id
 JOIN json_each(CASE WHEN json_valid(b.value) THEN b.value ELSE '{}' END) e
 WHERE e.type='integer' AND e.key<>'' AND e.key NOT GLOB '*[^0-9]*';
DELETE FROM bot_settings AS b WHERE b.key GLOB 'quiz_scores_*' AND json_valid(b.value) AND json_type(b.value)='object'
 AND EXISTS(SELECT 1 FROM quizzes q WHERE q.bot_id=b.bot_id AND b.key='quiz_scores_'||q.id
 AND (SELECT count(*) FROM json_each(b.value))=(SELECT count(*) FROM quiz_scores s WHERE s.bot_id=q.bot_id AND s.quiz_id=q.id));
INSERT OR IGNORE INTO reaction_counts(bot_id,emoji,count)
 SELECT b.bot_id,e.key,e.value FROM bot_settings b,
 json_each(CASE WHEN b.key='reaction_summary' AND json_valid(b.value) THEN b.value ELSE '{}' END) e
 WHERE e.type='integer';
DELETE FROM bot_settings AS b WHERE b.key='reaction_summary' AND json_valid(b.value) AND json_type(b.value)='object'
 AND (SELECT count(*) FROM json_each(b.value))=(SELECT count(*) FROM reaction_counts r WHERE r.bot_id=b.bot_id);
COMMIT;
