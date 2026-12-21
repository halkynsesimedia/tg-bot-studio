import { Database } from 'bun:sqlite';
import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { PrismaService } from '../../database/prisma.service';

/** Scratch database using the same ordered SQL migrations as a real installation. */
export async function studioDb(beforeUpgrade?: (db: Database) => void) {
  const dir = mkdtempSync(join(tmpdir(), 'studio-test-'));
  const path = join(dir, 'test.sqlite');
  const root = resolve(__dirname, '../../../../prisma/migrations');
  const sqlite = new Database(path);
  try {
    for (const name of readdirSync(root)
      .filter((n) => /^\d+_/.test(n))
      .sort()) {
      if (name === '20261219000100_reliable_delivery') beforeUpgrade?.(sqlite);
      sqlite.exec(readFileSync(join(root, name, 'migration.sql'), 'utf8'));
    }
  } catch (error) {
    rmSync(dir, { recursive: true, force: true });
    throw error;
  } finally {
    sqlite.close();
  }
  const previous = process.env.DB_PATH;
  const connect = () => {
    process.env.DB_PATH = path;
    try {
      return new PrismaService();
    } finally {
      if (previous === undefined) delete process.env.DB_PATH;
      else process.env.DB_PATH = previous;
    }
  };
  const db = connect();
  await db.$connect();
  await db.$queryRawUnsafe('PRAGMA journal_mode=WAL');
  await db.$queryRawUnsafe('PRAGMA foreign_keys=ON');
  const bot = async (id = 'test') =>
    db.bot.create({ data: { id, name: id, token: 'fake-' + id, isActive: 0 } });
  return {
    db,
    dir,
    path,
    bot,
    connect,
    async close() {
      await db.$disconnect();
      rmSync(dir, { recursive: true, force: true });
    },
  };
}
