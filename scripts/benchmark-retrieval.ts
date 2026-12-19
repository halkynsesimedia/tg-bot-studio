/**
 * Offline, sequential microbenchmarks. Always uses a disposable database.
 * The only embedding provider is the fixed vector below.
 */
import { studioDb } from '../src/server/__tests__/helpers/studio-db';
import {
  AiAssistantService,
  type AiConfig,
} from '../src/server/modules/ai-assistant/ai-assistant.service';
import { AiModel } from '../src/server/modules/ai-assistant/ai.model';
import { FileSearchService } from '../src/server/modules/file-search/file-search.service';
import { GroupFileIndexModel } from '../src/server/modules/file-search/group-file-index.model';
import { matchFiles } from '../src/server/modules/file-search/search-logic';

const dimensions = 384;
const vector = Array.from({ length: dimensions }, (_, i) => (i === 0 ? 1 : 0));
const config = { provider: 'custom', model: 'fixture' } as AiConfig;
class FixtureAI extends AiAssistantService {
  protected override async embedTexts() {
    return [vector];
  }
}
const rounded = (ms: number) => Math.round(ms * 100) / 100;
const rss = () => rounded(process.memoryUsage().rss / 1048576);
async function measure(run: () => Promise<unknown>, n = 60) {
  for (let i = 0; i < 3; i++) await run();
  const samples = [];
  let maxRss = rss();
  for (let i = 0; i < n; i++) {
    const start = performance.now();
    await run();
    samples.push(performance.now() - start);
    maxRss = Math.max(maxRss, rss());
  }
  samples.sort((a, b) => a - b);
  return {
    n,
    median: rounded(samples[Math.floor(n / 2)]),
    p95: rounded(samples[Math.ceil(n * 0.95) - 1]),
    maxRssMiB: maxRss,
  };
}

async function main() {
  const state = await studioDb();
  try {
    await state.bot();
    const db = state.db;
    const files = new FileSearchService(new GroupFileIndexModel(db), {} as never, {} as never);
    const model = new AiModel(db);
    const fileStats = [],
      knowledgeStats = [];
    for (const size of [1000, 5000, 10000]) {
      await db.$executeRaw`WITH RECURSIVE seq(n) AS(VALUES(1) UNION ALL SELECT n+1 FROM seq WHERE n<${size})
        INSERT OR IGNORE INTO group_file_index(id,bot_id,chat_id,message_id,kind,file_name,search_text,sent_at)
        SELECT printf('%06d',n),'test','-100',n,'document',printf('Başvuru Formu %06d.pdf',n),
          printf('basvuru formu %06d pdf',n),datetime(1600000000+n,'unixepoch') FROM seq`;
      const q = size === 10000 ? ['zzmissing', '010000', 'basvuru'] : ['zzmissing'];
      for (const token of q) {
        const original = async () =>
          matchFiles(
            await db.groupFileIndex.findMany({
              where: { botId: 'test', chatId: '-100' },
              orderBy: [{ sentAt: 'desc' }, { id: 'desc' }],
            }),
            [token],
            'all',
          );
        const current = () => files.search('test', -100, [token], 'all', 5);
        const [expected, actual] = [await original(), await current()];
        if (
          actual.total !== expected.length ||
          actual.shown.map((r) => r.id).join() !==
            expected
              .slice(0, 5)
              .map((r) => r.id)
              .join()
        )
          throw new Error('File ranking differs');
        const full = await measure(original, 11);
        const optimized = await measure(current, size === 10000 ? 101 : 11);
        fileStats.push({ size, token, total: actual.total, full, optimized });
      }
    }

    for (const size of [1000, 10000]) {
      await db.aiKnowledgeDoc.deleteMany();
      await db.aiKnowledgeDoc.create({
        data: {
          id: 'manual',
          botId: 'test',
          title: 'Handbook',
          content: 'manual',
          revision: 'ready',
          createdAt: '2026',
        },
      });
      const rest = Array.from({ length: dimensions - 1 }, (_, i) => (i % 7 === 0 ? '1' : '0')).join(
        ',',
      );
      await db.$executeRaw`WITH RECURSIVE seq(n) AS(VALUES(1) UNION ALL SELECT n+1 FROM seq WHERE n<${size})
        INSERT INTO ai_knowledge_chunks(id,doc_id,bot_id,idx,content,vector_json,created_at)
        SELECT printf('%06d',n),'manual','test',n,'chapter '||n,'['||n||','||${rest}||']','2026' FROM seq`;
      const service = new FixtureAI(model, {} as never, {} as never);
      const run = async () => {
        const result = await service.retrieveKnowledgeDocs('test', config, 'manual');
        if (
          result.sources.map((s) => s.content).join() !==
          [0, 1, 2, 3].map((n) => 'chapter ' + (size - n)).join()
        )
          throw new Error('Unexpected top four');
      };
      Bun.gc(true);
      const initialRss = rss();
      const start = performance.now();
      await run();
      const cold = rounded(performance.now() - start);
      Bun.gc(true);
      const afterRss = rss();
      const warm = await measure(run, 101);
      knowledgeStats.push({
        size,
        dimensions,
        cold,
        initialRss,
        afterRss,
        cacheMiB: rounded(service.vectorCacheBytes / 1048576),
        warm,
      });
    }
    console.log(JSON.stringify({ bun: Bun.version, fileStats, knowledgeStats }, null, 2));
  } finally {
    await state.close();
  }
}
await main();
