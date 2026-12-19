import { beforeAll, afterAll, describe, it, expect, spyOn } from 'bun:test';
import { studioDb } from './helpers/studio-db';
import { SIMULATOR_GROUP_ID } from '../common/utils/chat-targets.util';
import { DripModel } from '../modules/drip/drip.model';
import { DripService } from '../modules/drip/drip.service';
import { SchedulerModel } from '../modules/scheduler/scheduler.model';
import { SchedulerService } from '../modules/scheduler/scheduler.service';
import { MessageScoreModel } from '../modules/message-score/message-score.model';
import { BotUserModel } from '../modules/users-crm/bot-user.model';

const due = new Date(0).toISOString();
const range = <T>(n: number, map: (i: number) => T) =>
  Array.from({ length: n }, (_, i) => map(i + 1));
const readyPool = (sendMessage: (id: number, text: string) => Promise<void>) => ({
  readyBotIds: () => ['test'],
  getBot: (id: string) => (id === 'test' ? { api: { sendMessage } } : undefined),
});
describe('bounded dispatch and ranking', () => {
  let s: Awaited<ReturnType<typeof studioDb>>;
  beforeAll(async () => {
    s = await studioDb();
    await s.bot();
    await s.bot('offline');
    await s.db.botUser.createMany({
      data: ['test', 'offline'].map((botId) => ({
        botId,
        telegramId: 1n,
        firstName: 'name-' + botId,
      })),
    });
  });
  afterAll(async () => s.close());
  it('handles 1,000 equal deadlines in ten batches, skips an offline bot and advances zero-delay steps once', async () => {
    for (const botId of ['test', 'offline']) {
      await s.db.dripCampaign.create({
        data: {
          id: botId,
          botId,
          name: 'steps',
          stepsJson: JSON.stringify([
            { text: 'step 1', delayMinutes: 0 },
            { text: 'step 2', delayMinutes: 0 },
          ]),
        },
      });
      await s.db.dripSubscriber.createMany({
        data: range(botId === 'test' ? 1000 : 125, (i) => ({
          botId,
          campaignId: botId,
          telegramId: BigInt(i),
          nextRunAt: due,
        })),
      });
    }
    const model = new DripModel(s.db);
    const users = new BotUserModel(s.db);
    const campaigns = spyOn(model, 'campaignsForPage');
    const names = spyOn(users, 'findNamesForPage');
    const readOne = spyOn(model, 'findCampaignById');
    const sent: number[] = [];
    const service = new DripService(
      model,
      users,
      readyPool(async (id) => {
        sent.push(id);
      }) as never,
      { register() {} } as never,
    );
    service.onApplicationShutdown();
    service['pace'] = async () => {};
    await service['advanceDue']();
    expect(sent).toEqual(range(1000, (i) => i));
    expect(campaigns).toHaveBeenCalledTimes(10);
    expect(readOne).toHaveBeenCalledTimes(0);
    expect(names).toHaveBeenCalledTimes(10);
    expect(names.mock.calls.every(([rows]) => rows.length <= 100)).toBe(true);
    expect(await s.db.dripSubscriber.count({ where: { botId: 'test', currentStep: 1 } })).toBe(
      1000,
    );
    expect(await s.db.dripSubscriber.count({ where: { botId: 'offline', currentStep: 0 } })).toBe(
      125,
    );
    await service['advanceDue']();
    expect(await s.db.dripSubscriber.count({ where: { botId: 'test' } })).toBe(0);
    expect(sent.length).toBe(2000);
    expect(campaigns).toHaveBeenCalledTimes(20);
  }, 30000);
  it('skips offline posts and preserves unknown deliveries across a restart and a lost acknowledgement', async () => {
    for (const botId of ['offline', 'test']) {
      await s.db.scheduledPost.createMany({
        data: range(112, (i) => ({
          botId,
          id: botId + i.toString().padStart(3, '0'),
          targetChatId: String(i),
          messageText: 'hello',
          status: 'pending',
          scheduledAt: due,
        })),
      });
    }
    const model = new SchedulerModel(s.db);
    const sent: number[] = [];
    const service = new SchedulerService(
      model,
      { getModule: async () => null } as never,
      readyPool(async (id) => {
        sent.push(id);
      }) as never,
      {} as never,
      {} as never,
    );
    service.onApplicationShutdown();
    const started = await model.claimDuePost('test001', due);
    expect(started?.status).toBe('sending');
    expect(await model.claimDuePost('test001', due)).toBeNull();
    await service.onModuleInit();
    const save = model.updateStatus.bind(model);
    model.updateStatus = async (id, status) => {
      if (id === 'test002' && status === 'done') throw new Error('ack unavailable');
      return save(id, status);
    };
    const pages = spyOn(model, 'findDue');
    await service['dispatchDue']();
    expect(pages).toHaveBeenCalledTimes(2);
    await service.onModuleInit();
    await service['dispatchDue']();
    expect(sent).toEqual(range(111, (i) => i + 1));
    expect(await s.db.scheduledPost.count({ where: { status: 'unconfirmed' } })).toBe(2);
    expect(await s.db.scheduledPost.count({ where: { status: 'done' } })).toBe(110);
    expect(await s.db.scheduledPost.count({ where: { botId: 'offline', status: 'pending' } })).toBe(
      112,
    );
    await expect(service.update('test', 'test002', { messageText: 'altered' })).rejects.toThrow(
      'pending',
    );
  });
  it('uses atomic counters, deterministic ties and a bot-scoped top N', async () => {
    const score = new MessageScoreModel(s.db);
    const activity = (id: number, reply = false, chat = '-1') =>
      score.recordActivity('test', chat, id, { reply, media: false });
    await Promise.all(range(10, () => activity(1)));
    await activity(4, true);
    await activity(3, true);
    await activity(2);
    await activity(5, true, String(SIMULATOR_GROUP_ID));
    await activity(5, true, String(SIMULATOR_GROUP_ID));
    const points = { message: 1, reply: 9, media: 0.5 };
    const list = await score.getLeaderboard('test', undefined, '2000-01-01', 3, points);
    expect(list.map((r) => [r.telegram_id, r.score])).toEqual([
      [1, 10],
      [3, 10],
      [4, 10],
    ]);
    expect(list[0].first_name).toBe('name-test');
    expect(list[0].messages).toBe(10);
    expect(
      (await score.getLeaderboard('test', String(SIMULATOR_GROUP_ID), '2000-01-01', 3, points))[0]
        .score,
    ).toBe(20);
    expect(await score.getLeaderboard('test', undefined, '2999-01-01', 10, points)).toEqual([]);
  });
});
