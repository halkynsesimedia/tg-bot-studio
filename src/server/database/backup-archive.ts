import { Database } from 'bun:sqlite';
import { createCipheriv, createDecipheriv, randomBytes, randomUUID } from 'node:crypto';
import {
  appendFileSync,
  closeSync,
  createReadStream,
  createWriteStream,
  existsSync,
  fstatSync,
  fsyncSync,
  linkSync,
  lstatSync,
  openSync,
  readSync,
  rmSync,
} from 'node:fs';
import { pipeline } from 'node:stream/promises';
import type { StudioKeys } from './studio-keys';

const FORMAT = 'studio-backup-1';
const TAG_BYTES = 16;
const HEADER_MAX = 4096;

export function snapshotMetadata(file: string, verify = false) {
  const db = new Database(file, { readonly: true });
  try {
    if (verify) {
      const checks = db.query('PRAGMA integrity_check').values();
      if (
        checks.length !== 1 ||
        checks[0][0] !== 'ok' ||
        db.query('PRAGMA foreign_key_check').get()
      )
        throw new Error('Database integrity verification failed');
    }
    const tables = new Set(
      db
        .query("SELECT name FROM sqlite_schema WHERE type='table'")
        .values()
        .map((r) => r[0]),
    );
    if (!tables.has('bots')) throw new Error('Not a Studio database');
    const counts: Record<string, number> = {};
    for (const table of [
      'bots',
      'bot_users',
      'broadcasts',
      'scheduled_posts',
      'scheduled_post_files',
      'score_schedules',
      'scan_accounts',
      'support_messages',
      'support_topics',
      'stored_uploads',
      'stored_upload_chunks',
      'upload_exports',
      'mini_app_orders',
      'stars_payments',
      'stars_refunds',
      'form_submissions',
      'webhook_deliveries',
    ]) {
      if (tables.has(table))
        counts[table] = Number(db.query(`SELECT count(*) FROM "${table}"`).values()[0][0]);
    }
    const schema = tables.has('_prisma_migrations')
      ? db
          .query(
            'SELECT migration_name FROM _prisma_migrations WHERE finished_at IS NOT NULL ORDER BY finished_at DESC LIMIT 1',
          )
          .values()[0]?.[0]
      : null;
    return { schema: String(schema ?? 'unknown'), counts };
  } finally {
    db.close();
  }
}

type Header = ReturnType<typeof snapshotMetadata> & {
  format: string;
  createdAt: string;
  keyId: string;
  iv: string;
};

function readHeader(file: string) {
  const fileStat = lstatSync(file);
  if (!fileStat.isFile()) throw new Error('Invalid archive');
  const fd = openSync(file, 'r');
  try {
    const size = fstatSync(fd).size;
    const prefix = Buffer.alloc(HEADER_MAX);
    const length = readSync(fd, prefix, 0, HEADER_MAX, 0);
    const end = prefix.subarray(0, length).indexOf(10);
    if (end < 1 || size <= end + 1 + TAG_BYTES) throw new Error('Incomplete Studio archive');
    const bytes = prefix.subarray(0, end + 1);
    const header = JSON.parse(bytes.toString('utf8')) as Header;
    if (
      header.format !== FORMAT ||
      !/^[0-9a-f]{32}$/.test(header.keyId) ||
      !/^[0-9a-f]{24}$/.test(header.iv)
    )
      throw new Error('Unsupported archive header');
    const tag = Buffer.alloc(TAG_BYTES);
    if (readSync(fd, tag, 0, TAG_BYTES, size - TAG_BYTES) !== TAG_BYTES)
      throw new Error('Missing authentication tag');
    return { header, bytes, tag, size };
  } finally {
    closeSync(fd);
  }
}

/** Publish only a finished, synced file. Linking is atomic and refuses an existing destination. */
function publish(staged: string, target: string) {
  const fd = openSync(staged, 'r');
  try {
    fsyncSync(fd);
  } finally {
    closeSync(fd);
  }
  linkSync(staged, target);
}

function clean(file: string) {
  for (const suffix of ['', '-wal', '-shm', '-journal']) rmSync(file + suffix, { force: true });
}

/** Encrypt a closed SQLite snapshot. The bounded metadata header is authenticated with the file. */
export async function encryptSnapshot(source: string, target: string, keys: StudioKeys) {
  if (!lstatSync(source).isFile() || existsSync(source + '-wal') || existsSync(source + '-journal'))
    throw new Error('Use a closed, standalone database snapshot');
  if (!target.endsWith('.db.enc') || existsSync(target))
    throw new Error('Choose a new .db.enc destination');
  const { key, id } = keys.current('backup');
  const iv = randomBytes(12);
  const header: Header = {
    format: FORMAT,
    createdAt: new Date().toISOString(),
    keyId: id,
    iv: iv.toString('hex'),
    ...snapshotMetadata(source),
  };
  const bytes = Buffer.from(JSON.stringify(header) + '\n');
  if (bytes.length > HEADER_MAX) throw new Error('Backup header is too large');
  const cipher = createCipheriv('aes-256-gcm', key, iv, { authTagLength: TAG_BYTES });
  cipher.setAAD(bytes);
  const stage = target + '.' + randomUUID() + '.partial';
  try {
    appendFileSync(stage, bytes, { flag: 'wx', mode: 0o600 });
    await pipeline(createReadStream(source), cipher, createWriteStream(stage, { flags: 'a' }));
    appendFileSync(stage, cipher.getAuthTag());
    publish(stage, target);
    return header;
  } finally {
    clean(stage);
  }
}

/** Restore never replaces a database. Plaintext is kept private until GCM, integrity and counts pass. */
export async function restoreSnapshot(source: string, target: string, keys: StudioKeys) {
  if (['', '-shm', '-wal', '-journal'].some((s) => existsSync(target + s)))
    throw new Error('Restore into a clean, unused path');
  const { header, bytes, tag, size } = readHeader(source);
  const key = keys.get('backup', header.keyId);
  const decipher = createDecipheriv('aes-256-gcm', key, Buffer.from(header.iv, 'hex'), {
    authTagLength: TAG_BYTES,
  });
  decipher.setAAD(bytes);
  decipher.setAuthTag(tag);
  const stage = target + '.' + randomUUID() + '.partial';
  try {
    await pipeline(
      createReadStream(source, { start: bytes.length, end: size - TAG_BYTES - 1 }),
      decipher,
      createWriteStream(stage, { flags: 'wx', mode: 0o600 }),
    );
    const checked = snapshotMetadata(stage, true);
    if (
      checked.schema !== header.schema ||
      JSON.stringify(checked.counts) !== JSON.stringify(header.counts)
    )
      throw new Error('Restored schema or row counts differ from the manifest');
    publish(stage, target);
    return checked;
  } finally {
    clean(stage);
  }
}
