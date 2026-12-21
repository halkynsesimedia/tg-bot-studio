import { beforeAll, afterAll, describe, expect, it } from 'bun:test';
import { BroadcastModel } from '../modules/broadcast/broadcast.model';
import { BroadcastService } from '../modules/broadcast/broadcast.service';
import { audienceBucket } from '../modules/broadcast/broadcast-ab.util';
import { LiveEventsService } from '../common/live/live-events.service';
import { pruneBroadcasts } from '../database/retention.service';
import { studioDb } from './helpers/studio-db';

describe('broadcast delivery after restart', () => {
  let state: Awaited<ReturnType<typeof studioDb>>, service: BroadcastService, model: BroadcastModel;
  let online = false;
  const events: string[] = [];
  const messages: [number, string][] = [];
  const live = new LiveEventsService();
  let uncertain = -1;
  const select = (bucket: number) =>
    Array.from({ length: 2000 }, (_, i) => i + 10).find((id) => audienceBucket(id) === bucket)!;
  const recipients = [select(0), select(1), select(99), select(98)];
  const pool = {
    getBot: () =>
      online
        ? {
            api: {
              sendMessage: async (id: number, text: string) => {
                messages.push([id, text]);
                if (id === uncertain) throw Error('no acknowledgement');
              },
            },
          }
        : null,
  };
  async function untilStatus(id: string, status: string) {
    for (let tries = 0; tries < 200; tries++) {
      const row = await service.findOne('test', id);
      if (row.status === status) return row;
      await Bun.sleep(10);
    }
    throw new Error('Did not reach ' + status);
  }
  beforeAll(async () => {
    state = await studioDb();
    await state.bot();
    await state.db.botUser.createMany({
      data: recipients.map((id) => ({ botId: 'test', telegramId: BigInt(id), languageCode: 'tr' })),
    });
    live.stream('broadcasts', 'test').subscribe(({ data }) => events.push(data.id!));
    model = new BroadcastModel(state.db, live);
    service = new BroadcastService(model, { getModule: async () => null } as never, pool as never);
  });
  afterAll(async () => {
    await service?.onApplicationShutdown();
    await state?.close();
  });

  it('uses immutable indices, not labels, and excludes other variants and new members on resume', async () => {
    const { db } = state;
    const snapshot = await service.review('test', { targetType: 'language', language: 'tr' });
    expect(snapshot.count).toBe(4);
    const data = {
      reviewId: snapshot.reviewId,
      targetType: 'language',
      language: 'tr',
      testSplitPercent: 20,
      variants: [
        { label: 'Z', messageText: 'A' },
        { label: 'A', messageText: 'B' },
      ],
    };
    const rows = await service.create('test', data);
    if (!Array.isArray(rows)) throw Error('missing experiment');
    const [first, second] = rows;
    await untilStatus(first.id, 'interrupted');
    await untilStatus(second.id, 'interrupted');
    await db.botUser.create({
      data: { botId: 'test', telegramId: BigInt(select(2)), languageCode: 'tr' },
    });
    const grouped = await service.list('test');
    expect(new Set(grouped.map((r) => r.experiment_id))).toEqual(new Set([first.experimentId]));
    expect(first.variant_label).toBe('Z');
    expect(grouped.every((r) => r.canResume)).toBe(true);
    await expect(service.chooseWinner('test', first.experimentId!)).rejects.toThrow();
    await db.broadcast.update({
      where: { id: first.id },
      data: { sentCursor: 1n, successCount: 25, failedCount: 0 },
    });
    online = true;
    const attempts = await Promise.allSettled([
      service.resume('test', first.id),
      service.resume('test', first.id),
    ]);
    expect(attempts.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    const done = await untilStatus(first.id, 'done');
    expect(messages).toEqual([[recipients[0], 'A']]);
    expect(done.total_recipients).toBe(26);
    expect(done.success_count).toBe(26);
    expect(done.failed_count).toBe(0);
    await service.resume('test', second.id);
    await untilStatus(second.id, 'done');
    expect(messages[1]).toEqual([recipients[1], 'B']);
    expect(events.every((id) => id === first.id || id === second.id)).toBe(true);

    online = false;
    await db.$executeRawUnsafe(
      "CREATE TRIGGER abort_rollout BEFORE INSERT ON broadcasts WHEN NEW.phase='final' BEGIN SELECT RAISE(ABORT,'no rollout'); END",
    );
    await expect(service.chooseWinner('test', first.experimentId!, second.id)).rejects.toThrow();
    expect(await db.broadcast.count({ where: { phase: 'final' } })).toBe(0);
    await db.$executeRawUnsafe('DROP TRIGGER abort_rollout');
    const { rollout } = await service.chooseWinner('test', first.experimentId!, second.id);
    await untilStatus(rollout.id, 'interrupted');
    await expect(service.chooseWinner('test', first.experimentId!, second.id)).rejects.toThrow();
    expect((await service.list('test')).filter((r) => r.phase === 'final')).toHaveLength(1);
    expect(rollout.winnerBroadcastId).toBe(second.id);
    // Cleanup must not strip the experiment or its review while the rollout can resume.
    await db.broadcast.updateMany({ data: { createdAt: '2000-01-01' } });
    expect(await pruneBroadcasts(db, '2020-01-01')).toBe(0);
    expect(await db.broadcastReviewMember.count()).toBe(4);
    online = true;
    await service.resume('test', rollout.id);
    expect((await untilStatus(rollout.id, 'done')).total_recipients).toBe(2);
    expect(messages.slice(2)).toEqual(
      recipients
        .slice(2)
        .sort((a, b) => a - b)
        .map((id) => [id, 'B']),
    );
    expect(await pruneBroadcasts(db, '2020-01-01')).toBe(3);
    expect(await db.broadcastReviewMember.count()).toBe(0);
    expect(await db.broadcastReview.count()).toBe(0);
  });
  it('transfers the outstanding reservation before a plain restart, skipping unconfirmed deliveries', async () => {
    const { db } = state;
    const ids = (await db.botUser.findMany({ orderBy: { telegramId: 'asc' } })).map((r) =>
      Number(r.telegramId),
    );
    online = false;
    const row = await service.create('test', { messageText: 'Plain' });
    if (Array.isArray(row)) throw Error();
    await untilStatus(row.id, 'interrupted');
    await db.broadcast.update({
      where: { id: row.id },
      data: {
        status: 'running',
        successCount: 1,
        sentCursor: BigInt(ids[0]),
        sendingTo: BigInt(ids[1]),
      },
    });
    await service.onModuleInit();
    expect((await service.findOne('test', row.id)).unconfirmedCount).toBe(1);
    online = true;
    uncertain = ids[2];
    await service.resume('test', row.id);
    const final = await untilStatus(row.id, 'done');
    expect(final.totalRecipients).toBe(5);
    expect(final.successCount).toBe(3);
    expect(final.unconfirmedCount).toBe(2);
    expect(messages.filter(([, v]) => v === 'Plain').map(([id]) => id)).toEqual(ids.slice(2));
    expect((await service.unconfirmed('test', row.id)).map((r) => r.telegramId)).toEqual(
      ids.slice(1, 3),
    );
    expect(await service.unconfirmed('other', row.id)).toEqual([]);
  });
  it('blocks legacy gaps, missing audience records and unsafe experiments', async () => {
    const { db } = state;
    const unsafe = await db.broadcast.create({
      data: {
        botId: 'test',
        status: 'interrupted',
        messageText: 'legacy',
        targetType: 'all',
        phase: 'test',
        experimentId: 'legacy',
      },
    });
    expect((await service.findOne('test', unsafe.id)).canResume).toBe(false);
    await expect(service.resume('test', unsafe.id)).rejects.toThrow();
    await db.broadcast.update({
      where: { id: unsafe.id },
      data: {
        deliveryVersion: 2,
        splitPercent: 20,
        variantIndex: 0,
        variantCount: 2,
        reviewId: 'missing',
      },
    });
    await expect(service.resume('test', unsafe.id)).rejects.toThrow();
  });
  it('fetches bounded history at 10,001 rows without splitting an experiment at the page edge', async () => {
    const { db } = state;
    await state.bot('exact');
    await db.broadcast.createMany({
      data: Array.from({ length: 50 }, (_, index) => ({
        botId: 'exact',
        messageText: String(index),
        targetType: 'all',
        status: 'done',
      })),
    });
    const exact = await service.page('exact');
    expect(exact.items).toHaveLength(50);
    expect(exact.nextCursor).toBeNull();
    await state.bot('scale');
    await db.$executeRawUnsafe(`WITH RECURSIVE seq(i) AS(SELECT 1 UNION ALL SELECT i+1 FROM seq WHERE i<10000)
    INSERT INTO broadcasts (id,bot_id,target_type,message_text,status,created_at,experiment_id)
    SELECT printf('old%05d',i),'scale','all','test','done','2020-01-01',CASE WHEN i IN(9952,9951) THEN 'pair' END FROM seq`);
    await db.broadcast.create({
      data: {
        botId: 'scale',
        messageText: 'now',
        targetType: 'all',
        status: 'running',
        createdAt: new Date().toISOString(),
      },
    });
    const first = await service.page('scale');
    expect(first.items).toHaveLength(49);
    expect(first.items[0].status).toBe('running');
    const next = await service.page('scale', first.nextCursor!);
    expect(next.items).toHaveLength(50);
    expect(next.items.filter((r) => r.experiment_id === 'pair')).toHaveLength(2);
    expect(new Set([...first.items, ...next.items].map((r) => r.id)).size).toBe(99);
  });
});
