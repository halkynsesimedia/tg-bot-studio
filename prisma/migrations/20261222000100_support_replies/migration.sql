CREATE TABLE support_replies (
 bot_id TEXT NOT NULL, admin_chat_id BIGINT NOT NULL, admin_message_id INTEGER NOT NULL,
 message_id TEXT NOT NULL REFERENCES support_messages(id) ON DELETE CASCADE ON UPDATE CASCADE,
 operator_id BIGINT,
 PRIMARY KEY(bot_id,admin_chat_id,admin_message_id)
);
CREATE INDEX support_replies_message_id_idx ON support_replies(message_id);
