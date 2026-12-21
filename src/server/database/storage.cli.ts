import { Logger } from '@nestjs/common';
import { createReadStream, existsSync, mkdtempSync, rmSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { DataKeysService } from './data-keys.service';
import { BackupService } from './backup.service';
import { encryptSnapshot, restoreSnapshot } from './backup-archive';
import { PrismaService } from './prisma.service';
import { readConfigBundle } from '../bots/config-bundle-reader';
import {
  assertReviewed,
  inspectUploads,
  pruneAfterRestore,
  pinExport,
  exportReferences,
} from '../uploads/upload-inventory';
import { StudioKeys, privateDirectory } from './studio-keys';

export async function verifyArchive(source: string, keys: StudioKeys) {
  const base = privateDirectory(resolve(process.env.DATA_DIR || 'data', 'backup-staging'));
  const temp = mkdtempSync(join(base, 'verify-'));
  try {
    return await restoreSnapshot(source, join(temp, 'test.sqlite'), keys);
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
}

// Only pre-upgrade columns are queried. Never print URLs, raw settings, sessions or signing material.
export async function preflight(prisma: PrismaService) {
  const affected: Array<{ botId: string; kind: string; id: string; reason: string }> = [];
  const rows = await prisma.botSetting.findMany({
    where: { key: { in: ['webhook_endpoints', 'webhook_inbound'] } },
  });
  let checked = 0;
  for (const { botId, key, value } of rows) {
    try {
      const hooks = JSON.parse(value);
      if (!Array.isArray(hooks)) throw new Error();
      for (const hook of hooks) {
        checked++;
        const id = String(hook?.id ?? hook?.hookId ?? '');
        const secret = typeof hook?.secret === 'string' ? hook.secret.trim() : '';
        if (secret.length < 32)
          affected.push({
            botId,
            kind: key,
            id: /^[A-Za-z0-9_-]{1,90}$/.test(id) ? id : 'unlabeled',
            reason: secret ? 'rotate' : 'missing',
          });
      }
    } catch {
      affected.push({ botId, kind: key, id: 'unlabeled', reason: 'invalid configuration' });
    }
  }
  const legacySessions = await prisma.scanAccount.count({
    where: { sessionEnc: { startsWith: 'v1:' } },
  });
  const legacyForms = await prisma.botSetting.count({ where: { key: { startsWith: 'forms_' } } });
  return { checked, affected, legacySessions, legacyForms };
}

/** Offline operator commands. No secret is accepted in command-line arguments. */
export async function storageCommand([command, first, second]: string[]) {
  if (command === 'restore' && first && second)
    return restoreSnapshot(resolve(first), resolve(second), new StudioKeys());
  if (command === 'verify' && first) return verifyArchive(resolve(first), new StudioKeys());
  if (command === 'protect' && first && second) {
    const keys = new StudioKeys();
    await encryptSnapshot(resolve(first), resolve(second), keys);
    return verifyArchive(resolve(second), keys);
  }
  const dbPath = resolve(process.env.DB_PATH || 'data/studio.sqlite');
  if (!existsSync(dbPath)) throw new Error('Missing source database');
  if (
    ![
      'preflight',
      'backup',
      'rotate',
      'uploads',
      'uploads-mark',
      'uploads-prune',
      'pin-export',
      'release-export',
    ].includes(command)
  )
    throw new Error(
      'Expected preflight, backup, verify ARCHIVE, restore ARCHIVE NEW_DB, protect OLD_DB NEW_ARCHIVE, rotate, uploads, uploads-mark, pin-export FILE, release-export ID --confirm-retired or uploads-prune REVIEW_ID --confirm-reviewed-exports',
    );
  const prisma = new PrismaService();
  try {
    if (command === 'preflight') return await preflight(prisma);
    if (command === 'uploads' || command === 'uploads-mark')
      return await inspectUploads(prisma, command === 'uploads-mark');
    if (command === 'uploads-prune') {
      await assertReviewed(prisma, first, second);
      await prisma.$queryRawUnsafe('PRAGMA foreign_keys=ON');
    }
    if (command === 'pin-export') {
      if (!first) throw new Error('Choose a JSON configuration export');
      const ids = new Set<string>();
      for await (const entry of readConfigBundle(createReadStream(resolve(first))))
        exportReferences(entry.value, ids);
      return { exportId: await pinExport(prisma, ids), protected: ids.size };
    }
    if (command === 'release-export') {
      if (!first || second !== '--confirm-retired')
        throw new Error('Only release an export after retiring all its copies');
      return await prisma.uploadExport.deleteMany({ where: { exportId: first } });
    }
    const keys = new DataKeysService(prisma);
    const backups = new BackupService(prisma, keys);
    const info = await backups.createBackup();
    const archive = backups.getBackupPath(info.filename);
    if (command === 'uploads-prune') {
      const base = privateDirectory(resolve(process.env.DATA_DIR || 'data', 'backup-staging'));
      const temp = mkdtempSync(join(base, 'drill-'));
      const copy = join(temp, 'restored.sqlite');
      try {
        const verified = await restoreSnapshot(archive, copy, keys.store);
        return { info, verified, ...(await pruneAfterRestore(prisma, copy, first)) };
      } finally {
        rmSync(temp, { recursive: true, force: true });
      }
    }
    const verified = await verifyArchive(archive, keys.store);
    if (command === 'backup') return { info, verified };
    const before = await keys.migrateSessions();
    if (before.unavailable)
      throw new Error('Restore the previous keys or reconnect unreadable accounts before rotating');
    keys.store.rotate('session');
    keys.store.rotate('backup');
    const after = await keys.migrateSessions();
    if (after.verified !== before.total || after.migrated !== before.total)
      throw new Error('Key migration count mismatch. Keep all previous versions.');
    // Make sure an older backup is still readable before reporting success.
    await verifyArchive(archive, keys.store);
    return { info, verified, after };
  } finally {
    await prisma.$disconnect();
  }
}

if (import.meta.main) {
  // Keep stdout machine-readable for backup checks and operator automation.
  Logger.overrideLogger(false);
  storageCommand(process.argv.slice(2))
    .then((info) => console.log(JSON.stringify(info, null, 2)))
    .catch((error) => {
      console.error(
        'Storage operation failed.',
        error instanceof Error ? error.message : 'Check the database and keys.',
      );
      process.exitCode = 1;
    });
}
