-- CreateTable
CREATE TABLE "notification_targets" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "physical" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "lang" TEXT NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "version" INTEGER NOT NULL DEFAULT 1,
    "reason" TEXT
);

-- CreateTable
CREATE TABLE "notification_routes" (
    "targetId" TEXT NOT NULL PRIMARY KEY,
    "bots" TEXT NOT NULL,
    "events" TEXT NOT NULL,
    CONSTRAINT "notification_routes_targetId_fkey" FOREIGN KEY ("targetId") REFERENCES "notification_targets" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "notification_schedules" (
    "targetId" TEXT NOT NULL PRIMARY KEY,
    "rules" TEXT NOT NULL,
    CONSTRAINT "notification_schedules_targetId_fkey" FOREIGN KEY ("targetId") REFERENCES "notification_targets" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "push_subscriptions" (
    "targetId" TEXT NOT NULL PRIMARY KEY,
    "sealed" TEXT NOT NULL,
    CONSTRAINT "push_subscriptions_targetId_fkey" FOREIGN KEY ("targetId") REFERENCES "notification_targets" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "notification_device_grants" (
    "targetId" TEXT NOT NULL PRIMARY KEY,
    "owner" TEXT NOT NULL,
    "sessionId" TEXT NOT NULL,
    "fingerprint" TEXT,
    "expires" DATETIME NOT NULL,
    "persistent" BOOLEAN NOT NULL DEFAULT false,
    CONSTRAINT "notification_device_grants_targetId_fkey" FOREIGN KEY ("targetId") REFERENCES "notification_targets" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "telegram_destinations" (
    "targetId" TEXT NOT NULL PRIMARY KEY,
    "chatId" TEXT NOT NULL,
    "topic" INTEGER NOT NULL DEFAULT 0,
    "sender" TEXT NOT NULL,
    "identity" TEXT NOT NULL,
    CONSTRAINT "telegram_destinations_targetId_fkey" FOREIGN KEY ("targetId") REFERENCES "notification_targets" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "notification_outbox" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "eventId" INTEGER NOT NULL,
    "targetId" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    CONSTRAINT "notification_outbox_eventId_fkey" FOREIGN KEY ("eventId") REFERENCES "studio_notifications" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "notification_outbox_targetId_fkey" FOREIGN KEY ("targetId") REFERENCES "notification_targets" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "notification_deliveries" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "targetId" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "source" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "botId" TEXT,
    "state" TEXT NOT NULL,
    "code" TEXT,
    "tries" INTEGER NOT NULL DEFAULT 0,
    "created" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "due" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "notification_deliveries_targetId_fkey" FOREIGN KEY ("targetId") REFERENCES "notification_targets" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "notification_attempts" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "deliveryId" TEXT NOT NULL,
    "sequence" INTEGER NOT NULL,
    "manual" BOOLEAN NOT NULL,
    "result" TEXT NOT NULL,
    "code" TEXT,
    "created" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "notification_attempts_deliveryId_fkey" FOREIGN KEY ("deliveryId") REFERENCES "notification_deliveries" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "notification_digests" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "targetId" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "until" DATETIME NOT NULL,
    "start" DATETIME NOT NULL,
    "queued" BOOLEAN NOT NULL DEFAULT false,
    CONSTRAINT "notification_digests_targetId_fkey" FOREIGN KEY ("targetId") REFERENCES "notification_targets" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "notification_digest_items" (
    "digestId" TEXT NOT NULL,
    "eventId" INTEGER NOT NULL,

    PRIMARY KEY ("digestId", "eventId"),
    CONSTRAINT "notification_digest_items_digestId_fkey" FOREIGN KEY ("digestId") REFERENCES "notification_digests" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "notification_digest_items_eventId_fkey" FOREIGN KEY ("eventId") REFERENCES "studio_notifications" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateIndex
CREATE UNIQUE INDEX "notification_targets_physical_key" ON "notification_targets"("physical");

-- CreateIndex
CREATE INDEX "notification_device_grants_sessionId_idx" ON "notification_device_grants"("sessionId");

-- CreateIndex
CREATE UNIQUE INDEX "notification_outbox_eventId_targetId_key" ON "notification_outbox"("eventId", "targetId");

-- CreateIndex
CREATE INDEX "notification_deliveries_state_due_idx" ON "notification_deliveries"("state", "due");

-- CreateIndex
CREATE INDEX "notification_deliveries_targetId_created_idx" ON "notification_deliveries"("targetId", "created");

-- CreateIndex
CREATE UNIQUE INDEX "notification_deliveries_targetId_source_key" ON "notification_deliveries"("targetId", "source");

-- CreateIndex
CREATE UNIQUE INDEX "notification_attempts_deliveryId_sequence_key" ON "notification_attempts"("deliveryId", "sequence");

-- CreateIndex
CREATE INDEX "notification_digests_queued_until_idx" ON "notification_digests"("queued", "until");

-- CreateIndex
CREATE UNIQUE INDEX "notification_digests_targetId_version_until_key" ON "notification_digests"("targetId", "version", "until");

-- CreateIndex
CREATE INDEX "notification_digest_items_eventId_idx" ON "notification_digest_items"("eventId");


-- Match the committed event and the then-current subscription together, even for raw SQL producers.
CREATE TRIGGER queue_notification AFTER INSERT ON studio_notifications BEGIN
 INSERT INTO notification_outbox(eventId,targetId,version)
 SELECT NEW.id,t.id,t.version FROM notification_targets t
 JOIN notification_routes r ON r.targetId=t.id
 WHERE t.enabled=1 AND NEW.kind IN (SELECT value FROM json_each(r.events))
 AND (r.bots='[]' OR NEW.bot_id IN (SELECT value FROM json_each(r.bots)));
END;

-- An explicit revocation is different from retention pruning an expired session.
CREATE TRIGGER revoke_device AFTER UPDATE OF is_revoked ON sessions WHEN NEW.is_revoked=1 BEGIN
 DELETE FROM notification_targets WHERE id IN
 (SELECT targetId FROM notification_device_grants WHERE sessionId=NEW.id);
END;
CREATE TRIGGER cancel_removed_notice AFTER DELETE ON studio_notifications BEGIN
 UPDATE notification_deliveries SET state='cancelled',code='source' WHERE source='event/'||OLD.id AND state IN ('queued','retry','manual','digest');
END;
CREATE INDEX IF NOT EXISTS notification_source_idx ON notification_deliveries(source);

-- Monetary context without duplicating payment credentials, receipts or form answers.
DROP TRIGGER notify_order;
CREATE TRIGGER notify_order AFTER INSERT ON mini_app_orders WHEN NEW.status='pending' BEGIN
 INSERT INTO studio_notifications(kind,bot_id,ref,detail)
 SELECT 'order',NEW.bot_id,NEW.app_id,substr(name,1,64)||' · '||NEW.total_amount||' '||NEW.currency FROM mini_apps WHERE id=NEW.app_id;
END;
DROP TRIGGER notify_charge;
CREATE TRIGGER notify_charge AFTER INSERT ON stars_payments WHEN NEW.state='review' BEGIN
 INSERT INTO studio_notifications(kind,bot_id,detail) VALUES('review',NEW.bot_id,NEW.total_amount||' '||NEW.currency);
END;
DROP TRIGGER notify_payment;
CREATE TRIGGER notify_payment AFTER UPDATE OF state ON stars_payments WHEN OLD.state<>NEW.state AND NEW.state IN ('review','paid') BEGIN
 INSERT INTO studio_notifications(kind,bot_id,detail) VALUES(NEW.state,NEW.bot_id,NEW.total_amount||' '||NEW.currency);
END;
DROP TRIGGER notify_refund;
CREATE TRIGGER notify_refund AFTER INSERT ON stars_refunds BEGIN
 INSERT INTO studio_notifications(kind,bot_id,detail) VALUES('refund',NEW.bot_id,(SELECT total_amount||' '||currency FROM stars_payments WHERE bot_id=NEW.bot_id AND charge_id=NEW.charge_id));
END;
DROP TRIGGER notify_health;
CREATE TRIGGER notify_health AFTER INSERT ON health_events WHEN NEW.level IN ('failed','recovering','recovered','stopped') BEGIN
 INSERT INTO studio_notifications(kind,bot_id,ref) VALUES('health_'||NEW.level,NEW.bot_id,NEW.id);
END;
