import { expect, test } from 'bun:test';
import { Readable } from 'node:stream';
import { studioDb } from './helpers/studio-db';
import { UploadsService } from '../uploads/uploads.service';
import { MediaAssetModel } from '../modules/media-library/media-asset.model';
import { MediaLibraryService } from '../modules/media-library/media-library.service';
import { freezeContent } from '../modules/broadcast/admission';

test('completed panel attachments are reusable, scoped to the bot and independent of drafts', async () => {
  const s = await studioDb();
  try {
    await s.bot();
    await s.bot('other');
    const uploads = new UploadsService(s.db);
    const library = new MediaLibraryService(
      new MediaAssetModel(s.db),
      { findById: async () => ({}) } as never,
      { emit: () => {} } as never,
    );
    const meta = { fileName: 'data.tar.gz', mime: 'application/gzip', size: 3 };
    const file = await uploads.create({ ...meta, botId: 'test' });
    const finish = (id: string) => uploads.acceptChunk(id, 0, Readable.from([Buffer.from('abc')]));
    expect(await library.list('test')).toHaveLength(0);
    await finish(file.id);
    await expect(finish(file.id)).rejects.toThrow();
    await uploads.cancel(file.id);
    const temp = await uploads.create({ ...meta, purpose: 'import' });
    await finish(temp.id);
    await expect(uploads.create({ ...meta, purpose: 'import', botId: 'test' })).rejects.toThrow();
    const rows = await library.list('test');
    expect(rows).toHaveLength(1);
    const [asset] = rows;
    expect(asset).toMatchObject({
      source: 'upload',
      value: 'upload:' + file.id,
      name: meta.fileName,
      kind: 'document',
      fileSize: 3,
    });
    expect(await library.list('other')).toHaveLength(0);
    await expect(uploads.claimAttachment(file.id, s.db, 'other')).rejects.toThrow();
    const freeze = (bot: string) =>
      s.db.$transaction((tx) =>
        freezeContent(
          tx,
          bot,
          JSON.stringify({ files: [{ kind: 'document', assetId: asset.id }] }),
          uploads,
        ),
      );
    await expect(freeze('other')).rejects.toThrow();
    expect(JSON.parse(await freeze('test')).files).toEqual([
      { kind: 'document', uploadId: file.id },
    ]);
    const second = await library.create('test', {
      name: 'Guide',
      source: 'url',
      value: 'https://example.org/guide',
      kind: 'document',
    });
    const foreign = await library.create('other', {
      name: 'Guide',
      source: 'file_id',
      value: 'other_file',
    });
    const ids = [asset.id, second.id];
    const patch = { folder: 'Guides', tags: 'important', favorite: true };
    await library.modify('test', { ids, patch });
    await expect(
      library.modify('test', { ids: [asset.id, foreign.id], patch: null }),
    ).rejects.toThrow();
    const saved = await library.list('test');
    expect(saved).toHaveLength(2);
    for (const row of saved) expect(row).toMatchObject(patch);
    await library.modify('test', { ids, patch: null });
    expect(await library.list('test')).toHaveLength(0);
    expect(await library.list('other')).toHaveLength(1);
    expect((await uploads.requireComplete(file.id)).retained).toBe(true);
  } finally {
    await s.close();
  }
});

test('migration indexes identifiable retained attachments once and tolerates malformed settings', async () => {
  const s = await studioDb((db) =>
    db.exec(`
INSERT INTO bots(id,name,token) VALUES ('legacy','Legacy','fake'),('broken','Broken','fake2');
INSERT INTO stored_uploads(id,file_name,mime,size,received,updated_at,complete,retained) VALUES ('old','photo.jpg','image/jpeg',3,3,CURRENT_TIMESTAMP,1,1);
INSERT INTO bot_modules(bot_id,module_key,config_json) VALUES ('legacy','welcome','{"mediaUrl":"upload:old","goodbyeMediaUrl":"upload:old"}'),('broken','welcome','{');
`),
  );
  try {
    const rows = await s.db.mediaAsset.findMany();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      botId: 'legacy',
      kind: 'photo',
      value: 'upload:old',
      favorite: false,
    });
  } finally {
    await s.close();
  }
});
