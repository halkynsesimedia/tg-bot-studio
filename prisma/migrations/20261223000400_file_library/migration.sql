ALTER TABLE stored_uploads ADD COLUMN library_bot_id TEXT;
ALTER TABLE media_assets ADD COLUMN folder TEXT;
ALTER TABLE media_assets ADD COLUMN favorite BOOLEAN NOT NULL DEFAULT false;
CREATE INDEX media_assets_bot_id_created_at_idx ON media_assets(bot_id, created_at);

-- Only index existing complete attachments with identifiable bot references.
WITH documents(bot, body) AS (
 SELECT bot_id,config_json FROM bot_modules WHERE module_key='welcome'
 UNION ALL SELECT bot_id,config_json FROM chat_module_settings WHERE module_key='welcome'
 UNION ALL SELECT bot_id,content_json FROM broadcasts WHERE content_json IS NOT NULL
 UNION ALL SELECT bot_id,telegram_json FROM scheduled_posts WHERE telegram_json IS NOT NULL
 UNION ALL SELECT bot_id,request_json FROM broadcast_reviews
), refs(bot, file) AS (
 SELECT p.bot_id, f.upload_id FROM scheduled_posts p JOIN scheduled_post_files f ON p.id=f.post_id
 UNION SELECT a.bot_id,f.upload_id FROM autoresponders a JOIN autoresponder_album_files f ON a.id=f.autoresponder_id
 UNION SELECT bot_id,substr(media_url,8) FROM autoresponders WHERE media_url LIKE 'upload:%'
 UNION SELECT bot_id,substr(media_url,8) FROM scheduled_posts WHERE media_url LIKE 'upload:%'
 UNION SELECT d.bot, CASE WHEN j.key='uploadId' THEN j.value ELSE substr(j.value,8) END
 FROM documents d, json_tree(CASE WHEN json_valid(d.body) THEN d.body ELSE '{}' END) j
 WHERE j.type='text' AND (j.key='uploadId' OR (j.key IN ('mediaUrl','goodbyeMediaUrl') AND j.value LIKE 'upload:%'))
)
INSERT INTO media_assets(id,bot_id,name,source,value,kind,mime_type,file_size,created_at)
SELECT lower(hex(randomblob(4)))||'-'||lower(hex(randomblob(2)))||'-4'||substr(lower(hex(randomblob(2))),2)||'-8'||substr(lower(hex(randomblob(2))),2)||'-'||lower(hex(randomblob(6))),
 r.bot,u.file_name,'upload','upload:'||u.id,
 CASE WHEN u.mime='image/gif' THEN 'animation'
 WHEN u.mime IN ('image/png','image/jpeg','image/webp') AND u.size<=10000000 THEN 'photo'
 WHEN u.mime='video/mp4' THEN 'video' WHEN u.mime='audio/ogg' THEN 'voice'
 WHEN u.mime IN ('audio/mpeg','audio/mp4') THEN 'audio' ELSE 'document' END,
 u.mime,u.size,strftime('%Y-%m-%dT%H:%M:%fZ','now')
FROM refs r JOIN stored_uploads u ON u.id=r.file JOIN bots b ON b.id=r.bot
WHERE u.complete=1 AND u.retained=1 AND u.purpose='attachment'
 AND NOT EXISTS(SELECT 1 FROM media_assets a WHERE a.bot_id=r.bot AND a.value='upload:'||u.id);
