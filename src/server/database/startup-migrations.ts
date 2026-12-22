import { Database } from 'bun:sqlite';
import { createHash } from 'node:crypto';
import { createReadStream, existsSync, lstatSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { encryptSnapshot, restoreSnapshot, snapshotMetadata } from './backup-archive';
import { privateDirectory, StudioKeys } from './studio-keys';

type Counts = Record<string, number>;
const migrationsPath = resolve(__dirname, '../../../prisma/migrations');

function verifyCounts(before: Counts, after: Counts) {
  for (const name of [
    'bots',
    'bot_users',
    'broadcasts',
    'scheduled_posts',
    'scheduled_post_files',
    'score_schedules',
    'scan_accounts',
    'support_messages',
    'mini_app_orders',
    'stored_uploads',
    'stored_upload_chunks',
  ]) {
    if (name in before && before[name] !== after[name])
      throw new Error('Row count changed during upgrade for ' + name);
  }
}

async function fingerprint(file: string) {
  const hash = createHash('sha256');
  for await (const block of createReadStream(file)) hash.update(block);
  return hash.digest('hex');
}

/** Run the same release CLI for the disposable copy and for the real migration. */
function deploy(dbPath: string, rehearsal: boolean) {
  const migration = Bun.spawnSync(
    [
      process.execPath,
      '--no-env-file',
      resolve(__dirname, '../../../node_modules/prisma/build/index.js'),
      'migrate',
      'deploy',
    ],
    {
      cwd: resolve(__dirname, '../../..'),
      env: { ...process.env, DB_PATH: dbPath },
      stdout: rehearsal ? 'pipe' : 'inherit',
      stderr: rehearsal ? 'pipe' : 'inherit',
    },
  );
  if (migration.exitCode !== 0) {
    const code = migration.stderr?.toString().match(/\bP\d{4}\b/)?.[0];
    throw new Error(
      (rehearsal ? 'Migration rehearsal failed on an isolated copy' : 'Prisma migration failed') +
        (code ? ' (' + code + ')' : '') +
        '. Inspect migration status on a copy before retrying.',
    );
  }
}

/** The caller must stop the old Studio writer before replacing a deployment. */
export async function prepareUpgrade(dbPath: string) {
  if (!existsSync(dbPath)) return null;
  const stat = lstatSync(dbPath);
  if (!stat.isFile()) throw new Error('Expected a regular SQLite database file');
  if (!stat.size && !existsSync(dbPath + '-wal')) return null;
  const source = new Database(dbPath, { readonly: true });
  let staging: string | undefined;
  const data = resolve(process.env.DATA_DIR || 'data');
  let targetMigration: string;
  try {
    const tables = source
      .query("SELECT name FROM sqlite_schema WHERE type='table' AND name NOT LIKE 'sqlite_%'")
      .values()
      .map((row) => row[0]);
    if (!tables.length) return null;
    if (!tables.includes('_prisma_migrations') || !tables.includes('bots'))
      throw new Error(
        'Unrecognized or unversioned database. Review the migration baseline on a copy.',
      );
    const applied = new Set(
      source
        .query(
          'SELECT migration_name FROM _prisma_migrations WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL',
        )
        .values()
        .map((row) => row[0]),
    );
    const pending = readdirSync(migrationsPath)
      .filter((name) => /^\d+_/.test(name) && !applied.has(name))
      .sort();
    if (!pending.length) return null;
    targetMigration = pending[pending.length - 1];
    if (
      source
        .query(
          'SELECT 1 FROM _prisma_migrations WHERE finished_at IS NULL AND rolled_back_at IS NULL LIMIT 1',
        )
        .get()
    )
      throw new Error('A previous migration is incomplete. Inspect migration status on a copy.');
    const base = privateDirectory(join(data, 'backup-staging'));
    staging = mkdtempSync(join(base, 'upgrade-'));
    source.query('VACUUM INTO ?').run(join(staging, 'snapshot.sqlite'));
  } catch (error) {
    if (staging) rmSync(staging, { recursive: true, force: true });
    throw error;
  } finally {
    source.close();
  }
  try {
    const snapshot = join(staging, 'snapshot.sqlite');
    const copy = join(staging, 'rehearsal.sqlite');
    const keys = new StudioKeys();
    const dir = privateDirectory(
      resolve(process.env.STUDIO_BACKUP_DIR || join(data, 'backups', 'encrypted')),
    );
    if (dir === keys.dir || dir === join(data, 'backup-staging'))
      throw new Error('Use separate directories for archive, staging and keys');
    const upgrades = privateDirectory(join(dir, 'upgrades'));
    // Reuse a byte-identical snapshot on a retry. Upgrade archives are independent
    // from the ten regular backups and are never removed by automated pruning.
    const original = await fingerprint(snapshot);
    const archive = join(upgrades, 'before-' + targetMigration + '-' + original + '.db.enc');
    if (!existsSync(archive)) await encryptSnapshot(snapshot, archive, keys);
    rmSync(snapshot);
    const before = await restoreSnapshot(archive, copy, keys);
    if ((await fingerprint(copy)) !== original)
      throw new Error('Restored upgrade copy differs from the database snapshot');
    deploy(copy, true);
    const after = snapshotMetadata(copy, true);
    verifyCounts(before.counts, after.counts);
    if (after.schema !== targetMigration)
      throw new Error('Rehearsal did not reach the expected schema');
    return { archive, before, targetMigration };
  } finally {
    rmSync(staging, { recursive: true, force: true });
  }
}

export async function migrateAtStartup() {
  const file = resolve(process.env.DB_PATH || 'data/studio.sqlite');
  const prepared = await prepareUpgrade(file);
  if (prepared)
    console.log('Encrypted pre-upgrade snapshot restored and migration rehearsed successfully.');
  deploy(file, false);
  if (prepared) {
    const migrated = snapshotMetadata(file, true);
    verifyCounts(prepared.before.counts, migrated.counts);
    if (migrated.schema !== prepared.targetMigration)
      throw new Error('Unexpected deployed database schema');
    console.log(
      'Upgrade complete. SQLite integrity, foreign keys and core record counts verified.',
    );
  }
}

if (import.meta.main) {
  migrateAtStartup().catch((error) => {
    console.error(
      'Database startup stopped.',
      error instanceof Error ? error.message : 'Check upgrade storage and migration status.',
    );
    process.exitCode = 1;
  });
}
