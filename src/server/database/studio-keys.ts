import { randomBytes, randomUUID } from 'node:crypto';
import {
  closeSync,
  existsSync,
  fsyncSync,
  lstatSync,
  mkdirSync,
  openSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { join, resolve } from 'node:path';
import { resolveJwtSecret } from '../auth/auth-defaults';
import { openSecret, sealSecret } from '../common/utils/secret-box.util';
import { StudioException } from '../common/errors/studio-error';

export type KeyPurpose = 'session' | 'backup' | 'push';
const validId = /^[a-f0-9]{32}$/;

export function privateDirectory(path: string) {
  mkdirSync(path, { recursive: true, mode: 0o700 });
  const stats = lstatSync(path);
  if (!stats.isDirectory())
    throw new Error('Expected a private directory, not a symlink or regular file');
  if (process.platform !== 'win32' && stats.mode & 0o077)
    throw new Error('Restrict the Studio storage directory to its owner (0700)');
  return path;
}

function privateFile(file: string) {
  const stats = lstatSync(file);
  if (!stats.isFile() || stats.size > 65536 || (process.platform !== 'win32' && stats.mode & 0o077))
    throw new Error('Expected a private Studio key file (0600)');
  return readFileSync(file);
}

function writePrivate(file: string, value: Buffer | string) {
  const fd = openSync(file, 'wx', 0o600);
  try {
    writeFileSync(fd, value);
    fsyncSync(fd);
  } finally {
    closeSync(fd);
  }
}

/**
 * Separate key families. Each version is immutable. Updating a pointer never
 * destroys older keys, which are needed by retained backups and previous exports.
 */
export class StudioKeys {
  readonly dir: string;
  constructor(
    dir = process.env.STUDIO_KEYS_DIR || resolve(process.env.DATA_DIR || 'data', 'keys'),
  ) {
    this.dir = privateDirectory(resolve(dir));
  }

  get(purpose: KeyPurpose, id: string) {
    if (!validId.test(id)) throw new Error('Invalid Studio key version');
    const bytes = privateFile(join(this.dir, `${purpose}-${id}.key`));
    if (bytes.length !== 32) throw new Error('Invalid Studio key size');
    return bytes;
  }

  current(purpose: KeyPurpose) {
    const pointer = join(this.dir, purpose + '.current');
    if (!existsSync(pointer)) return this.rotate(purpose);
    const id = privateFile(pointer).toString('ascii').trim();
    return { id, key: this.get(purpose, id) };
  }

  rotate(purpose: KeyPurpose) {
    const id = randomBytes(16).toString('hex');
    const key = randomBytes(32);
    writePrivate(join(this.dir, `${purpose}-${id}.key`), key);
    const pointer = join(this.dir, purpose + '.current');
    const staged = pointer + '.' + randomUUID();
    try {
      writePrivate(staged, id);
      renameSync(staged, pointer);
    } finally {
      rmSync(staged, { force: true });
    }
    return { id, key };
  }

  sealSession(text: string) {
    const { id, key } = this.current('session');
    return `v2:${id}:${sealSecret(text, key.toString('base64'))}`;
  }
  openSession(envelope: string) {
    try {
      if (envelope.startsWith('v1:')) {
        const file = process.env.STUDIO_LEGACY_JWT_FILE;
        const legacy = file ? privateFile(file).toString('utf8').trimEnd() : resolveJwtSecret();
        return openSecret(envelope, legacy);
      }
      const [, id, payload] = /^v2:([a-f0-9]{32}):(v1:.+)$/.exec(envelope) ?? [];
      if (!id) throw new Error('Invalid session version');
      return openSecret(payload, this.get('session', id).toString('base64'));
    } catch {
      throw new StudioException(
        'SESSION_KEY_UNAVAILABLE',
        'Restore the session key or reconnect this scan account.',
      );
    }
  }
}
