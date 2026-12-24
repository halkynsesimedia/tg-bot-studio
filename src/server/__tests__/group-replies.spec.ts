import { expect, test } from 'bun:test';
import { Bot } from 'grammy';
import { PrismaClient } from '@prisma/client';
import { PrismaLibSql } from '@prisma/adapter-libsql';
import { readFileSync } from 'node:fs';
import { SupportModel } from '../modules/support/support.model';
import { SupportRuntime } from '../modules/support/support.runtime';
import { StartMenuRuntime } from '../modules/start-menu/start-menu.runtime';
import { findModule } from '../bot-engine/module-registry';
import { ModuleHandlerRegistry } from '../bot-engine/module-handler-registry';

function fake() {
  const bot = new Bot('12345:offline', {
    botInfo: { id: 12345, is_bot: true, first_name: 'Example', username: 'example_bot' } as never,
  });
  const calls: { method: string; chat?: number; body: any }[] = [];
  let seq = 0;
  bot.api.config.use(async (_prev, method, payload) => {
    calls.push({ method, chat: (payload as any).chat_id, body: payload });
    return { ok: true, result: { message_id: ++seq } } as never;
  });
  const from = { id: 6000000001, first_name: 'Guest', is_bot: false };
  const message = (chat: number, mid: number, data: object) => ({
    message_id: mid,
    from: chat < 0 ? { ...from, id: 42 } : from,
    chat: { id: chat, type: chat < 0 ? 'supergroup' : 'private' },
    date: 1,
    ...data,
  });
  const send = async (chat: number, mid: number, data: object) =>
    bot.handleUpdate({ update_id: mid, message: message(chat, mid, data) } as never);
  return { bot, calls, send, message, from };
}
test('staff group replies are opt-in and scoped, including both media anchors, history, throttle and deletion', async () => {
  expect(findModule('support')?.defaultConfig.groupReplies).toBe(false);
  const db = new PrismaClient({ adapter: new PrismaLibSql({ url: 'file::memory:?cache=shared' }) });
  try {
    await db.$executeRawUnsafe('pragma foreign_keys=on');
    await db.$executeRawUnsafe(
      'create table support_messages(id text primary key,bot_id text,telegram_id bigint,user_message_id integer,admin_chat_id bigint,forum_topic_id integer,direction text,sender_name text,message_text text,media_type text,telegram_json text,created_at text,read_at text,marked_unread integer default 0)',
    );
    for (const sql of readFileSync(
      'prisma/migrations/20261222000100_support_replies/migration.sql',
      'utf8',
    )
      .split(';')
      .filter((s) => s.trim()))
      await db.$executeRawUnsafe(sql);
    const model = new SupportModel(db as never, { emit: () => {} } as never);
    const { bot, calls, send, from } = fake();
    const admin = -1009999999999;
    const cache = new Map<string, string>();
    const bans: number[] = [];
    new SupportRuntime(
      {
        getUser: async () => null,
        blockUser: async (_b: string, u: { id: number }) => bans.push(u.id),
      } as never,
      model,
      {
        getBotSetting: (_b: string, k: string) => cache.get(k),
        setBotSetting: (_b: string, k: string, v: string) => cache.set(k, v),
      } as never,
      new ModuleHandlerRegistry(),
    ).register({
      bot,
      botId: 'one',
      config: {
        adminChatId: admin,
        groupReplies: true,
        welcomeText: 'OK',
        autoReplyThrottleMinutes: 30,
      },
    });
    await send(from.id, 50, { photo: [{}], caption: 'photo' });
    expect(calls.map((x) => x.method)).toEqual(['sendMessage', 'copyMessage', 'sendMessage']);
    expect(await model.replyTarget('one', admin, 1)).toBe(from.id);
    expect(await model.replyTarget('one', admin, 2)).toBe(from.id);
    expect(await model.replyTarget('two', admin, 1)).toBe(0);
    expect(await model.replyTarget('one', admin - 1, 1)).toBe(0);
    await send(from.id, 50, { photo: [{}] });
    await send(admin, 51, { text: 'internal' });
    await send(admin - 1, 52, { text: 'wrong', reply_to_message: { message_id: 1 } });
    await send(admin, 53, { text: 'unknown', reply_to_message: { message_id: 552 } });
    expect(calls).toHaveLength(3);
    await send(from.id, 54, { text: 'again' });
    expect(calls).toHaveLength(4);
    expect((await model.listThreads('one'))[0].unanswered_count).toBe(2);
    await send(admin, 55, { text: 'answer', reply_to_message: { message_id: 2 } });
    expect(calls[4].chat).toBe(from.id);
    expect(calls[4].body.reply_parameters.message_id).toBe(50);
    expect((await model.listThreads('one'))[0].unanswered_count).toBe(0);
    expect(
      (await model.listMessages('one')).find((m) => m.direction === 'out')?.user_message_id,
    ).toBe(5);
    expect(await model.replyTarget('one', admin, 55)).toBe(from.id);
    await send(admin, 56, { text: '/engelle', reply_to_message: { message_id: 1 } });
    expect(bans).toEqual([from.id]);
    expect(calls.some((c) => c.method === 'createForumTopic')).toBe(false);
    expect(await db.supportMessage.count()).toBe(3);
    await db.supportMessage.deleteMany({});
    expect(await model.replyTarget('one', admin, 1)).toBe(0);
  } finally {
    await db.$executeRawUnsafe('DROP TABLE IF EXISTS support_replies');
    await db.$executeRawUnsafe('DROP TABLE IF EXISTS support_messages');
    await db.$disconnect();
  }
});
test('private contact, category and back callbacks keep menu order', async () => {
  const { bot, calls, send, from, message } = fake();
  const list = async () =>
    ['folder', 'channel', 'group'].map((type) => ({
      type,
      title: type,
      url: 'https://example.org/' + type,
      is_active: 1,
    }));
  new StartMenuRuntime({ list } as never, new ModuleHandlerRegistry()).register({
    bot,
    botId: 'one',
    config: {
      startMessage: 'hello',
      contactLabel: 'Help',
      contactText: 'Ask',
      backLabel: 'Back',
      linkIcons: true,
    },
  });
  await send(from.id, 10, {
    text: '/start',
    entities: [{ offset: 0, length: 6, type: 'bot_command' }],
  });
  expect(calls[0].body.reply_markup.inline_keyboard[0][0].text).toBe('📁 folder');
  expect(calls[0].body.reply_markup.inline_keyboard[3][0].callback_data).toBe('menu:contact');
  for (const page of ['contact', 'home', 'folders', 'channels', 'groups', 'all']) {
    await bot.handleUpdate({
      update_id: 20,
      callback_query: {
        id: page,
        from,
        chat_instance: 'a',
        data: 'menu:' + page,
        message: message(from.id, 11, { text: 'hello' }),
      },
    } as never);
    const last = calls.at(-1)!;
    expect(last.method).toBe('editMessageText');
    if (page === 'contact') expect(last.body.text).toBe('Ask');
    if (page === 'home') expect(last.body.reply_markup.inline_keyboard[3][0].text).toBe('Help');
    else expect(last.body.reply_markup.inline_keyboard.at(-1)[0].callback_data).toBe('menu:home');
  }
});
