import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { studioDb } from './helpers/studio-db';
import { AiModel } from '../modules/ai-assistant/ai.model';
import { AiAssistantService, type AiConfig } from '../modules/ai-assistant/ai-assistant.service';
import { VectorCache } from '../modules/ai-assistant/knowledge-index';
import { FileSearchService } from '../modules/file-search/file-search.service';
import { GroupFileIndexModel } from '../modules/file-search/group-file-index.model';
import { matchFiles, normalizeForSearch } from '../modules/file-search/search-logic';

const conf = { provider: 'custom', model: 'offline', knowledgeTags: ' İstanbul ' } as AiConfig;
class TestAssistant extends AiAssistantService {
  calls: string[][] = [];
  protected override async embedTexts(_config: AiConfig, input: string[]) {
    this.calls.push(input);
    return input.map(() => [1, 0]);
  }
}

describe('bounded retrieval', () => {
  let state: Awaited<ReturnType<typeof studioDb>>;
  let model: AiModel, assistant: TestAssistant;
  beforeAll(async () => {
    state = await studioDb();
    await state.bot();
    await state.bot('other');
    model = new AiModel(state.db);
    assistant = new TestAssistant(model, {} as never, {} as never);
  });
  afterAll(async () => {
    await state?.close();
  });
  it('matches Turkish text in both directions, hydrates one page and preserves tie order', async () => {
    const index = new GroupFileIndexModel(state.db);
    const files = new FileSearchService(index, {} as never, {} as never);
    const labels = ['İŞ BAŞVURUSU', 'Öğrenci stajı', 'Başvuru', 'Kitap', 'İş çizelgesi', 'Kitap 2'];
    await state.db.groupFileIndex.createMany({
      data: labels.map((text, id) => ({
        id: String(id),
        botId: 'test',
        chatId: '-123',
        messageId: id,
        kind: 'document',
        fileName: text,
        searchText: normalizeForSearch(text),
        sentAt: '2026-09-01',
      })),
    });
    const rows = await index.listForChat('test', '-123');
    expect(Object.keys(rows[0]).sort()).toEqual(['id', 'searchText']);
    for (const q of [['basvuru'], ['kitaplari'], ['ogrenci'], ['zzz'], ['staj', 'kitap']]) {
      for (const mode of ['all', 'any'] as const) {
        const expected = matchFiles(rows, q, mode);
        const result = await files.search('test', -123, q, mode, 1);
        expect(result.total).toBe(expected.length);
        expect(result.shown.map((r) => r.id)).toEqual(expected.slice(0, 1).map((r) => r.id));
      }
    }
    expect((await files.search('test', -123, ['kitaplari'], 'all', 1)).shown[0].fileName).toBe(
      'Kitap 2',
    );
    expect((await files.search('other', -123, ['basvuru'], 'all')).total).toBe(0);
  });
  it('keeps top four scores stable, filters tags before vector loading and scopes the cache per bot', async () => {
    const legacy = await state.db.aiKnowledgeDoc.create({
      data: {
        botId: 'test',
        title: 'Private',
        content: 'private',
        tags: 'group:-100',
        createdAt: '2026',
      },
    });
    await model.onModuleInit();
    const values = [
      [0.1, 1],
      [1, 0],
      [1, 0],
      [1, 0.3],
      [1, 0.2],
      [1, 0.1],
    ];
    const part = (v: number[], idx: number) => ({
      idx,
      content: 'row' + idx,
      vectorJson: JSON.stringify(v),
    });
    const doc = await model.addDoc(
      'test',
      'Tagged',
      'handbook',
      'İSTANBUL, Ankara,ankara',
      values.map(part),
    );
    await model.addDoc('other', 'Another bot', 'handbook', 'İSTANBUL', [part([1, 0], 0)]);
    const report = await assistant.retrieveKnowledgeDocs('test', conf, 'handbook');
    expect(report.sources.map((s) => s.content)).toEqual(['row1', 'row2', 'row5', 'row4']);
    expect(report.sources.every((s) => s.docId === doc.id)).toBe(true);
    expect(assistant.vectorCacheBytes).toBeGreaterThan(0);
    expect(
      (await assistant.retrieveKnowledgeDocs('other', conf, 'handbook')).sources[0].docTitle,
    ).toBe('Another bot');
    expect(
      (await assistant.retrieveKnowledgeDocs('test', { ...conf, knowledgeTags: 'an' }, 'handbook'))
        .sources,
    ).toHaveLength(0);
    expect(
      (
        await assistant.retrieveKnowledgeDocs(
          'test',
          { ...conf, knowledgeTags: 'group:-100' },
          'private',
        )
      ).sources[0].docId,
    ).toBe(legacy.id);
    expect(
      (await assistant.retrieveKnowledgeDocs('test', { ...conf, knowledgeTags: '' }, 'handbook'))
        .context,
    ).not.toContain('private');
    await model.removeDoc('test', doc.id);
    expect((await assistant.retrieveKnowledgeDocs('test', conf, 'handbook')).sources).toHaveLength(
      0,
    );
  });
  it('indexes just the edited document and prevents an older rebuild from restoring stale content', async () => {
    assistant.calls = [];
    const { id } = await assistant.addDoc('test', 'New', 'First question', 'İstanbul', conf);
    const before = await state.db.aiKnowledgeDoc.findUniqueOrThrow({ where: { id } });
    await assistant.updateDoc('test', id, 'New', 'Edited content', 'İstanbul', conf);
    expect(assistant.calls).toEqual([['First question'], ['Edited content']]);
    expect(await model.replaceChunks('test', id, [], before.revision)).toBe(false);
    expect((await assistant.retrieveKnowledgeDocs('test', conf, 'question')).context).toContain(
      'Edited content',
    );
    await assistant.removeDoc('test', id);
    expect((await assistant.retrieveKnowledgeDocs('test', conf, 'question')).sources).toHaveLength(
      0,
    );
  });
  it('limits retained bytes, skips corrupt rows and avoids duplicate loads for warm reads', async () => {
    let queries = 0;
    async function* load() {
      queries++;
      yield [
        { id: 'a', vectorJson: '[1,0]' },
        { id: 'b', vectorJson: 'invalid' },
      ];
    }
    for (const budget of [32, 1024]) {
      const cache = new VectorCache(budget);
      queries = 0;
      for (let i = 0; i < 2; i++) {
        for await (const rows of cache.read('test', 'v1', [], load)) expect(rows).toHaveLength(1);
      }
      expect(cache.bytes).toBeLessThanOrEqual(budget);
      expect(queries).toBe(budget === 32 ? 2 : 1);
    }
  });
});
