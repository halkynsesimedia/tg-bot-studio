-- The event and the originating change commit or roll back together, including raw SQL workers.
-- Never copy message bodies, form answers, session identifiers, charge IDs or credentials here.
CREATE TABLE studio_notifications (
  id INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
  kind TEXT NOT NULL,
  bot_id TEXT REFERENCES bots(id) ON DELETE CASCADE,
  ref TEXT,
  detail TEXT,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX studio_notifications_bot_id_kind_ref_idx ON studio_notifications(bot_id,kind,ref);
CREATE INDEX studio_notifications_created_at_idx ON studio_notifications(created_at);
ALTER TABLE sessions ADD COLUMN notification_cursor INTEGER NOT NULL DEFAULT 0;

-- A later login inherits prior reading progress, but never clears another open session.
CREATE TRIGGER notify_session AFTER INSERT ON sessions WHEN NEW.is_revoked=0 BEGIN
  UPDATE sessions SET notification_cursor=(
    SELECT coalesce(max(notification_cursor),0) FROM sessions WHERE operator_id IS NEW.operator_id
  ) WHERE id=NEW.id;
  INSERT INTO studio_notifications(kind,detail)
  VALUES(CASE WHEN NEW.operator_id IS NULL THEN 'login' ELSE 'operatorLogin' END,
         substr(NEW.browser,1,48)||' · '||substr(NEW.os,1,48));
END;
CREATE TRIGGER notify_security AFTER INSERT ON security_logs
WHEN NEW.event IN ('login_failed','login_throttled','master_key_changed','master_key_change_failed') BEGIN
  INSERT INTO studio_notifications(kind) SELECT NEW.event
  WHERE NEW.event='master_key_changed' OR NOT EXISTS (
    SELECT 1 FROM studio_notifications WHERE created_at>=datetime('now','-1 minute') AND kind=NEW.event
  );
END;

-- Pending discoveries are live work items. An auto-approved chat creates a connection
-- in the same transaction and never appears in the committed inbox.
CREATE TRIGGER notify_chat AFTER INSERT ON bot_groups
WHEN NEW.chat_id<0 AND NEW.type IN ('group','supergroup','channel') AND NEW.is_active=1 AND NEW.rejected=0
AND NOT EXISTS (SELECT 1 FROM chat_connections WHERE bot_id=NEW.bot_id AND chat_id=CAST(NEW.chat_id AS TEXT)) BEGIN
  INSERT INTO studio_notifications(kind,bot_id,ref,detail)
  VALUES('discovery',NEW.bot_id,NEW.chat_id,substr(NEW.title,1,96));
END;
CREATE TRIGGER notify_chat_state AFTER UPDATE OF is_active,rejected ON bot_groups
WHEN OLD.is_active<>NEW.is_active OR OLD.rejected<>NEW.rejected BEGIN
  DELETE FROM studio_notifications WHERE bot_id=NEW.bot_id AND kind='discovery' AND ref=CAST(NEW.chat_id AS TEXT);
  INSERT INTO studio_notifications(kind,bot_id,ref,detail)
  SELECT 'discovery',NEW.bot_id,NEW.chat_id,substr(NEW.title,1,96)
  WHERE NEW.chat_id<0 AND NEW.type IN ('group','supergroup','channel') AND NEW.is_active=1 AND NEW.rejected=0
    AND NOT EXISTS (SELECT 1 FROM chat_connections WHERE bot_id=NEW.bot_id AND chat_id=CAST(NEW.chat_id AS TEXT));
END;
CREATE TRIGGER notify_chat_removed AFTER DELETE ON bot_groups BEGIN
  DELETE FROM studio_notifications WHERE bot_id=OLD.bot_id AND kind='discovery' AND ref=CAST(OLD.chat_id AS TEXT);
END;
CREATE TRIGGER notify_connected AFTER INSERT ON chat_connections BEGIN
  DELETE FROM studio_notifications WHERE bot_id=NEW.bot_id AND kind='discovery' AND ref=NEW.chat_id;
END;
CREATE TRIGGER notify_reconnected AFTER UPDATE OF chat_id ON chat_connections BEGIN
  DELETE FROM studio_notifications WHERE bot_id=NEW.bot_id AND kind='discovery' AND ref=NEW.chat_id;
END;
CREATE TRIGGER notify_support AFTER INSERT ON support_messages WHEN NEW.direction='in' BEGIN
  INSERT INTO studio_notifications(kind,bot_id,ref,detail)
  VALUES('support',NEW.bot_id,NEW.id,NULL);
END;
CREATE TRIGGER notify_support_removed AFTER DELETE ON support_messages WHEN OLD.direction='in' BEGIN
  DELETE FROM studio_notifications WHERE bot_id=OLD.bot_id AND kind='support' AND ref=OLD.id;
END;
CREATE TRIGGER notify_session_end AFTER UPDATE OF is_revoked ON sessions
WHEN OLD.is_revoked=0 AND NEW.is_revoked=1 BEGIN
  INSERT INTO studio_notifications(kind,detail) VALUES('sessionEnded',substr(NEW.browser,1,48)||' · '||substr(NEW.os,1,48));
END;
CREATE TRIGGER notify_health AFTER INSERT ON health_events
WHEN NEW.level IN ('failed','recovering','recovered','stopped') BEGIN
  INSERT INTO studio_notifications(kind,bot_id) VALUES('health_'||NEW.level,NEW.bot_id);
END;
CREATE TRIGGER notify_schedule AFTER UPDATE OF status ON scheduled_posts
WHEN NEW.status<>OLD.status AND NEW.status IN ('failed','unconfirmed','partial_failed','partial_unknown','done') BEGIN
  INSERT INTO studio_notifications(kind,bot_id,ref,detail)
  VALUES(CASE WHEN NEW.status='done' THEN 'posted' WHEN NEW.status IN ('partial_unknown','unconfirmed')
    THEN 'postUnknown' ELSE 'postFailed' END,NEW.bot_id,NEW.id,NEW.target_chat_id);
END;
CREATE TRIGGER notify_broadcast AFTER UPDATE OF status ON broadcasts
WHEN NEW.status<>OLD.status AND NEW.status IN ('interrupted','failed','done') BEGIN
  INSERT INTO studio_notifications(kind,bot_id,ref)
  VALUES(CASE WHEN NEW.status<>'done' THEN 'broadcastStopped'
    WHEN NEW.failed_count>0 OR EXISTS (SELECT 1 FROM broadcast_unconfirmed WHERE broadcast_id=NEW.id) THEN 'broadcastErrors'
    ELSE 'broadcastDone' END,NEW.bot_id,NEW.id);
END;
CREATE TRIGGER notify_webhook AFTER UPDATE OF state ON webhook_deliveries
WHEN NEW.state='failed' AND OLD.state<>NEW.state BEGIN
  INSERT INTO studio_notifications(kind,bot_id,ref) VALUES('webhookFailed',NEW.bot_id,NEW.id);
END;
CREATE TRIGGER notify_form AFTER INSERT ON form_submissions BEGIN
  INSERT INTO studio_notifications(kind,bot_id,ref,detail)
  SELECT 'form',bot_id,id,substr(name,1,96) FROM mini_apps WHERE id=NEW.app_id;
END;
CREATE TRIGGER notify_order AFTER INSERT ON mini_app_orders WHEN NEW.status='pending' BEGIN
  INSERT INTO studio_notifications(kind,bot_id,ref,detail)
  SELECT 'order',bot_id,id,substr(name,1,96) FROM mini_apps WHERE id=NEW.app_id;
END;
CREATE TRIGGER notify_charge AFTER INSERT ON stars_payments WHEN NEW.state='review' BEGIN
  INSERT INTO studio_notifications(kind,bot_id) VALUES('review',NEW.bot_id);
END;
CREATE TRIGGER notify_payment AFTER UPDATE OF state ON stars_payments
WHEN OLD.state<>NEW.state AND NEW.state IN ('review','paid') BEGIN
  INSERT INTO studio_notifications(kind,bot_id) VALUES(NEW.state,NEW.bot_id);
END;
CREATE TRIGGER notify_refund AFTER INSERT ON stars_refunds BEGIN
  INSERT INTO studio_notifications(kind,bot_id) VALUES('refund',NEW.bot_id);
END;
CREATE TRIGGER notify_vip AFTER UPDATE OF state,invite_status ON vip_subscriptions
WHEN (NEW.state<>OLD.state AND NEW.state IN ('expired','active')) OR (NEW.invite_status='failed' AND OLD.invite_status IS NOT 'failed') BEGIN
  INSERT INTO studio_notifications(kind,bot_id,ref) VALUES(
    CASE WHEN NEW.invite_status='failed' AND OLD.invite_status IS NOT 'failed' THEN 'inviteFailed'
    WHEN NEW.state='expired' THEN 'vipExpired' ELSE 'vipActive' END,NEW.bot_id,NEW.id);
END;
CREATE TRIGGER notify_giveaway AFTER UPDATE OF status ON giveaways WHEN NEW.status='finished' AND OLD.status<>NEW.status BEGIN
  INSERT INTO studio_notifications(kind,bot_id,ref,detail) VALUES('giveaway',NEW.bot_id,NEW.id,substr(NEW.title,1,96));
END;

-- Backfill only outstanding work. Never replay completed sends or historical logins.
INSERT INTO studio_notifications(kind,bot_id,ref,detail)
SELECT 'discovery',g.bot_id,g.chat_id,substr(g.title,1,96) FROM bot_groups g
WHERE g.chat_id<0 AND g.type IN ('group','supergroup','channel') AND g.is_active=1 AND g.rejected=0
  AND NOT EXISTS (SELECT 1 FROM chat_connections c WHERE c.bot_id=g.bot_id AND c.chat_id=CAST(g.chat_id AS TEXT));
INSERT INTO studio_notifications(kind,bot_id,ref,detail)
SELECT 'support',bot_id,id,NULL FROM (
  SELECT id,bot_id,telegram_id,direction,row_number() OVER (PARTITION BY bot_id,telegram_id ORDER BY created_at DESC,rowid DESC) AS pos
  FROM support_messages WHERE direction='in' OR (direction='out' AND coalesce(media_type,'')<>'deleted')
) WHERE pos=1 AND direction='in';
INSERT INTO studio_notifications(kind,bot_id) SELECT 'review',bot_id FROM stars_payments WHERE state='review';
