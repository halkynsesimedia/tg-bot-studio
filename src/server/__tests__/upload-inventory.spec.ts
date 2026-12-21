import { NightModeService } from '../modules/night-mode/night-mode.service';
import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { Readable } from 'node:stream';
import { join } from 'node:path';
import { writeFileSync } from 'node:fs';
import { studioDb } from './helpers/studio-db';
import { storageCommand } from '../database/storage.cli';
import { inspectUploads } from '../uploads/upload-inventory';
import { UploadsService } from '../uploads/uploads.service';
import { BotModel } from '../bots/bot.model';
import { BotsService } from '../bots/bots.service';

describe('retained upload lifecycle', () => {
  let s: Awaited<ReturnType<typeof studioDb>>;
  let uploads: UploadsService;
  const old = new Map<string, string | undefined>();
  const expired = new Date(Date.now() - 31 * 86400_000);
  beforeAll(async () => {
    s = await studioDb();
    for (const key of ['DB_PATH', 'DATA_DIR', 'STUDIO_BACKUP_DIR', 'STUDIO_KEYS_DIR']) {
      old.set(key, process.env[key]);
      delete process.env[key];
    }
    process.env.DB_PATH = s.path;
    process.env.DATA_DIR = s.dir;
    await s.bot();
    uploads = new UploadsService(s.db);
  });
  afterAll(async () => {
    for (const [key, value] of old) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    await s?.close();
  });
  async function upload() {
    const f = await uploads.create({ fileName: 'doc.pdf', size: 4 });
    await uploads.acceptChunk(f.id, 0, Readable.from([Buffer.from('data')]));
    return uploads.claimAttachment(f.id);
  }
  it('protects shared album files, pending posts, templates, overrides and downloaded configurations', async () => {
    const file = await upload();
    const record = { position: 0, fileName: 'doc.pdf', data: Buffer.alloc(0), uploadId: file.id };
    const rule = await s.db.autoresponder.create({
      data: {
        botId: 'test',
        command: 'docs',
        responseText: 'doc',
        albumFiles: { create: [record] },
      },
    });
    const post = await s.db.scheduledPost.create({
      data: {
        botId: 'test',
        status: 'pending',
        targetChatId: '-1',
        messageText: 'doc',
        scheduledAt: new Date().toISOString(),
        files: { create: [record] },
      },
    });
    const inventory = () => inspectUploads(s.db);
    expect((await inventory()).references).toBe(2);
    await s.db.scheduledPost.delete({ where: { id: post.id } });
    expect((await inventory()).references).toBe(1);
    expect((await inventory()).orphans).toBe(0);
    const chunks = [];
    for await (const chunk of uploads.read(file)) chunks.push(chunk);
    expect(Buffer.concat(chunks).toString()).toBe('data');
    const bots = new BotsService(
      new BotModel(s.db),
      s.db,
      uploads,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      new NightModeService(s.db, {} as never),
    );
    const bundle = await bots.exportConfig('test');
    expect(bundle.exportId).toBeString();
    await s.db.autoresponder.delete({ where: { id: rule.id } });
    expect((await inventory()).bySource).toEqual({ upload_exports: 1 });
    await s.db.botTemplate.create({ data: { name: 'shared', bundleJson: JSON.stringify(bundle) } });
    await s.db.chatModuleSetting.create({
      data: {
        chatId: '-2',
        botId: 'test',
        moduleKey: 'welcome',
        configJson: JSON.stringify({ goodbyeMediaUrl: 'upload:' + file.id }),
      },
    });
    expect((await inventory()).references).toBe(3);
    await expect(storageCommand(['release-export', String(bundle.exportId)])).rejects.toThrow(
      'retiring',
    );
    await storageCommand(['release-export', String(bundle.exportId), '--confirm-retired']);
    expect((await inventory()).bySource).toEqual({ bot_templates: 1, chat_module_settings: 1 });
    const oldFile = join(s.dir, 'retired.json');
    writeFileSync(oldFile, JSON.stringify(bundle));
    expect(await storageCommand(['pin-export', oldFile])).toMatchObject({ protected: 1 });
    expect((await inventory()).references).toBe(3);
  });
  it('marks only after review, enforces grace and rejects stale reviews and missing consent', async () => {
    const file = await upload();
    expect(await storageCommand(['uploads'])).toMatchObject({
      orphanBytes: 4,
      orphans: 1,
      eligible: [],
    });
    expect((await uploads.get(file.id)).orphanedAt).toBeNull();
    await storageCommand(['uploads-mark']);
    expect((await uploads.get(file.id)).orphanedAt).toBeInstanceOf(Date);
    expect((await inspectUploads(s.db)).reviewId).toBeNull();
    await s.db.storedUpload.update({ where: { id: file.id }, data: { orphanedAt: expired } });
    const first = await inspectUploads(s.db);
    expect(first.eligible).toEqual([file.id]);
    const command = ['uploads-prune', first.reviewId!];
    await expect(storageCommand(command)).rejects.toThrow('Review');
    await uploads.claimAttachment(file.id);
    expect((await uploads.get(file.id)).orphanedAt).toBeNull();
    await expect(storageCommand([...command, '--confirm-reviewed-exports'])).rejects.toThrow(
      'Review',
    );
    await s.db.storedUpload.update({ where: { id: file.id }, data: { orphanedAt: expired } });
    const result = await storageCommand([...command, '--confirm-reviewed-exports']);
    expect(result).toMatchObject({
      deleted: 1,
      verified: { counts: { stored_uploads: 2, stored_upload_chunks: 2 } },
    });
    expect(await s.db.storedUploadChunk.count()).toBe(1);
    const report = await inspectUploads(s.db);
    expect(report.orphans).toBe(0);
    expect(report.availableBytes).toBeGreaterThan(0);
    expect(report.lastBackupDurationMs).toBeGreaterThanOrEqual(0);
    expect(report.references).toBe(3);
  });
  it('rolls back deletion when a restored attachment is incomplete', async () => {
    const file = await upload();
    await s.db.storedUpload.update({ where: { id: file.id }, data: { orphanedAt: expired } });
    await s.db.storedUploadChunk.deleteMany({ where: { uploadId: file.id } });
    const report = await inspectUploads(s.db);
    await expect(
      storageCommand(['uploads-prune', report.reviewId!, '--confirm-reviewed-exports']),
    ).rejects.toThrow('incomplete');
    expect(await uploads.get(file.id)).toBeDefined();
  });
});
