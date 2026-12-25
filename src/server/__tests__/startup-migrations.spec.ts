import { expect, test } from 'bun:test';
import { Database } from 'bun:sqlite';
import { copyFileSync, cpSync, mkdtempSync, readdirSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join, resolve } from 'node:path';
import { migrateAtStartup, prepareUpgrade } from '../database/startup-migrations';
import { restoreSnapshot } from '../database/backup-archive';
import { HealthController } from '../health.controller';
import { studioDb } from './helpers/studio-db';
import { StudioKeys } from '../database/studio-keys';

const repo = resolve(__dirname, '../../..');
const release = '20261225000200_notification_delivery';

async function legacy(
  check: (path: string, dir: string) => Promise<void>,
  before = '20261219000100_reliable_delivery',
) {
  const dir = mkdtempSync(join(tmpdir(), 'studio-legacy-'));
  const path = join(dir, 'previous.sqlite');
  const env: Record<string, string> = {
    DB_PATH: path,
    DATA_DIR: dir,
    STUDIO_BACKUP_DIR: join(dir, 'archives'),
    STUDIO_KEYS_DIR: join(dir, 'keys'),
  };
  const old = new Map(Object.keys(env).map((key) => [key, process.env[key]]));
  try {
    Object.assign(process.env, env);
    cpSync(join(repo, 'prisma'), join(dir, 'prisma'), {
      recursive: true,
      // Reproduce an actual historical schema, without later migrations that depend on missing tables.
      filter: (from) => !/^\d{14}_/.test(basename(from)) || basename(from) < before,
    });
    copyFileSync(join(repo, 'prisma.config.ts'), join(dir, 'prisma.config.ts'));
    symlinkSync(join(repo, 'node_modules'), join(dir, 'node_modules'), 'junction');
    const init = Bun.spawnSync(
      [
        process.execPath,
        '--no-env-file',
        join(repo, 'node_modules/prisma/build/index.js'),
        'migrate',
        'deploy',
      ],
      { cwd: dir, env: { ...process.env, ...env }, stdout: 'pipe', stderr: 'pipe' },
    );
    expect(init.exitCode).toBe(0);
    const db = new Database(path);
    try {
      db.exec(
        "PRAGMA journal_mode=WAL; INSERT INTO bots(id,name,token,is_active) VALUES ('old','Fixture','fixture',0)",
      );
      expect(
        db
          .query('SELECT count(*) FROM _prisma_migrations WHERE migration_name=?')
          .values(release)[0][0],
      ).toBe(0);
    } finally {
      db.close();
    }
    await check(path, dir);
  } finally {
    for (const [key, value] of old) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    rmSync(dir, { recursive: true, force: true });
  }
}

test('rehearses on an encrypted recovery copy, preserves WAL data and skips an already current database', async () => {
  await legacy(async (path, dir) => {
    const db = new Database(path);
    try {
      db.exec("INSERT INTO bots(id,name,token,is_active) VALUES ('recent','Recent','recent',0)");
      db.exec(`INSERT INTO scheduled_posts(id,bot_id,target_chat_id,message_text,scheduled_at,status)
         VALUES ('old-post','old','-42','Legacy','2030-01-01T12:00:00Z','pending');
         INSERT INTO scheduled_post_files(post_id,position,file_name,data) VALUES ('old-post',0,'old.pdf',X'010203');
         INSERT INTO score_schedules(id,bot_id,name,chat_ids_json,run_at) VALUES ('old-score','old','Weekly','["-42"]','2030-01-01T12:00:00Z');`);
      db.exec(`INSERT INTO bot_groups(bot_id,chat_id,title,type) VALUES ('old',-202,'Club','group');
        INSERT INTO support_messages(id,bot_id,telegram_id,direction,created_at) VALUES
          ('first','old',11,'in','2026-01-01'),('latest','old',11,'in','2026-01-02'),
          ('answered','old',22,'in','2026-01-01'),('reply','old',22,'out','2026-01-02');`);
      const prepared = await prepareUpgrade(path);
      expect(prepared?.targetMigration).toBe(release);
      expect(prepared?.before.counts.bots).toBe(2);
      expect(prepared?.before.counts.scheduled_post_files).toBe(1);
      expect(
        db.query("SELECT name FROM sqlite_schema WHERE name='stars_refunds'").get(),
      ).toBeNull();
      expect(
        (await restoreSnapshot(prepared!.archive, join(dir, 'restored.sqlite'), new StudioKeys()))
          .counts.bots,
      ).toBe(2);
    } finally {
      db.close();
    }
    await migrateAtStartup();
    expect(await prepareUpgrade(path)).toBeNull();
    const migrated = new Database(path, { readonly: true });
    try {
      expect(migrated.query('SELECT count(*) FROM notification_outbox').values()).toEqual([[0]]);
      expect(
        migrated.query('SELECT kind,ref FROM studio_notifications ORDER BY kind').values(),
      ).toEqual([
        ['discovery', '-202'],
        ['support', 'latest'],
      ]);
      expect(migrated.query('SELECT count(*) FROM bots').values()).toEqual([[2]]);
      expect(
        migrated
          .query('SELECT message_text,status,batch_id,revision FROM scheduled_posts')
          .values(),
      ).toEqual([['Legacy', 'pending', null, 0]]);
      expect(
        migrated.query('SELECT file_name,hex(data) FROM scheduled_post_files').values(),
      ).toEqual([['old.pdf', '010203']]);
      expect(
        migrated.query('SELECT chat_ids_json,delivery_json,revision FROM score_schedules').values(),
      ).toEqual([['["-42"]', null, 0]]);
      expect(
        migrated
          .query(
            'SELECT count(*) FROM _prisma_migrations WHERE migration_name=? AND finished_at IS NOT NULL',
          )
          .values(release),
      ).toEqual([[1]]);
    } finally {
      migrated.close();
    }
    expect(readdirSync(join(dir, 'backup-staging'))).toEqual([]);
  });
}, 30000);

