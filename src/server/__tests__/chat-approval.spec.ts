import { NightModeService } from '../modules/night-mode/night-mode.service';
import { afterEach, beforeEach, describe, expect, it } from 'bun:test';
import type { Update } from 'grammy/types';
import { attachChatApproval } from '../bot-engine/chat-approval';
import { ChatConnectionModel } from '../modules/connections/chat-connection.model';
import { ConnectionsService } from '../modules/connections/connections.service';
import { createFakeBot } from './helpers/fake-bot';
import { studioDb } from './helpers/studio-db';

describe('chat approval', () => {
  let fixture: Awaited<ReturnType<typeof studioDb>>;
  let model: ChatConnectionModel;
  let service: ConnectionsService;
  const botId = 'test';
  const group = { botId, chatId: '-10042', title: 'Club', type: 'supergroup' };
  const chat = { id: -10042, type: group.type, title: group.title };
  const message = { update_id: 1, message: { message_id: 2, chat, text: '/start' } } as Update;

  beforeEach(async () => {
    fixture = await studioDb();
    await fixture.bot();
    model = new ChatConnectionModel(fixture.db);
    service = new ConnectionsService(
      model,
      fixture.db,
      { getBot: () => undefined } as never,
      new NightModeService(fixture.db, {} as never),
    );
  });
  afterEach(async () => {
    service.onApplicationShutdown();
    await fixture.close();
  });

  async function settings(config: Record<string, unknown>) {
    const configJson = JSON.stringify(config);
    await fixture.db.botModule.upsert({
      where: { botId_moduleKey: { botId, moduleKey: 'connections' } },
      create: { botId, moduleKey: 'connections', configJson },
      update: { configJson },
    });
  }

  it('stops the first group update, manual sync and scheduled sends until approval, then honors revocation immediately', async () => {
    const { bot, calls } = createFakeBot();
    attachChatApproval(bot, botId, model);
    const handled: number[] = [];
    bot.use(async (ctx) => {
      handled.push(ctx.chat!.id);
      await ctx.reply('ok');
    });
    await bot.handleUpdate(message);
    expect(await service.syncFromBot(botId)).toEqual({ synced: 1 });
    expect(await service.list(botId)).toEqual([]);
    expect(await model.listGroups(botId)).toEqual([]);
    expect(await service.discoveries(botId)).toEqual([
      { chatId: group.chatId, title: 'Club', type: 'supergroup', rejected: false },
    ]);
    await expect(bot.api.sendMessage(group.chatId, 'scheduled')).rejects.toThrow('not approved');
    await expect(bot.api.deleteMessage(chat.id, 123)).rejects.toThrow('not approved');
    expect(calls).toEqual([]);
    expect(handled).toEqual([]);

    await service.review(botId, group.chatId, true);
    expect(await service.discoveries(botId)).toEqual([]);
    await bot.handleUpdate(message);
    await bot.api.sendMessage(group.chatId, 'scheduled');
    expect(calls.map((c) => c.method)).toEqual(['sendMessage', 'sendMessage']);
    const [row] = await service.list(botId);
    await service.update(botId, row.id, { isActive: false });
    await bot.handleUpdate(message);
    await expect(bot.api.sendMessage(chat.id, 'blocked')).rejects.toThrow();
    expect(handled).toEqual([chat.id]);
    await service.update(botId, row.id, { isActive: true });
    await bot.handleUpdate(message);
    expect(handled).toEqual([chat.id, chat.id]);
    await service.remove(botId, row.id);
    await bot.handleUpdate(message);
    expect(handled).toHaveLength(2);
  });

  it('ignores legacy auto-sync, isolates bots and only auto-approves future discoveries', async () => {
    await settings({ autoSync: true });
    expect(await model.observeChat(group)).toBe(false);
    const other = { ...group, chatId: '-12', type: 'group' };
    expect(await model.observeChat(other)).toBe(false);
    await service.review(botId, group.chatId, false);
    await settings({ autoApprove: true });
    await service.onApplicationBootstrap();
    const restarted = new ChatConnectionModel(fixture.db);
    expect(await restarted.observeChat({ ...group, member: true })).toBe(false);
    expect(await restarted.observeChat(other)).toBe(false);
    expect(await service.syncFromBot(botId)).toEqual({ synced: 1 });
    expect(
      (await service.discoveries(botId)).find((row) => row.chatId === group.chatId)?.rejected,
    ).toBe(true);
    const channel = { ...group, chatId: '-777', type: 'channel' };
    expect(await restarted.observeChat(channel)).toBe(true);
    await fixture.bot('other');
    expect(await model.observeChat({ ...channel, botId: 'other' })).toBe(false);
    await expect(service.review('other', group.chatId, true)).rejects.toThrow();
    expect(() => service.review(botId, group.chatId, 'false')).toThrow();
    await service.review(botId, group.chatId, true);
    expect(await restarted.observeChat(group)).toBe(true);
    await settings({ autoApprove: false });
    expect(await restarted.observeChat(channel)).toBe(true);
    expect(await restarted.observeChat({ ...group, chatId: '-81' })).toBe(false);
  });

  it('discovers membership and channel posts without processing them, ignores departures and lets private messages through', async () => {
    const { bot, calls } = createFakeBot();
    attachChatApproval(bot, botId, model);
    const seen: number[] = [];
    bot.use(async (ctx) => {
      seen.push(ctx.chat!.id);
    });
    const membership = (status: string) =>
      bot.handleUpdate({
        update_id: 2,
        my_chat_member: { chat, new_chat_member: { status } },
      } as Update);
    await membership('administrator');
    await bot.handleUpdate({
      update_id: 3,
      channel_post: { chat: { ...chat, id: -99, type: 'channel' } },
    } as Update);
    expect(await service.discoveries(botId)).toHaveLength(2);
    await membership('left');
    expect(await service.discoveries(botId)).toHaveLength(1);
    await expect(service.review(botId, group.chatId, true)).rejects.toThrow();
    await bot.handleUpdate({
      update_id: 4,
      message: { chat: { id: 99, type: 'private' }, text: 'hi' },
    } as Update);
    await bot.api.sendMessage(99, 'DM');
    expect(seen).toEqual([99]);
    expect(calls).toHaveLength(1);
  });

  it('keeps a rejection when a previously unresolved username resolves during sync', async () => {
    await service.create(botId, { chatId: '@club' });
    await model.observeChat(group);
    await service.review(botId, group.chatId, false);
    const resolver = new ConnectionsService(
      model,
      fixture.db,
      {
        getBot: () => ({ api: { getChat: async () => chat } }),
      } as never,
      new NightModeService(fixture.db, {} as never),
    );
    try {
      await resolver.syncFromBot(botId);
      expect(await model.observeChat(group)).toBe(false);
      expect((await service.discoveries(botId))[0].rejected).toBe(true);
    } finally {
      resolver.onApplicationShutdown();
    }
  });

  it('does not auto-approve a removed manual registration on first contact', async () => {
    await settings({ autoApprove: true });
    const row = await service.create(botId, group);
    await service.remove(botId, row.id);
    expect(await model.observeChat(group)).toBe(false);
    expect((await service.discoveries(botId))[0].rejected).toBe(true);
  });

  it('checks public usernames by their resolved ID and pins the send to the approved chat', async () => {
    const { bot, calls } = createFakeBot();
    bot.api.config.use(async (prev, method, payload, signal) =>
      method === 'getChat' ? ({ ok: true, result: chat } as never) : prev(method, payload, signal),
    );
    attachChatApproval(bot, botId, model);
    await expect(bot.api.sendMessage('@club', 'no')).rejects.toThrow('not approved');
    await service.create(botId, group);
    await bot.api.sendMessage('@club', 'yes');
    expect(calls).toHaveLength(1);
    expect(calls[0].payload.chat_id).toBe(group.chatId);
  });
});
