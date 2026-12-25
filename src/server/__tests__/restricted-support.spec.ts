import { afterEach, beforeEach, expect, test } from 'bun:test';
import { Bot } from 'grammy';
import { studioDb } from './helpers/studio-db';
import { BotPoolService } from '../bot-engine/bot-pool.service';
import { ModuleHandlerRegistry } from '../bot-engine/module-handler-registry';
import { attachChatApproval } from '../bot-engine/chat-approval';
import { ChatConnectionModel } from '../modules/connections/chat-connection.model';
import { SupportModel } from '../modules/support/support.model';
import { SupportRuntime } from '../modules/support/support.runtime';
import { StartMenuRuntime } from '../modules/start-menu/start-menu.runtime';
import { SystemSettingsService } from '../database/system-settings.service';

const botId = 'test',
  staff = -1000123456789,
  group = -10012345,
  user = 6200000001;
let state: Awaited<ReturnType<typeof studioDb>>;
let model: SupportModel;
let pool: BotPoolService;
let connections: ChatConnectionModel;
let blocked = false;
const ordinary: number[] = [];

beforeEach(async () => {
  state = await studioDb();
  await state.bot();
  connections = new ChatConnectionModel(state.db);
  for (const id of [staff, group, group - 1])
    await connections.createConnection({
      botId,
      chatId: String(id),
      title: 'Test',
      type: 'supergroup',
    });
  model = new SupportModel(state.db, { emit: () => {} } as never);
  const registry = new ModuleHandlerRegistry();
  const helpers = { upsertUser: async () => {}, isBlocked: async () => blocked } as never;
  new SupportRuntime(helpers, model, new SystemSettingsService(state.db), registry);
  new StartMenuRuntime({ list: async () => [] } as never, registry);
  registry.register({
    moduleKey: 'autoresponder',
    register({ bot }) {
      bot.on('message', async (ctx, next) => {
        ordinary.push(ctx.chat.id);
        await next();
      });
    },
  });
  for (const moduleKey of ['start-menu', 'autoresponder'])
    await state.db.botModule.create({
      data: { botId, moduleKey, isEnabled: 1, configJson: '{"startMessage":"Welcome"}' },
    });
  pool = new BotPoolService(state.db, connections, helpers, registry, {} as never, {} as never);
  blocked = false;
  ordinary.length = 0;
});

afterEach(async () => {
  await pool.onApplicationShutdown();
  await state.close();
});

async function setup(allowRestrictedSupport = true) {
  const configJson = JSON.stringify({
    adminChatId: staff,
    groupReplies: true,
    allowRestrictedSupport,
    welcomeText: '',
  });
  await state.db.botModule.create({
    data: { botId, moduleKey: 'support', isEnabled: 1, configJson },
  });
  const bot = new Bot('123:offline', {
    botInfo: { id: 123, is_bot: true, first_name: 'Test', username: 'test_bot' } as never,
  });
  const calls: number[] = [];
  let fail = '';
  bot.api.config.use(async (_prev, method, payload) => {
    if (method === fail) throw Error('fixture failure');
    const chat = (payload as { chat_id: number }).chat_id;
    calls.push(chat);
    return { ok: true, result: { message_id: calls.length } } as never;
  });
  attachChatApproval(bot, botId, connections);
  await pool['attachModules'](bot, botId, String(group));
  const send = (id: number, mid: number, extra: object = {}) =>
    bot.handleUpdate({
      update_id: mid,
      message: {
        message_id: mid,
        date: 1,
        chat: { id, type: id < 0 ? 'supergroup' : 'private', title: 'Test' },
        from: { id: id < 0 ? 500 : user, first_name: 'Guest', is_bot: false },
        text: 'Test',
        ...extra,
      },
    } as never);
  return {
    calls,
    send,
    fail: (method: string) => {
      fail = method;
    },
  };
}

test('restricted bots keep private messages and other approved groups closed by default', async () => {
  const { calls, send } = await setup(false);
  await send(user, 10);
  await send(staff, 11, { text: '/id' });
  await send(group, 12);
  expect(calls).toEqual([]);
  expect(ordinary).toEqual([group]);
  expect(await model.listThreads(botId)).toEqual([]);
});

test('opt-in routes only menu and support, preserving blocks, group approval and reply scope', async () => {
  const { calls, send } = await setup();
  blocked = true;
  await send(user, 10);
  expect(calls).toEqual([]);
  blocked = false;
  await send(user, 11, {
    text: '/start',
    entities: [{ type: 'bot_command', offset: 0, length: 6 }],
  });
  await send(user, 12);
  const reply = { reply_to_message: { message_id: 2 } };
  await send(staff, 13, reply);
  await send(group - 1, 14, reply);
  await send(staff, 15);
  await send(group, 16);
  expect(calls).toEqual([user, staff, user, staff]);
  expect(ordinary).toEqual([group]);
  expect((await model.listThreads(botId))[0].unanswered_count).toBe(0);
  const connection = await connections.findConnectionByChatId(botId, String(staff));
  await connections.updateConnection(connection!.id, { isActive: 0 });
  await send(staff, 17, reply);
  await send(user, 18);
  await send(user, 18);
  expect(calls).toHaveLength(4);
  expect((await model.listMessages(botId))[0].telegram.relay).toBe('unavailable');
  expect((await model.listThreads(botId))[0].unanswered_count).toBe(1);
});

test('inbox survives card and attachment failures and keeps partial card replyable', async () => {
  const { calls, send, fail } = await setup();
  fail('sendMessage');
  await send(user, 20);
  fail('copyMessage');
  await send(user, 21, { text: undefined, photo: [{ file_id: 'image' }] });
  const saved = await model.listMessages(botId);
  expect(saved.map((m) => m.telegram.relay)).toEqual(['attachment', 'unconfirmed']);
  expect(saved[0].telegram.hasFile).toBe(true);
  expect(await model.replyTarget(botId, staff, 1)).toBe(user);
  await send(staff, 22, { reply_to_message: { message_id: 1 } });
  expect(calls).toEqual([staff, user, staff]);
});

test('only anonymous staff speaking as this group can reply, never forwarded channels or anonymous commands', async () => {
  const { calls, send } = await setup();
  await send(user, 30);
  const anon = {
    from: { id: 1087968824, is_bot: true, first_name: 'Group' },
    sender_chat: { id: staff },
    reply_to_message: { message_id: 1 },
  };
  await send(staff, 31, { ...anon, sender_chat: { id: group } });
  await send(staff, 32, { ...anon, is_automatic_forward: true });
  await send(staff, 33, { ...anon, text: '/ban' });
  expect(calls).toEqual([staff]);
  await send(staff, 34, anon);
  expect(calls).toEqual([staff, user, staff]);
  expect(await model.replyTarget(botId, staff, 34)).toBe(user);
  expect(
    (await state.db.supportReply.findFirstOrThrow({ where: { adminMessageId: 34 } })).operatorId,
  ).toBeNull();
});
