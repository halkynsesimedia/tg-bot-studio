## Before changing versions

1. Record the running release or commit, the server, data mount and proxy hostname. The dashboard sidebar shows the installed version. Read the target [release notes](#releases), including any releases you skip.
2. Export a current database backup and take a stopped-service copy of the full data directory. Store them and the current runtime secrets off-host. Keep the old tag or image and the pre-upgrade bytes together. [Backup procedure](#guide/deploy/backups)
3. Check available disk and memory. A failed backup, image build or migration can leave temporary files. Keep the upgrade window free of large uploads and check any active broadcasts before stopping.
4. If validating on staging, use a separate volume, separate bot tokens and isolated outgoing integrations. A copy of production data can contain active bot tokens, scheduled jobs, payment-related settings and webhook destinations.

## Enabling push and private Telegram destinations

Back up the database, other data files and the separate key directory before installing v1.0.17. Apply the bundled migration. New destinations only receive matching events created after activation. Existing panel notifications and reading positions are preserved.

Set `APP_URL` to the full public HTTPS origin, including the scheme. For Web Push you can also set `WEB_PUSH_SUBJECT` to an administrator mailto URI. Keep the versioned push keys under `STUDIO_KEYS_DIR` with the other recovery keys. Restoring an old backup can bring back revoked devices. Set `NOTIFICATIONS_PAUSED=1` before starting a restored copy, review pending deliveries, devices and Telegram destinations, then clear the flag and restart. It pauses the new worker only. Check independent legacy health alert settings separately.

Use [the workspace guide](#guide/workspace) to set up a trusted device or private chat. Activating the main topic of a chat with legacy health alerts puts that chat under the new rules. Pausing it keeps those rules in force. Removing the destination restores the old settings.

## Support inbox read status

Apply the bundled database migrations before starting the updated server. The support migration adds the last read time and unread flag to support messages. Existing chats ending in an incoming message start unread. Earlier read times are unknown. Open a test chat and check its read time. This status is shared by the team and independent of the notification bell.

## Enabling dashboard notifications

Apply the bundled database migrations before running the updated server. SQLite triggers write events to `studio_notifications` as the source transaction commits. The first upgrade includes pending group and channel approvals, the most recent unanswered message per support conversation and Stars receipts awaiting review. Historical sign-ins and completed deliveries are skipped.

Sign in, open **Notifications** and verify that the bell clears for that session. Existing sessions keep their own reading position. All dashboard operators can review the same workspace activity. The panel checks for new events every ten seconds while visible. No browser push permission or new Telegram destination is required.

Routine cleanup removes events older than 30 days. Pending chat discoveries stay until reviewed or removed. Deleting a bot or deleting a support message also removes its associated notifications. Opening the inbox only updates the session’s read position. Review the original record before taking action.

## Before the first delivery and storage migration

On a disposable copy, run `bun run storage preflight` with the new CLI and the old database. Follow the [key migration and backup drill](#guide/deploy/backups). Keep existing keys and the original volume intact. Review unsigned webhooks, interrupted legacy broadcasts and historical exports. Legacy campaigns without a reproducible recipient plan cannot resume automatically. Recheck outstanding charges before retrying fulfillment.

## Upgrading from v1.0.13

The file library migration indexes complete retained uploads referenced by bot and chat welcome settings, scheduled posts, automatic replies, announcements and reviews. It reuses stored files without copying their contents. Unattributed files, embedded legacy data and administrative imports stay outside the library. After upgrading, check an existing attachment and its bot in Shared Media Library.

## Upgrading from v1.0.12 or earlier

The v1.0.13 SQLite migration adds a plan identifier and revision to scheduled posts and delivery results and a revision to leaderboard schedules. Keep the pre-upgrade backup. Verify old pending posts, file previews and the next leaderboard run after startup. Existing posts remain independent until you explicitly [group pending posts](#modules/scheduler). Previous leaderboard runs have no per-chat retry history.

## Check active groups and queued posts

Before stopping Studio, review upcoming posts and the next reopening time for groups using [Night mode](#modules/night-mode). Telegram keeps the last applied permissions while Studio is offline. Keep the bot in the group with its restriction rights until reopening succeeds. To retire a schedule, disable it while the bot is online and verify the original sending permissions first.

After startup, verify the bot is polling and check each group's local time and permissions. Night mode checks on startup and every 15 seconds. The [post scheduler](#modules/scheduler) checks due rows for running bots every 30 seconds. Inspect pending and uncertain deliveries before resubmitting a post.

## Recover a missing Stars receipt

Use **Mini Apps → Stars → Compare with Telegram** for a running bot after an outage. Start with the first page and continue to the end. Each request reads up to 100 [Star transactions](https://core.telegram.org/bots/api#getstartransactions). Only incoming invoice payments with an `order:` payload belonging to a local, unpaid Stars order can create a new review row. Repeating the comparison preserves the original receipt. It never fulfills an order or issues a refund by itself.

Before rechecking a recovered payment, compare the charge, buyer and amount with your order. Check all available records for previous fulfillment or refunds. A [refund can reuse the charge ID](https://core.telegram.org/bots/api#startransaction). Studio records the bot and charge ID for an observed refund. It blocks unresolved receipts even if the refund arrived before the original payment on another page or in a separate Telegram update. It does not reverse previous deliveries. An absent payload, an incomplete history, a chargeback or a delivery outside Studio may need separate investigation. Keep those records under review.

## Update Docker Compose

The example uses the Compose files from the VPS guide. Omit the override file if you deploy only with `docker-compose.yml`. Replace the example tag with your chosen release.

```bash
git status --short
git fetch --tags origin
git switch --detach v1.0.17

compose=(docker compose -f docker-compose.yml -f compose.override.yml)
"${compose[@]}" config --quiet
"${compose[@]}" build studio
"${compose[@]}" up -d --no-deps studio
"${compose[@]}" ps
"${compose[@]}" logs --tail=150 studio
```

Build before replacing the running container when possible. Take the final pre-migration backup while the old version is still running or during a controlled stop. Use the existing volume, Compose project and credentials. The base repository builds from source. If you use your own registry, point the stack at a new immutable image tag and pull that image before starting it.

## Update Coolify, Dokploy and Portainer

- **Coolify / Dokploy** — after the backup, move the selected Git revision or deployment branch to the chosen release. Redeploy the existing resource on its original host. Keep the mounted volume and runtime values.
- **Portainer** — build the next tag, update the stack's `image:` reference, and redeploy with the same `/app/data` volume. Use the matching registry image name if the build was done on another host.
- **Railway / Render** — back up the attached disk at application level and trigger a deploy from the pinned revision. Keep the existing service and disk. Check build and runtime logs separately. A platform code rollback cannot restore a previous SQLite schema by itself.
- **Bun + systemd** — stop `tg-bot-studio` before an in-place rebuild, make the cold copy, check out the target tag, run `bun install --frozen-lockfile` and `bun run build` as the service user, then start and inspect the journal. [Native install](#guide/deploy/systemd)

## Keep migration state consistent

The container entrypoint and `bun run start` apply versioned Prisma migrations before the application starts. For an existing versioned database with pending migrations, keep the previous process stopped. Studio saves an encrypted snapshot in `STUDIO_BACKUP_DIR/upgrades`, restores it to private staging, checks its bytes and rehearses Prisma migrations there first. An unsuccessful rehearsal stops startup before applying changes to the source. The real upgrade also checks SQLite integrity, foreign keys and core record counts. Keep enough free disk for the extra copies and allow time for two passes when configuring startup timeouts. This check is skipped for a new or current database. Running the Prisma CLI directly bypasses the rehearsal.

Upgrade snapshots stay outside the rolling set of ten backups. Preserve their matching keys and the rest of the data directory separately. Review old recovery points after a successful rollout. Use the [restore command](#guide/deploy/backups) on a new path to recover one.

Migration and application processes use the same `DB_PATH` as the live server. If you need to examine migration status in a running Compose container:

```bash
docker compose exec studio bun node_modules/prisma/build/index.js migrate status
```

If startup is blocked, collect the migration error first. Check that the intended database is mounted, writable and has free disk. Back up and diagnose failed migrations on a copy before changing migration state. Use `migrate deploy` for releases. `migrate dev`, `db push` and `migrate reset` are development commands. A legacy database from before versioned migrations may need the `0_init` baseline. Apply it only after confirming that schema already matches the baseline, ideally on a copy first. [Prisma production troubleshooting](https://www.prisma.io/docs/orm/prisma-migrate/workflows/patching-and-hotfixing)

## Verify the deployment

- Check `/api/health` externally and review logs for migration or polling errors.
- Sign in and confirm the expected bots and records are present. Verify the installed version in the sidebar.
- Send a test command in Telegram and launch an existing Mini App from Telegram. Check a real operation used by that app.
- Review health alerts and metric scraping. Try an upload or outbound webhook if it is part of your deployment.
- Review upcoming subscriber announcements before a maintenance window. Overdue scheduled announcements become eligible when the server restarts. Cancel unwanted deliveries in History before stopping.
- Check interrupted broadcasts before resuming any delivery. Background jobs and outgoing operations may have already performed actions in Telegram before the restart.

## Roll back safely

1. Stop the affected service. Save a separate copy of its current data and logs so you can recover records created after the upgrade.
2. Select the prior image or source tag. If migrations ran, restore the pre-upgrade database and companion files from the same backup point. Restore to a new volume where possible, leaving both existing and recovered data available for inspection.
3. Start the previous release with its matching environment and restored data. Confirm only that process polls the production tokens. Verify sign-in, bot delivery and Mini Apps.
4. Reconcile changes made after the backup, including orders, form submissions and deliveries. Restoring SQLite does not undo actions already completed in Telegram. [Restore to a clean volume](#guide/deploy/backups)
