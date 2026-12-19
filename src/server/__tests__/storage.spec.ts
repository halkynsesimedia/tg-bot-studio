import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { randomBytes } from 'node:crypto';
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  renameSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { Database } from 'bun:sqlite';
import { JwtService } from '@nestjs/jwt';
import { studioDb } from './helpers/studio-db';
import { sealSecret } from '../common/utils/secret-box.util';
import { DataKeysService } from '../database/data-keys.service';
import { BackupService } from '../database/backup.service';
import { StudioKeys } from '../database/studio-keys';
import { restoreSnapshot } from '../database/backup-archive';
import { storageCommand } from '../database/storage.cli';
import { MtprotoAuthService } from '../modules/scan-accounts/mtproto-auth.service';
import { ScanAccountsService } from '../modules/scan-accounts/scan-accounts.service';
import { ScanAccountModel } from '../modules/scan-accounts/scan-account.model';
import { SessionModel } from '../auth/session.model';
import { revokeSessionsOnKeyChange } from '../auth/auth.service';

describe('backup and key lifecycle', () => {
  let state: Awaited<ReturnType<typeof studioDb>>, keys: DataKeysService, backup: BackupService;
  const first = randomBytes(32).toString('hex');
  const second = randomBytes(32).toString('hex');
  const previous = new Map<string, string | undefined>();
  const sessionText = 'offline-scan-session';
  const overrides = [
    'DATA_DIR',
    'DB_PATH',
    'STUDIO_BACKUP_DIR',
    'STUDIO_KEYS_DIR',
    'JWT_SECRET',
    'STUDIO_LEGACY_JWT_FILE',
  ];
  beforeAll(async () => {
    state = await studioDb();
    for (const key of overrides) {
      previous.set(key, process.env[key]);
      delete process.env[key];
    }
    process.env.DATA_DIR = state.dir;
    process.env.DB_PATH = state.path;
    process.env.JWT_SECRET = first;
    await state.bot();
    await state.db.scanAccount.create({
      data: { botId: 'test', phone: '+00001', sessionEnc: sealSecret(sessionText, first) },
    });
    keys = new DataKeysService(state.db);
    backup = new BackupService(state.db, keys);
  });
  afterAll(async () => {
    for (const [key, value] of previous) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    await state?.close();
  });

  it('migrates legacy sessions once and invalidates dashboard sessions independently on JWT rotation', async () => {
    expect(await keys.migrateSessions()).toEqual({
      total: 1,
      verified: 1,
      migrated: 1,
      unavailable: 0,
    });
    const account = await state.db.scanAccount.findFirstOrThrow();
    expect(account.sessionEnc.startsWith('v2:')).toBe(true);
    await revokeSessionsOnKeyChange(state.db, first);
    await new SessionModel(state.db).createSession({
      id: 'one',
      ip: '127.0.0.1',
      browser: 'a',
      os: 'test',
      deviceType: 'test',
      userAgent: 'test',
    });
    const jwt = new JwtService({ secret: first }).sign({ sessionId: 'one' });
    process.env.JWT_SECRET = second;
    expect(await revokeSessionsOnKeyChange(state.db, second)).toBe(1);
    expect((await state.db.session.findFirstOrThrow()).isRevoked).toBe(1);
    expect(() => new JwtService({ secret: second }).verify(jwt)).toThrow();
    expect(new StudioKeys().openSession(account.sessionEnc)).toBe(sessionText);
    expect((await keys.migrateSessions()).migrated).toBe(0);
  });

  it('loads an authenticated snapshot in a clean directory and refuses overwrites and tampering', async () => {
    const [info, concurrent] = await Promise.all([backup.createBackup(), backup.createBackup()]);
    expect(concurrent.filename).toBe(info.filename);
    const archive = backup.getBackupPath(info.filename);
    const data = readFileSync(archive);
    expect(data.includes(Buffer.from('SQLite format 3'))).toBe(false);
    expect(data.includes(Buffer.from('fake-test'))).toBe(false);
    expect(statSync(archive).mode & 0o077).toBe(0);
    expect(backup.listBackups()).toHaveLength(1);
    expect(() => backup.getBackupPath('../legacy.db')).toThrow();
    const clean = join(state.dir, 'restored');
    const dir = join(clean, 'keys');
    mkdirSync(dir, { recursive: true, mode: 0o700 });
    const destination = join(clean, 'studio.sqlite');
    const restoredKeys = new StudioKeys(dir);
    await expect(restoreSnapshot(archive, destination, restoredKeys)).rejects.toThrow();
    expect(existsSync(destination)).toBe(false);
    for (const file of readdirSync(keys.store.dir))
      copyFileSync(join(keys.store.dir, file), join(dir, file));
    const result = await restoreSnapshot(archive, destination, restoredKeys);
    expect(result.counts).toMatchObject({ bots: 1, scan_accounts: 1 });
    expect(statSync(destination).mode & 0o077).toBe(0);
    const restored = new Database(destination, { readonly: true });
    try {
      const stored = restored.query('SELECT session_enc AS encrypted FROM scan_accounts').get() as {
        encrypted: string;
      };
      expect(restoredKeys.openSession(stored.encrypted)).toBe(sessionText);
    } finally {
      restored.close();
    }
    await expect(restoreSnapshot(archive, destination, restoredKeys)).rejects.toThrow();
    const broken = join(clean, 'broken.db.enc');
    data[data.length - 20] ^= 1;
    writeFileSync(broken, data);
    await expect(restoreSnapshot(broken, destination + '-bad', restoredKeys)).rejects.toThrow();
    expect(readdirSync(clean).some((f) => f.includes('partial') || f.includes('bad'))).toBe(false);
    const protectedLegacy = join(clean, 'old.db.enc');
    await storageCommand(['protect', destination, protectedLegacy]);
    expect(existsSync(destination)).toBe(true);
  });

  it('retains older versions for recovery and exposes a reconnect state when a key is missing', async () => {
    const original = await state.db.scanAccount.findFirstOrThrow();
    const oldArchive = backup.getBackupPath(backup.listBackups()[0].filename);
    const result = await storageCommand(['rotate']);
    expect(result).toMatchObject({ after: { verified: 1, migrated: 1 } });
    expect(keys.store.openSession(original.sessionEnc)).toBe(sessionText);
    expect(await storageCommand(['verify', oldArchive])).toMatchObject({
      counts: { scan_accounts: 1 },
    });
    const next = await state.db.scanAccount.findFirstOrThrow();
    expect(next.sessionEnc).not.toBe(original.sessionEnc);
    const file = join(keys.store.dir, 'session-' + keys.store.current('session').id + '.key');
    renameSync(file, file + '.offline');
    try {
      expect((await keys.migrateSessions()).unavailable).toBe(1);
      const model = new ScanAccountModel(state.db);
      const visible = await new ScanAccountsService(
        model,
        new MtprotoAuthService({} as never, model, keys),
      ).list('test');
      expect(visible[0].status).toBe('key_unavailable');
      expect(JSON.stringify(visible)).not.toContain('sessionEnc');
      expect((await state.db.scanAccount.findFirstOrThrow()).sessionEnc).toBe(next.sessionEnc);
    } finally {
      renameSync(file + '.offline', file);
    }
  });
});
