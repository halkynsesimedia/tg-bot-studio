import { Prisma } from '@prisma/client';
import { Database } from 'bun:sqlite';
import { createHash, randomUUID } from 'node:crypto';
import { statfsSync } from 'node:fs';
import { resolve } from 'node:path';
import type { PrismaService } from '../database/prisma.service';

const graceMs = 30 * 24 * 60 * 60_000;
const uuid = /[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}/gi;

// Walk the exported representation, including nested configJson. Never copy attachment bytes.
export function exportReferences(value: unknown, ids = new Set<string>(), key = '') {
  if (typeof value === 'string') {
    if (/upload:|\/uploads\/|uploadId/i.test(value) || /uploadIds?$/i.test(key)) {
      for (const match of value.matchAll(uuid)) {
        const before = value.slice(Math.max(0, match.index - 50), match.index);
        if (/uploadIds?$/i.test(key) || /(?:upload:|\/uploads\/|uploadId["'\\\s:]+)$/i.test(before))
          ids.add(match[0].toLowerCase());
      }
    }
  } else if (Array.isArray(value)) {
    for (const item of value) exportReferences(item, ids, key);
  } else if (value && typeof value === 'object') {
    for (const [field, item] of Object.entries(value)) exportReferences(item, ids, field);
  }
  return ids;
}

export async function pinExport(prisma: PrismaService, bundle: unknown) {
  const ids =
    bundle instanceof Set
      ? Array.from(bundle as Set<string>)
      : Array.from(exportReferences(bundle));
  if (!ids.length) return null;
  const exportId = randomUUID();
  const createdAt = new Date().toISOString();
  await prisma.$transaction(async (tx) => {
    for (let at = 0; at < ids.length; at += 200) {
      const page = ids.slice(at, at + 200);
      const rows = await tx.storedUpload.updateMany({
        where: { id: { in: page }, purpose: 'attachment', complete: true },
        data: { retained: true, orphanedAt: null },
      });
      if (rows.count !== page.length)
        throw new Error('An exported attachment is missing or incomplete');
      await tx.uploadExport.createMany({
        data: page.map((uploadId) => ({ uploadId, exportId, createdAt })),
      });
    }
  });
  return exportId;
}

// All identifiers are constants. Select only narrow columns, never file BLOBs. In opaque JSON,
// count every matching UUID conservatively, even in disabled modules and archived campaigns.
const sources = [
  ['scheduled_post_files', 'upload_id'],
  ['scheduled_posts', 'media_url'],
  ['scheduled_posts', 'telegram_json'],
  ['autoresponder_album_files', 'upload_id'],
  ['autoresponders', 'media_url'],
  ['bot_modules', 'config_json'],
  ['chat_module_settings', 'config_json'],
  ['bot_templates', 'bundle_json'],
  ['bot_settings', 'value'],
  ['system_settings', 'value'],
  ['media_assets', 'value'],
  ['mini_apps', 'config_json'],
  ['mini_apps', 'icon_url'],
  ['drip_campaigns', 'steps_json'],
  ['flows', 'graph_json'],
  ['flow_states', 'vars_json'],
  ['broadcasts', 'media_url'],
  ['broadcasts', 'content_json'],
  ['broadcast_reviews', 'request_json'],
  ['upload_exports', 'upload_id'],
] as const;

async function inventory(db: Prisma.TransactionClient, now: number) {
  const stored = await db.storedUpload.findMany({
    where: { retained: true, complete: true },
    orderBy: { id: 'asc' },
    select: { id: true, size: true, orphanedAt: true },
  });
  const files = new Map(
    stored.map((row) => [row.id, { ...row, references: 0, sources: {} as Record<string, number> }]),
  );
  let references = 0;
  const bySource: Record<string, number> = {};
  for (const [table, col] of sources) {
    let cursor: bigint | undefined;
    while (true) {
      const rows: Array<{ rowId: bigint; value: string }> = await db.$queryRaw`
        SELECT rowid AS rowId, ${Prisma.raw(col)} AS value FROM ${Prisma.raw(table)}
        WHERE ${Prisma.raw(col)} IS NOT NULL ${cursor === undefined ? Prisma.empty : Prisma.sql`AND rowid>${cursor}`}
        ORDER BY rowid LIMIT 50`;
      for (const { value } of rows) {
        for (const match of value.matchAll(uuid)) {
          const file = files.get(match[0].toLowerCase());
          if (!file) continue;
          file.references++;
          file.sources[table] = (file.sources[table] ?? 0) + 1;
          references++;
          bySource[table] = (bySource[table] ?? 0) + 1;
        }
      }
      if (rows.length < 50) break;
      cursor = rows[rows.length - 1].rowId;
    }
  }
  const rows = [...files.values()];
  const unused = rows.filter((r) => r.references === 0);
  const eligible = unused.filter(
    (row) => row.orphanedAt && row.orphanedAt.getTime() <= now - graceMs,
  );
  const reviewId = eligible.length
    ? createHash('sha256')
        .update(JSON.stringify(eligible.map((r) => [r.id, r.size, r.orphanedAt])))
        .digest('hex')
    : null;
  const last = (await db.systemSetting.findUnique({ where: { key: 'backup_last_duration_ms' } }))
    ?.value;
  return {
    retained: files.size,
    references,
    bySource,
    orphans: unused.length,
    orphanBytes: unused.reduce((sum, row) => sum + row.size, 0),
    lastBackupDurationMs: last === undefined ? null : Number(last),
    graceDays: 30,
    eligible: eligible.map((row) => row.id),
    reviewId,
    rows,
  };
}

// Use the application's libSQL connection for all live access. A second SQLite
// implementation in the same process must never open the live WAL.
export async function inspectUploads(prisma: PrismaService, mark = false) {
  return prisma.$transaction(
    async (db) => {
      const now = Date.now();
      const report = await inventory(db, now);
      if (mark) {
        for (const row of report.rows) {
          const next = row.references ? null : (row.orphanedAt ?? new Date(now));
          if (next !== row.orphanedAt)
            await db.storedUpload.update({ where: { id: row.id }, data: { orphanedAt: next } });
          row.orphanedAt = next;
        }
      }
      const disk = statfsSync(resolve(process.env.DB_PATH || 'data/studio.sqlite'));
      return { ...report, availableBytes: disk.bavail * disk.bsize };
    },
    { timeout: 120000 },
  );
}

export async function assertReviewed(
  prisma: PrismaService,
  reviewId: string | undefined,
  confirmation: string | undefined,
) {
  if (
    !reviewId ||
    confirmation !== '--confirm-reviewed-exports' ||
    (await inspectUploads(prisma)).reviewId !== reviewId
  )
    throw new Error(
      'Review eligible uploads and pin historical exports before confirming the current review ID',
    );
}

/** The caller first restores a fresh encrypted archive into a private directory. Recheck the
 * live inventory under the writer lock and verify the restored bytes before deleting anything. */
export async function pruneAfterRestore(prisma: PrismaService, restored: string, reviewId: string) {
  if (resolve(process.env.DB_PATH || 'data/studio.sqlite') === resolve(restored) || !reviewId)
    throw new Error('A separate restored database and review ID are required');
  const copy = new Database(restored, { readonly: true });
  try {
    return await prisma.$transaction(
      async (db) => {
        const report = await inventory(db, Date.now());
        if (!report.reviewId || report.reviewId !== reviewId)
          throw new Error('Upload references changed. Review a new inventory.');
        const chunks = copy.query(
          'SELECT offset,length(data) FROM stored_upload_chunks WHERE upload_id=? ORDER BY offset',
        );
        let deleted = 0;
        const ids = new Set(report.eligible);
        for (const row of report.rows) {
          if (!ids.has(row.id)) continue;
          let size = 0;
          for (const [offset, bytes] of chunks.values(row.id)) {
            if (Number(offset) !== size) throw new Error('Restored upload has a gap');
            size += Number(bytes);
          }
          if (size !== row.size) throw new Error('Restored upload is incomplete');
          const result = await db.storedUpload.deleteMany({
            where: { id: row.id, retained: true, orphanedAt: row.orphanedAt },
          });
          deleted += result.count;
        }
        if (deleted !== ids.size) throw new Error('Upload deletion count mismatch');
        return { deleted };
      },
      { timeout: 120000 },
    );
  } finally {
    copy.close();
  }
}