test('a failed rehearsal leaves the database and its migration history unchanged', async () => {
  await legacy(async (path, dir) => {
    const db = new Database(path);
    try {
      db.exec('CREATE TABLE stars_refunds (legacy TEXT)');
      await expect(migrateAtStartup()).rejects.toThrow('Migration rehearsal failed');
      expect(db.query('SELECT count(*) FROM bots').values()).toEqual([[1]]);
      expect(
        db.query('SELECT count(*) FROM _prisma_migrations WHERE migration_name=?').values(release),
      ).toEqual([[0]]);
      expect(
        db
          .query("SELECT count(*) FROM pragma_table_info('bots') WHERE name='knowledge_version'")
          .values(),
      ).toEqual([[0]]);
      expect(readdirSync(join(dir, 'backup-staging'))).toEqual([]);
      expect(
        readdirSync(join(dir, 'archives', 'upgrades')).filter((n) => n.endsWith('.db.enc')),
      ).toHaveLength(1);
    } finally {
      db.close();
    }
  });
}, 30000);

test('health probes check storage and hide internal database failure details', async () => {
  const state = await studioDb();
  try {
    expect((await new HealthController(state.db).check()).status).toBe('ok');
    const unhealthy = new HealthController({
      $queryRaw: async () => {
        throw new Error('private data path');
      },
    } as never);
    const error = await unhealthy.check().catch((e: Error & { getStatus: () => number }) => e);
    expect(error).toBeInstanceOf(Error);
    if (error instanceof Error) {
      expect(error.getStatus()).toBe(503);
      expect(error.message).toBe('Studio storage unavailable');
    }
  } finally {
    await state.close();
  }
});

test('v1.0.16 retains 398 existing support conversations and the read cursor without external backfill', async () => {
  await legacy(async (path) => {
    const db = new Database(path);
    try {
      db.exec(`WITH RECURSIVE n(x) AS (SELECT 1 UNION ALL SELECT x+1 FROM n WHERE x<398)
        INSERT INTO support_messages(id,bot_id,telegram_id,direction,created_at)
        SELECT 'm-'||x,'old',x,'in','2026-12-22' FROM n;
        INSERT INTO sessions(id,ip,browser,os,device_type) VALUES ('fixture','127.0.0.1','Test','Linux','Desktop');
        UPDATE sessions SET notification_cursor=300 WHERE id='fixture';`);
    } finally {
      db.close();
    }
    await migrateAtStartup();
    await migrateAtStartup();
    const current = new Database(path, { readonly: true });
    try {
      expect(
        current.query("SELECT count(*) FROM studio_notifications WHERE kind='support'").values(),
      ).toEqual([[398]]);
      expect(
        current.query("SELECT notification_cursor FROM sessions WHERE id='fixture'").values(),
      ).toEqual([[300]]);
      for (const table of [
        'notification_targets',
        'notification_outbox',
        'notification_deliveries',
      ])
        expect(current.query('SELECT count(*) FROM ' + table).values()).toEqual([[0]]);
    } finally {
      current.close();
    }
  }, release);
}, 30000);
