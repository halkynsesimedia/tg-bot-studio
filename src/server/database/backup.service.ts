import { Injectable, Logger, NotFoundException, type OnApplicationShutdown } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { Database } from 'bun:sqlite';
import * as fs from 'node:fs';
import { join, resolve, extname } from 'node:path';
import { iconFile } from '../modules/achievements/achievement-icons';
import { PrismaService } from './prisma.service';
import { DataKeysService } from './data-keys.service';
import { privateDirectory } from './studio-keys';
import { encryptSnapshot } from './backup-archive';

export interface BackupInfo {
  filename: string;
  sizeBytes: number;
  createdAt: string;
  encrypted: true;
  durationMs?: number;
}
const allowed = /^studio_backup_[0-9T\-Z]+_[a-f0-9-]{36}\.db\.enc$/;

/** Atomic, streamed, authenticated backups. The HTTP API never serves keys or raw snapshots. */
@Injectable()
export class BackupService implements OnApplicationShutdown {
  private readonly logger = new Logger(BackupService.name);
  private readonly data = resolve(process.env.DATA_DIR || 'data');
  readonly backupDir = privateDirectory(
    resolve(process.env.STUDIO_BACKUP_DIR || join(this.data, 'backups', 'encrypted')),
  );
  private readonly staging = privateDirectory(join(this.data, 'backup-staging'));
  private active?: Promise<BackupInfo>;
  constructor(
    private readonly prisma: PrismaService,
    private readonly keys: DataKeysService,
  ) {
    if (this.backupDir === keys.store.dir || this.backupDir === this.staging)
      throw new Error('Configure separate key, backup and staging directories');
  }

  async onApplicationShutdown() {
    await this.active?.catch(() => undefined);
  }

  createBackup() {
    this.active ??= this.snapshot().finally(() => {
      this.active = undefined;
    });
    return this.active;
  }

  private async snapshot(): Promise<BackupInfo> {
    const start = Date.now();
    const filename = `studio_backup_${new Date(start).toISOString().replace(/[:.]/g, '-')}_${randomUUID()}.db.enc`;
    const target = join(this.backupDir, filename);
    const dir = fs.mkdtempSync(join(this.staging, 'snapshot-'));
    const source = join(dir, 'studio.db');
    try {
      this.keys.store.current('backup');
      await this.prisma.$executeRaw`VACUUM INTO ${source.replace(/\\/g, '/')}`;
      fs.chmodSync(source, 0o600);
      this.embedIcons(source);
      const manifest = await encryptSnapshot(source, target, this.keys.store);
      const durationMs = Date.now() - start;
      const sizeBytes = fs.statSync(target).size;
      await this.prisma.systemSetting
        .upsert({
          where: { key: 'backup_last_duration_ms' },
          create: { key: 'backup_last_duration_ms', value: String(durationMs) },
          update: { value: String(durationMs) },
        })
        .catch(() => this.logger.warn('Could not record backup duration'));
      this.logger.log(
        `Encrypted backup ${filename} completed in ${durationMs} ms (${sizeBytes} bytes)`,
      );
      for (const old of this.listBackups().slice(10)) {
        try {
          this.deleteBackup(old.filename);
        } catch {
          this.logger.warn('Could not prune an old encrypted backup');
        }
      }
      return { filename, sizeBytes, createdAt: manifest.createdAt, encrypted: true, durationMs };
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }

  private embedIcons(path: string) {
    const db = new Database(path);
    try {
      db.exec('PRAGMA journal_mode=DELETE');
      const icons = db
        .query("SELECT DISTINCT icon FROM achievements WHERE icon<>'' AND icon NOT LIKE 'data:%'")
        .all() as { icon: string }[];
      db.transaction(() => {
        for (const { icon } of icons) {
          const data = fs.readFileSync(iconFile(icon));
          db.query('UPDATE achievements SET icon=? WHERE icon=?').run(
            'data:image/' + extname(icon).slice(1) + ';base64,' + data.toString('base64'),
            icon,
          );
        }
      })();
    } finally {
      db.close();
    }
  }

  listBackups() {
    const files: BackupInfo[] = [];
    for (const filename of fs.readdirSync(this.backupDir)) {
      if (!allowed.test(filename)) continue;
      try {
        const stat = fs.lstatSync(join(this.backupDir, filename));
        if (stat.isFile())
          files.push({
            filename,
            sizeBytes: stat.size,
            createdAt: stat.mtime.toISOString(),
            encrypted: true,
          });
      } catch {
        /* A concurrent delete already removed it. */
      }
    }
    return files.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  getBackupPath(filename: string) {
    const file = join(this.backupDir, filename);
    if (!allowed.test(filename) || !fs.lstatSync(file, { throwIfNoEntry: false })?.isFile())
      throw new NotFoundException('Unknown encrypted backup');
    return file;
  }

  deleteBackup(filename: string): { deleted: true } {
    fs.unlinkSync(this.getBackupPath(filename));
    return { deleted: true };
  }
}
