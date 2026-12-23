## What to preserve

Use one Studio process per database. SQLite and the bot pollers share state. Keep a recovery set for each release.

- A verified `.db.enc` snapshot includes database rows, retained upload chunks and referenced achievement icons. The archive authenticates its schema, row counts and key version together with its content.
- Include the other files under `DATA_DIR`, including generated games and file-based AI conversations, in an encrypted filesystem backup. Keep database and WAL companions together when making a cold copy.
- Preserve **all versions** and current pointers from `STUDIO_KEYS_DIR` in a separate, access-controlled recovery location. A snapshot without its backup key cannot be restored. Reading restored scan accounts also requires the session key versions in use at snapshot time.
- Keep runtime credentials, image or commit, proxy settings, mount names and ownership separately. A configuration JSON export contains attachment references and omits credentials. Use the full recovery set when moving an installation.

The supplied Compose stack uses `tg_bot_studio_data` at `/app/data`, `tg_bot_studio_keys` at `/app/keys` and `tg_bot_studio_backups` at `/app/backups`. Mount all three persistently. Use separate off-host copies and a distinct access policy for keys. On a native installation the default subdirectories are `DATA_DIR/keys` and `DATA_DIR/backups/encrypted`. Configure dedicated paths before first use. The service account needs owner-only directories (0700) and key files (0600). Never check recovery material into Git.

## Commands and upgrade checks

Run `bun run storage` from a source checkout with its normal runtime environment. In the production image, replace that prefix with `bun dist/server/database/storage.cli.js`. For example, from the Compose project use `docker compose exec studio bun dist/server/database/storage.cli.js backup` for an online snapshot. For offline actions stop Studio and use `docker compose run --rm --no-deps studio bun dist/server/database/storage.cli.js` followed by the command. Use paths inside mounted storage so results survive a one-off container.

1. Before the first upgrade, save a cold recovery point, the old JWT signing secret and any old database backups. Point the new CLI at a copy of the existing database before starting migrations. `bun run storage preflight` reports signing keys that need attention by bot and hook ID, old session counts and legacy form collections. It never prints the keys. Rotate flagged hooks with each receiver. Outgoing deliveries with short or missing keys stay failed until a valid key is configured and the operator requests a retry.
2. Preserve the old `JWT_SECRET` during migration of legacy scan sessions. If it has already changed, mount the previous value as an owner-only file at `STUDIO_LEGACY_JWT_FILE` during recovery. The service rewrites readable sessions using a versioned session key and verifies them inside a transaction. Check the migrated and unavailable counts. Restore the key or reconnect any account shown as unavailable. Remove the temporary file setting after verification.
3. For each **closed, standalone** legacy SQLite backup, run `bun run storage protect /private/old.db /vault/old.db.enc`. This creates a separate encrypted copy and tests restoration. A live WAL database must be snapshotted or copied cold with its companions first. Preserve the original until you have verified the recovery set off-host.
4. After the upgrade run preflight again. Check the support inbox and send one test reply. Only topics with a known admin chat and an unambiguous member in message history are carried over. Unverified mappings will be replaced when the next request opens a topic. Resolve retained malformed or unmatched form collections using the original backup. Test an existing integration and a representative import on a disposable installation.

## Take and verify a snapshot

An online `VACUUM INTO` snapshot is created in private staging storage, then streamed into an AES-256-GCM archive. Allow free space for an uncompressed database, an encrypted output and the restore drill. Keep the staging volume private and encrypted at rest. Check for interrupted staging work after an unclean shutdown with Studio stopped.

```bash
bun run storage backup
bun run storage verify /vault/snapshot.db.enc
```

Replace the example archive path with the actual filename from the backup result. The API provides `POST /api/backup`, `GET /api/backup` and `GET /api/backup/<filename>/download` to an authenticated operator. Downloads contain encrypted data. The server keeps the newest ten managed archives. Encrypted `upgrades/before-*.db.enc` archives created by the startup migration guard are retained separately. They contain the pre-upgrade SQLite snapshot. Keep the matching files under `DATA_DIR` and all required keys, including the old JWT for any legacy scan accounts. The first maintenance pass each UTC day takes one snapshot unless `DISABLE_NIGHTLY_BACKUP=1`. Archive older recovery sets off-host according to your retention policy.

## Restore into a clean installation

1. Stop polling on the source before switching hosts. For a drill, isolate the target from Telegram and external webhooks. Do not start two copies against the same bot tokens.
2. Restore the separate key directory to the target. Check ownership, restore the matching release and non-database data, then provide its runtime configuration.
3. Use an empty directory with owner-only access. `bun run storage restore /vault/snapshot.db.enc /recovery/studio.sqlite` authenticates the archive, checks SQLite integrity, foreign keys, schema and row counts, and creates a **new** file. It refuses to replace an existing database or its journal files.
4. Compare expected bot and transaction counts, sample an attachment, verify scan-account access, and record the elapsed recovery time. Point `DB_PATH` at the restored file and run the intended migrations. Verify `/api/health`, sign-in, pending payments, webhook retries, interrupted broadcasts and scheduled posts before allowing traffic.
5. If validation fails, keep both the original volume and recovery copy. Roll back with the old release and its matching pre-upgrade recovery set. Reconcile external actions since the backup before resuming deliveries.

## Rotate credentials

Changing `JWT_SECRET` revokes panel sessions. Migrated scan sessions continue to use their independent keys. For storage key rotation, stop Studio and run `bun run storage rotate`. It creates and verifies a backup, checks every readable scan session, rotates both key families, verifies the rewritten count and reads the previous archive again. If a check fails, preserve old key versions and restore missing files before retrying. Back up the updated key directory immediately, then make and verify a new snapshot. Retain each version while any archive needs it.

## Review stored uploads

Completed panel attachments are retained in SQLite as soon as they enter the bot library. Include their size when planning backups. Removing a library entry does not immediately purge file bytes. Administrative imports remain temporary.

Temporary unclaimed files expire after 24 hours on the next upload. Claimed files require explicit maintenance. Files in albums, posts, responders, templates, modules, chat overrides, flows, media, campaigns and exported configurations can be shared.

1. `bun run storage uploads` performs a read-only inventory. Check individual references, totals by source, orphan bytes, available space on the data volume and the last backup duration in milliseconds. Check backup-volume free space separately.
2. New configuration downloads automatically protect referenced files. For **each previous export still in use**, run `bun run storage pin-export /private/config.json`. Keep its export ID. Release an ID with `bun run storage release-export ID --confirm-retired` only when all copies of that export are retired. If you cannot inventory old exports, leave retained files in place.
3. `bun run storage uploads-mark` records the first zero-reference observation. Reuse clears the mark. Wait at least 30 days and inspect `uploads` again. Review the exact eligible IDs and their `reviewId`.
4. Stop Studio for maintenance. Only after explicit approval run `bun run storage uploads-prune REVIEW_ID --confirm-reviewed-exports` with the reviewed ID. The command takes a fresh encrypted snapshot, restores it to a private directory, checks the restored chunks, repeats the inventory in a transaction and cancels if the reviewed set changed. Keep the snapshot and its keys.
5. Inspect again. Released SQLite pages may be reused internally without shrinking the database file immediately.

[Runtime configuration](#guide/deploy/configuration) · [Updates and rollback](#guide/deploy/updates) · [SQLite backup techniques](https://sqlite.org/backup.html)
