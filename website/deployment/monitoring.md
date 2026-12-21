## Check the service and each bot separately

`GET /api/health` checks the HTTP listener and a bounded SQLite read, then reports uptime and a timestamp. A database failure returns HTTP 503 without exposing the underlying error. It can respond successfully while an individual Telegram bot is disconnected. Monitor the public URL and check bot runtime status separately through the bot dashboard or metrics.

```bash
curl -fsS https://studio.example.com/api/health
docker compose ps
docker compose logs -f --tail=100 studio
```

Use the same Compose files as the deployment. For systemd, use `journalctl -u tg-bot-studio -f`. For managed hosting, open the runtime logs after the build log succeeds. Check migration messages, database paths, memory usage, provider restarts and repeated Telegram connection errors.

## Configure Telegram alerts

Open the bot dashboard's health alert settings, enable alerts and enter the numeric destination chat ID. For a private chat, start the bot first. For a group or channel, allow the alert bot to send there. Use **Send Test Alert** to verify delivery. Set a separate fallback alert bot and chat via `HEALTH_ALERT_BOT_TOKEN` and `HEALTH_ALERT_CHAT_ID` if the primary bot's token becomes invalid.

## Scrape Prometheus metrics

Set `METRICS_BEARER_TOKEN` and recreate the Studio service. Store the exact same string in a file readable by Prometheus. The metrics endpoint reports bot status, activity, HTTP timings, memory and SQLite size. Use the actual TLS hostname and mount the bearer file into the Prometheus process.

```yaml
scrape_configs:
  - job_name: telegram-bot-studio
    scheme: https
    metrics_path: /api/metrics
    scrape_interval: 30s
    authorization:
      type: Bearer
      credentials_file: /etc/prometheus/secrets/studio-token
    static_configs:
      - targets: ['studio.example.com']
```

Verify the target is up in Prometheus. A `401` usually indicates an unset or mismatched bearer token. Avoid making metrics public because they contain bot and usage information. [Prometheus configuration](https://prometheus.io/docs/prometheus/latest/configuration/configuration/)

## Diagnose common failures

### No dashboard or a 502

Check whether `/api/health` works inside the host first. If it does, check DNS, certificate issuance, the proxy target port, and container-network attachment. If it fails locally, read startup logs: confirm production credentials, SQLite permissions and migrations. Check `ps` or the platform events for memory limits and restart loops.

### Sign-in fails after a proxy change

Verify that the browser reaches the exact public HTTPS origin and the proxy sends the correct `X-Forwarded-Proto`. Verify `TRUST_PROXY` against the forwarding path. Keep `CORS_ORIGINS` empty for the same origin and add only explicit HTTPS origins for split hosting. If `ADMIN_MASTER_KEY` was changed only in the environment, an existing database still holds its stored key. If `JWT_SECRET` changed, open a new session and verify any scan accounts.

### SQLite is empty, locked or unwritable

Check the volume name and mount path, `DB_PATH`, file ownership, disk capacity and number of replicas. A fresh sign-in setup or missing bots after redeploy can mean the service mounted a new volume. Stop before switching mounts. Check the previous volume or restore the matching backup. Never run the same SQLite volume from multiple Studio processes.

### Telegram bot fails while health is green

Use [Bot diagnostics](#screen/diagnostics) to check token validity, the poller, permissions and API connectivity. For `409 Conflict`, look for another poller or a stale webhook. For `401 Unauthorized`, verify the token with BotFather and replace revoked credentials through the dashboard. For `403 Forbidden`, check whether the bot is blocked or lacks permissions in the target chat. For `429 Too Many Requests`, inspect delivery logs, allow the retry window and reduce send pressure rather than repeatedly restarting. [Telegram connectivity](#guide/deploy/telegram)

### Mini Apps, live events or uploads fail

- **Mini App opens the wrong origin** — correct `APP_URL` and republish. Test the menu from Telegram with a trusted certificate and ensure `/tma/*` reaches Studio.
- **Live screens load but lag** — check the SSE request in the Network panel. Disable proxy buffering for streams, allow streaming timeouts and preserve any query string without logging sensitive tickets.
- **HTTP 413** — check proxy or CDN request limits for the 4 MiB upload chunks. If Telegram rejects the send after the upload succeeds, check which Bot API server is in use and its outgoing file limit.
- **Nightly backups fail** — inspect free space, owner-only permissions for `STUDIO_KEYS_DIR`, `STUDIO_BACKUP_DIR` and `DATA_DIR/backup-staging` and the startup log. Confirm `DISABLE_NIGHTLY_BACKUP` and check the newest backup with an offline integrity check.

## Review delivery and storage

- Review **Mini Apps → Stars** for unresolved payments. Verify the Telegram charge, bot, order, buyer, XTR currency and total before rechecking a receipt. A mismatch never authorizes fulfillment.
- Review failures in **Webhooks → Delivery log**. Fix receiver configuration or signing keys before retrying the same event. A successful delivery removes its stored payload.
- **Broadcast** separates confirmed successes, failures and unconfirmed attempts. An interrupted campaign can resume only with a valid saved audience. Verify unconfirmed scheduled posts and claimed Drip steps with a null due time before any manual resubmission.
- Run `bun run storage uploads` to inspect references, orphan bytes, available disk and the last backup duration. Monitor space separately on every mounted volume.

## Maintain the installation

After each release, review health, pending deliveries, migration logs and credential changes. Periodically verify you can retrieve and restore an off-host backup, inspect disk growth and old sessions, and check public TLS expiry. Rotate integration credentials as needed, revoke unused access and remove obsolete staging configurations. Keep separate test bots available for upgrade checks and recovery rehearsals.
