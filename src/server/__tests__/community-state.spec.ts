import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { studioDb } from './helpers/studio-db';
import { createFakeBot } from './helpers/fake-bot';
import { GiveawayModel } from '../modules/giveaways/giveaway.model';
import { GiveawaysService } from '../modules/giveaways/giveaways.service';
import { EngagementService } from '../modules/engagement/engagement.service';
import { ReactionsRuntime } from '../modules/engagement/reactions.runtime';
import { AdminGateService } from '../bot-engine/admin-gate.service';
import { RestrictionsService } from '../bot-engine/restrictions.service';
import { FlowModel } from '../modules/flows/flow.model';
import { FlowsRuntime } from '../modules/flows/flows.runtime';
import { FederationService } from '../modules/federation/federation.service';

const times = <T>(n: number, run: (i: number) => Promise<T>) =>
  Promise.all(Array.from({ length: n }, (_, i) => run(i)));
const registry = { register() {} } as never;
describe('community state and recovery', () => {
  let state: Awaited<ReturnType<typeof studioDb>>;
  let service: EngagementService;
  let giveaways: GiveawaysService;
  beforeAll(async () => {
    state = await studioDb((sql) =>
      sql.exec(`
    INSERT INTO bots(id,name,token,is_active) VALUES ('test','Test','fixture',0);
    INSERT INTO giveaways(id,bot_id,title,winners_count,status) VALUES ('raffle','test','Prize',2,'active');
    INSERT INTO bot_settings(bot_id,key,value) VALUES
      ('test','giveaway_participants_raffle','[41,42]'),
      ('test','quizzes','[{"id":"q","question":"Q","options":["A","B"],"correctOptionId":1,"points":3}]'),
      ('test','quiz_scores_q','{"42":2}'),
      ('test','reaction_summary','{"👍":2}'),
      ('test','quiz_scores_orphan','not a valid record');
   `),
    );
    await state.bot('other');
    service = new EngagementService(state.db);
    giveaways = new GiveawaysService(
      new GiveawayModel(state.db),
      { getBot: () => undefined } as never,
      state.db,
    );
    giveaways.onApplicationShutdown();
  });
  afterAll(async () => state?.close());

  it('imports legacy counts without dropping unrecognized records', async () => {
    expect(await giveaways.participants('test', 'raffle')).toEqual([41, 42]);
    expect((await giveaways.list('test'))[0].participants).toBe(2);
    expect(await service.getScoreboard('test', 'q')).toEqual({ '42': 2 });
    expect(await service.getReactionSummary('test')).toEqual({ '👍': 2 });
    expect((await service.listQuizzes('test'))[0].correctOptionId).toBe(1);
    expect((await state.db.botSetting.findMany()).map((b) => b.key)).toEqual([
      'quiz_scores_orphan',
    ]);
  });

  it('persists poll bindings across a restart and awards each correct poll once', async () => {
    await times(10, (i) => service.trackPoll('test', 'q', 'poll' + i));
    const after = new EngagementService(state.db);
    expect(await after.recordAnswer('other', 'poll0', 42, [1])).toBe(false);
    expect(await after.recordAnswer('test', 'poll0', 42, [0])).toBe(false);
    expect(await after.recordAnswer('test', 'poll0', 42, [1, 0])).toBe(false);
    const results = await times(20, (i) => after.recordAnswer('test', 'poll' + (i % 10), 42, [1]));
    expect(results.filter(Boolean)).toHaveLength(10);
    expect(await service.getScoreboard('test', 'q')).toEqual({ '42': 12 });
    const user = await state.db.botUser.findFirstOrThrow({ where: { telegramId: 42n } });
    expect(user.points).toBe(30);
    await service.removeQuiz('test', 'q');
    expect(await service.getScoreboard('test', 'q')).toEqual({});
    expect(await after.recordAnswer('test', 'poll0', 42, [1])).toBe(false);
  });

  it('uses native reaction updates, filters unchanged emoji and deduplicates rewards under contention', async () => {
    const { bot } = createFakeBot();
    new ReactionsRuntime(
      service,
      {
        getEffectiveConfig: async () => ({ targetChats: ['-100'], pointsPerReaction: 5 }),
      } as never,
      registry,
    ).register({ botId: 'test', bot, config: {} } as never);
    const before = { type: 'emoji', emoji: '👍' };
    const reaction = {
      chat: { id: -100, type: 'supergroup', title: 'T' },
      message_id: 12,
      user: { id: 55, is_bot: false, first_name: 'A' },
      date: 100,
      old_reaction: [before],
      new_reaction: [before, { type: 'emoji', emoji: '🔥' }],
    };
    await bot.handleUpdate({ update_id: 1, message_reaction: reaction } as never);
    await bot.handleUpdate({ update_id: 2, message_reaction: reaction } as never);
    expect(await service.getReactionSummary('test')).toEqual({ '👍': 2, '🔥': 1 });
    await times(20, (i) => service.recordReaction('test', -100, 100 + (i % 10), 55, '🔥', 5));
    expect(await service.getReactionSummary('test')).toEqual({ '👍': 2, '🔥': 11 });
    const user = await state.db.botUser.findFirstOrThrow({ where: { telegramId: 55n } });
    expect(user.points).toBe(55);
    await expect(service.recordReaction('test', -100, 2000, 55, '🔥', -1)).rejects.toThrow(
      'reward',
    );
    expect(await service.recordReaction('test', -100, 2000, 55, '🔥', 1)).toBe(true);
  });

  it('accepts concurrent entries only once and commits winners with the closure', async () => {
    const entered = await times(60, (i) =>
      giveaways.addParticipant('test', 'raffle', 100 + (i % 30)),
    );
    expect(entered.filter(Boolean)).toHaveLength(30);
    expect(await giveaways.addParticipant('other', 'raffle', 500)).toBe(false);
    expect(await giveaways.participants('test', 'raffle')).toHaveLength(32);
    await state.db.giveaway.update({
      where: { id: 'raffle' },
      data: { endsAt: new Date(0).toISOString() },
    });
    expect(await giveaways.addParticipant('test', 'raffle', 505)).toBe(false);
    await giveaways['finishDue']();
    const winners = await state.db.botSetting.findFirstOrThrow({
      where: { key: 'giveaway_winners_raffle' },
    });
    expect(new Set(JSON.parse(winners.value)).size).toBe(2);
    expect((await state.db.giveaway.findUniqueOrThrow({ where: { id: 'raffle' } })).status).toBe(
      'finished',
    );
  });

  it('claims a scheduled flow once across two runtimes, ignoring inactive sessions', async () => {
    const { bot, calls } = createFakeBot();
    const model = new FlowModel(state.db);
    for (const id of ['disabled', 'live']) {
      await state.db.flow.create({
        data: {
          id,
          botId: 'test',
          name: id,
          isActive: Number(id === 'live'),
          graphJson: JSON.stringify({
            start: 'msg',
            nodes: [{ id: 'msg', type: 'message', text: 'Restarted' }],
          }),
        },
      });
      await model.saveState({
        botId: 'test',
        flowId: id,
        telegramId: 80n,
        nodeId: 'msg',
        waitInput: 0,
        resumeAt: new Date(0).toISOString(),
      });
    }
    const before = (await model.findDueStates('test', new Date().toISOString()))[0];
    const worker = () => new FlowsRuntime(new FlowModel(state.db), state.db, registry);
    await times(2, () => worker()['resumeDueFlows'](bot, 'test'));
    await worker()['resumeDueFlows'](bot, 'test');
    expect(calls.filter((c) => c.method === 'sendMessage')).toHaveLength(1);
    expect(await model.claimDueState(before.state)).toBe(false);
    expect(await model.findState('live', 80n)).toBeNull();
    expect(await model.findState('disabled', 80n)).toBeDefined();
  });

  it('refreshes privileged checks after revocation and reports partial federation delivery', async () => {
    const gate = new AdminGateService();
    const permissions = new Set([-10]);
    const api = {
      getChatAdministrators: async (chat: number) => [
        { user: { id: 77 }, status: 'administrator', can_restrict_members: permissions.has(chat) },
      ],
      banChatMember: async (chat: number) => {
        if (!permissions.has(chat)) throw new Error('not allowed');
        return true;
      },
    };
    expect(await gate.hasCapability(api as never, -10, 77, 'restrict')).toBe(true);
    expect(await gate.hasCapability(api as never, -11, 77, 'restrict')).toBe(false);
    permissions.clear();
    expect(await gate.hasCapability(api as never, -10, 77, 'restrict')).toBe(false);
    expect(await new RestrictionsService().ban(api as never, -10, 77)).toBe(false);
    permissions.add(-11);
    const fed = new FederationService(state.db, {
      getBot: (id: string) => (id === 'test' ? { api } : undefined),
    } as never);
    for (const id of ['f', 'subscriber'])
      await state.db.fed.create({
        data: { id, name: id, ownerBotId: 'test', ownerTelegramId: 7n },
      });
    await state.db.fedSub.create({ data: { fedId: 'subscriber', subscribedFedId: 'f' } });
    await state.db.fedChat.createMany({
      data: [
        { fedId: 'subscriber', chatId: '-12', botId: 'test' },
        ...['-10', '-11', '-20'].map((chatId) => ({
          fedId: 'f',
          chatId,
          botId: chatId === '-20' ? 'other' : 'test',
        })),
      ],
    });
    expect(await fed.checkBan('test', '-12', 85)).toBeNull();
    expect(await fed.fban('f', 85, 'offline test', 7)).toMatchObject({
      applied: 1,
      failed: 1,
      offline: 1,
    });
    expect((await fed.checkBan('test', '-12', 85))?.sourceFed.id).toBe('f');
    expect(await fed.unfban('f', 85)).toBe(true);
    expect(await fed.checkBan('test', '-12', 85)).toBeNull();
  });
});
