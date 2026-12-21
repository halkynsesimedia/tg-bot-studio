## Where to set values

- **Compose** reads `.env` for substitution. The `studio.environment` section of `docker-compose.yml` controls which values reach the container. `NODE_ENV`, the internal port and data paths are fixed in that file.
- **Coolify and Dokploy** pass the project environment through the Compose definition. **Portainer**, when using the example stack, passes through only the keys listed in that stack.
- **Railway and Render** provide service variables directly to the Dockerfile's running service. **systemd** loads its `EnvironmentFile`. Keep secrets out of Git and build arguments.
- After edits, recreate the container or redeploy on your platform. Restart the systemd service to reread its environment file. Check health and the affected feature after the change.

## Required production settings

- **`ADMIN_MASTER_KEY`** seeds the dashboard's Argon2id hash on first database boot. Generate a strong value and keep it in a password manager. For an existing database, use **Security → Change Master Key** to update the stored hash. Changing only the environment value leaves the existing login key in place. Review or revoke sessions separately in [Security & sessions](#screen/security).
- **`JWT_SECRET`** signs dashboard sessions. Use an independent credential. Rotation revokes dashboard sessions. The former signing secret is needed to migrate older scan accounts. Current MTProto sessions use separate versioned keys. See [backup and rotation](#guide/deploy/backups).
- **`NODE_ENV`** should be `production` for a live server. The Dockerfile and Compose already set it. Production rejects empty credentials and the documented development defaults `admin123` and `change_this_secret_in_production`.
- **`APP_URL`** is the external origin, for example `https://studio.example.com`. Use HTTPS when launching from Telegram. Use the external hostname without a proxy target port or path. Mini App Studio can accept an explicit public base URL at publish time. The private operator bot uses `APP_URL` itself.

```dotenv
NODE_ENV=production
ADMIN_MASTER_KEY=replace_with_first_random_value
JWT_SECRET=replace_with_second_random_value
APP_URL=https://studio.example.com
PORT=3000
TRUST_PROXY=1
CORS_ORIGINS=
DATA_DIR=/app/data
DB_PATH=/app/data/studio.sqlite
```

## Network and data paths

- **`PORT`** defaults to `3000`. Keep it at `3000` for the shipped container health check, even if you publish a different host port. On a native install, change the probe and reverse-proxy target with the listener.
- **`LISTEN_HOST`** can bind native deployments to `127.0.0.1`. Leave it unset in Docker.
- **`TRUST_PROXY`** defaults to disabled for a direct server. Compose assumes one proxy unless overridden. Use `0` for direct connections, `1` only behind a trusted proxy that replaces forwarded headers, or trusted IP ranges for multiple paths. The sample environment sets `0`. Validate the client IP and HTTPS scheme before enabling forwarding. [Express proxy settings](https://expressjs.com/en/guide/behind-proxies.html)
- **`CORS_ORIGINS`** defaults to empty for same-origin access. Production accepts only exact HTTPS origins, separated by commas, without paths or wildcards. Browser requests from other origins to the API receive 403. Requests without Origin still require normal authentication. Development can use an explicit HTTP origin or `*`. Use the same origin for the normal Studio cookie login.
- **`STUDIO_KEYS_DIR`** stores owner-only session and archive keys. **`STUDIO_BACKUP_DIR`** holds encrypted archives. Native defaults are `DATA_DIR/keys` and `DATA_DIR/backups/encrypted`. Compose mounts keys and archives separately at `/app/keys/private` and `/app/backups/encrypted` inside their volumes. **`STUDIO_LEGACY_JWT_FILE`** is an optional owner-only file for legacy session migration. With Compose, mount this file read-only and add its container path to `studio.environment` explicitly. The shipped Compose file does not forward this variable.
- **`DATA_DIR`** defaults to `data` and stores backup staging files and disk-based feature data such as AI conversations, games and achievement icons. Docker uses `/app/data`. Mount it on persistent storage and make it writable by the runtime user.
- **`DB_PATH`** defaults to `./data/studio.sqlite` on a native process and `/app/data/studio.sqlite` in the container. It drives both the SQLite runtime and the Prisma migration datasource. When moving storage, update `DB_PATH` and `DATA_DIR` together. The legacy `DATABASE_URL` line in older environment templates does not control the current SQLite path.

## Telegram, integration and security options

- **`ADMIN_CLIENT_BOT_TOKEN`** and **`ADMIN_CLIENT_USER_IDS`** are empty by default. Set a dedicated BotFather token and a comma-separated list of numeric Telegram user IDs such as `123456789,987654321`. This bot launches the operator dashboard from a private chat. [Operator access](#guide/access)
- **`STUDIO_AGENT_READ_TOKEN`** and **`STUDIO_AGENT_WRITE_TOKEN`** are empty by default. Use different values of 32–512 characters and pass the selected credential in `X-Studio-Agent-Token` over HTTPS. Leave write access unset for a read-only automation. Rotate or clear the corresponding variable and redeploy to revoke access.
- **`TELEGRAM_BOT_API_ROOT`** defaults to `https://api.telegram.org`. Set a private URL such as `http://telegram-bot-api:8081` for a compatible local server. **`TELEGRAM_BOT_API_FILES_DIR`** is empty by default. Set it only when you mount the local API's returned file paths. [Local Bot API setup](#guide/deploy/telegram)
- **`AI_GAME_ORIGIN`** is empty by default. To use separate hosting for sandboxed AI games, point an HTTPS origin to the Studio service so it can serve game content from a different origin than the dashboard. Add the matching proxy hostname and verify a game opens before enabling this for members.
- **`WEBHOOKS_ALLOW_PRIVATE`** defaults to `0`. `1` lets outgoing webhooks reach private and loopback targets. Leave the default for ordinary public hosting. [Webhooks Hub](#modules/webhooks)
- **`SERVICE_FQDN_STUDIO`**, **`SERVICE_FQDN_STUDIO_3000`** and **`COOLIFY_URL`** are deployment-platform variables. Compose passes the service variables through. The Mini App publisher can fall back to a platform URL when no explicit URL is set. An explicit `APP_URL` keeps published URLs predictable across platforms.

## Operations and backups

- **`METRICS_BEARER_TOKEN`** is empty by default. Set a separate random secret and configure Prometheus to send it as an Authorization bearer token. With an empty token, use an authenticated dashboard session to inspect `/api/metrics`.
- **`HEALTH_ALERT_BOT_TOKEN`** and **`HEALTH_ALERT_CHAT_ID`** are empty by default. Provide the fallback Telegram bot token and numeric destination chat ID to support alerts when the affected bot cannot send. The variables override corresponding settings stored through the dashboard. Configure and test alerts per bot.
- **`DISABLE_NIGHTLY_BACKUP`** defaults to `0`. `1` disables the automatic once-per-UTC-day SQLite backup. Manual backup endpoints stay available. [Backup and restore](#guide/deploy/backups)

## Retention defaults

Each value is an age in days. For these configurable windows, `0` disables the corresponding cleanup. Background cleanup runs on startup and periodically while Studio runs. Shorter windows can delete existing records on the next pass, so back up before lowering them.

- `RETENTION_AI_CHAT_DAYS=90` — AI chat history, messages, usage and game conversation memory.
- `RETENTION_SUPPORT_DAYS=180` — support messages.
- `RETENTION_SECURITY_LOGS_DAYS=180` — security logs.
- `RETENTION_ORDERS_DAYS=365` covers completed or closed Mini App orders. Pending payments remain available for settlement.
- `RETENTION_PAYMENT_DETAILS_DAYS=0` keeps payment details independent of order history. With a positive value, settled rows lose their buyer, order, currency and amount after that many days. The bot, charge ID, state and dates remain to suppress duplicate payment events. Pending and disputed receipts are excluded.
- `RETENTION_FORMS_DAYS=0` keeps all form submissions. Set a positive age for time-based cleanup. The panel shows the active policy and streams retained answers in batches of 100. Form and support retention also clears expired copies from the webhook queue, including failed attempts.
- `RETENTION_LINKS_DAYS=90` — tracked links.
- `RETENTION_HEALTH_DAYS=30` — bot health events.
- `RETENTION_BROADCASTS_DAYS=180` — completed campaigns and related audience snapshots. Resumable deliveries and unfinished experiments are protected.
- `RETENTION_SESSIONS_DAYS=30` — dashboard sessions by last activity.
- `RETENTION_FLOW_STATE_ORPHAN_DAYS=30` — old flow state that references missing flows.
- `RETENTION_VOLUME_KEYS_DAYS=7` — daily message-volume setting keys.

Generated AI game files and stale extraction markers also have separate built-in cleanup rules.
