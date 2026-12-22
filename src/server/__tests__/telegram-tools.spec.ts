import { SupportModel } from '../modules/support/support.model';
import { expect, test } from 'bun:test';
import { Bot } from 'grammy';
import { studioDb } from './helpers/studio-db';
import { TelegramController } from '../modules/connections/telegram.controller';
import { watchMessages } from '../modules/connections/telegram-recent';
import { UploadsService } from '../uploads/uploads.service';
import { DeliveryReceiptsService } from '../database/delivery-receipts.service';
import { SchedulerModel } from '../modules/scheduler/scheduler.model';
import { SchedulerService } from '../modules/scheduler/scheduler.service';
import {
  actions,
  permissions,
  adminRights,
  type Action,
} from '../modules/connections/telegram-contract';

async function setup() {
  const state = await studioDb();
  const db = state.db;
  await state.bot();
  await state.bot('other');
  await db.chatConnection.createMany({
    data: ['-10', '-20', '-30'].map((chatId, i) => ({
      chatId,
      title: 'Atlas',
      type: i ? 'channel' : 'supergroup',
      botId: 'test',
      isActive: i === 2 ? 0 : 1,
    })),
  });
  await db.botUser.createMany({
    data: [
      { botId: 'test', telegramId: 15n },
      { botId: 'test', telegramId: 16n, isSimulated: true },
    ],
  });
  const bot = new Bot('123:offline', {
    botInfo: { id: 123, first_name: 'Test', is_bot: true } as never,
  });
  const calls: { method: string; data: Record<string, unknown> }[] = [];
  const rights: Record<string, boolean> = Object.fromEntries(
    [...adminRights(false), ...adminRights(true)].map((k) => ['can_' + k, true]),
  );
  bot.api.config.use(async (_prev, method, payload) => {
    const data = payload as Record<string, unknown>;
    const id = Number(data.chat_id);
    const chat = {
      id,
      type: id === -10 ? 'supergroup' : id === -20 ? 'channel' : 'private',
      first_name: 'Ada',
      is_forum: id === -10,
      title: 'Atlas',
    };
    const message = {
      chat,
      message_id: 101,
      text: data.text,
      date: 123,
      from: { id: 123, first_name: 'Test' },
    };
    if (!method.startsWith('get')) calls.push({ method, data });
    const result =
      method === 'getChat'
        ? chat
        : method === 'getChatMember'
          ? { status: 'administrator', ...rights, user: { first_name: 'Bot', id: 123 } }
          : method === 'getChatMemberCount'
            ? 22
            : method === 'sendMediaGroup'
              ? [message, { ...message, message_id: 102 }]
              : method === 'createForumTopic'
                ? { name: 'News', message_thread_id: 55 }
                : method === 'createChatInviteLink'
                  ? { invite_link: 'https://t.me/+abc' }
                  : method.startsWith('send')
                    ? message
                    : true;
    return { ok: true, result } as never;
  });
  watchMessages(bot);
  const pool = { getBot: () => bot, readyBotIds: () => ['test'] } as never;
  const uploads = new UploadsService(db);
  const support = new SupportModel(db, { emit: () => {} } as never);
  const ctl = new TelegramController(db, pool, uploads, new DeliveryReceiptsService(db), support);
  const scheduler = new SchedulerService(
    new SchedulerModel(db),
    {} as never,
    pool,
    {} as never,
    uploads,
  );
  const run = (action: Action, values: Record<string, string> = {}, target = '-10') =>
    ctl.execute('test', target, { action, values, requestId: 'a' });
  return {
    ...state,
    ctl,
    support,
    run,
    calls,
    rights,
    scheduler,
    close: async () => {
      scheduler.onApplicationShutdown();
      await state.close();
    },
  };
}
test('Telegram rejects unapproved, simulated, cross-bot, unsupported and insufficiently privileged targets before writing', async () => {
  const s = await setup();
  try {
    for (const target of ['-30', '16', '-99', '@atlas', '1234'])
      await expect(s.run('pin', { message: '7' }, target)).rejects.toThrow();
    await expect(s.ctl.inspect('other', '-10')).rejects.toThrow();
    await expect(s.run('createTopic', { title: 'Hi' }, '-20')).rejects.toThrow();
    await expect(s.run('createInvite', { limit: '12', approval: 'yes' })).rejects.toThrow();
    await expect(s.run('copyMany', { source: '-30', ids: '1,2' })).rejects.toThrow();
    await expect(s.run('deleteMessages', { ids: '3,1' })).rejects.toThrow();
    await expect(s.run('ban', { user: '7', chat_id: '-20' })).rejects.toThrow();
    s.rights.can_restrict_members = false;
    await expect(s.run('ban', { user: '7' })).rejects.toThrow();
    s.rights.can_post_messages = false;
    await expect(
      s.ctl.execute('test', '-20', {
        action: 'send',
        requestId: 'r',
        draft: { messageText: 'never' },
      }),
    ).rejects.toThrow();
    expect(s.calls).toHaveLength(0);
  } finally {
    await s.close();
  }
});
test('Album replies, quotes, private messages, per-chat receipts and previews are isolated', async () => {
  const s = await setup();
  try {
    const request = {
      action: 'send',
      requestId: 'album',
      draft: {
        messageText: 'Album',
        content: {
          files: [
            { kind: 'photo', value: 'abc' },
            { kind: 'video', value: 'def' },
          ],
          silent: true,
        },
      },
      route: { thread: '4', reply: '5', quote: 'Hello' },
    };
    await s.ctl.execute('test', '-10', request);
    await s.ctl.execute('test', '-10', request);
    expect(s.calls).toHaveLength(1);
    expect(s.calls[0]).toMatchObject({
      method: 'sendMediaGroup',
      data: {
        chat_id: -10,
        message_thread_id: 4,
        reply_parameters: { message_id: 5, quote: 'Hello' },
        disable_notification: true,
      },
    });
    expect((await s.ctl.inspect('test', '-10')).recent.map((m) => m.id)).toEqual([102, 101]);
    expect((await s.ctl.inspect('test', '-20')).recent).toHaveLength(0);
    await s.run('deleteMessages', { ids: '101,102' });
    expect((await s.ctl.inspect('test', '-10')).recent).toHaveLength(0);
    await s.ctl.execute('test', '15', {
      action: 'send',
      requestId: 'album',
      draft: { messageText: 'Hi {first_name}', content: { effect: '12' } },
    });
    expect(s.calls.at(-1)?.data).toMatchObject({
      chat_id: 15,
      text: 'Hi Ada',
      message_effect_id: '12',
    });
  } finally {
    await s.close();
  }
});
test('Member, chat, topic, invite and message controls map to the intended Telegram methods', async () => {
  const s = await setup();
  try {
    await s.run('restrict', { user: '22', rights: 'send_photos,send_messages', minutes: '90' });
    expect(s.calls[0].data).toMatchObject({
      user_id: 22,
      permissions: { can_send_photos: true, can_send_polls: false },
      use_independent_chat_permissions: true,
    });
    expect(await s.run('createInvite', { approval: 'yes' })).toMatchObject({
      link: 'https://t.me/+abc',
    });
    expect(await s.run('createTopic', { title: 'News' })).toMatchObject({ topic: 55 });
    await s.run('rename', { title: 'New name' });
    await s.run('pin', { message: '78' }, '-20');
    await s.run('editText', {
      message: '78',
      text: 'Updated',
      buttons: '[{"text":"Open","url":"https://example.com"}]',
    });
    await s.run('subscription', { stars: '12' }, '-20');
    expect(s.calls.map((c) => c.method)).toEqual([
      'restrictChatMember',
      'createChatInviteLink',
      'createForumTopic',
      'setChatTitle',
      'pinChatMessage',
      'editMessageText',
      'createChatSubscriptionInviteLink',
    ]);
    expect(s.calls[5].data.reply_markup).toEqual({
      inline_keyboard: [[{ text: 'Open', url: 'https://example.com' }]],
    });
  } finally {
    await s.close();
  }
});
test('Scheduled chat posts use frozen content and recheck approval before dispatch', async () => {
  const s = await setup();
  try {
    const plan = {
      action: 'send',
      requestId: 'tomorrow',
      at: new Date(Date.now() + 600000).toISOString(),
      draft: { content: { extra: { kind: 'poll', question: 'Tea?', options: ['Yes', 'No'] } } },
    };
    for (const target of ['-10', '-10', '-20']) await s.ctl.execute('test', target, plan);
    expect(await s.db.scheduledPost.count()).toBe(2);
    await s.db.chatConnection.updateMany({ where: { chatId: '-20' }, data: { isActive: 0 } });
    await s.db.scheduledPost.updateMany({ data: { scheduledAt: new Date(0).toISOString() } });
    await s.scheduler['dispatchDue']();
    expect(s.calls.map((c) => c.method)).toEqual(['sendPoll']);
    expect(s.calls[0].data.chat_id).toBe(-10);
    expect(await s.db.scheduledPost.count({ where: { status: 'failed' } })).toBe(1);
  } finally {
    await s.close();
  }
});
test('Every Telegram action, field and permission has a label in each catalog', async () => {
  for (const lang of ['en', 'tr', 'de', 'ru']) {
    const { tg } = await Bun.file(
      import.meta.dir + '/../../client/src/i18n/locales/' + lang + '.json',
    ).json();
    for (const [name, spec] of Object.entries(actions)) {
      expect(tg[name]).toBeTruthy();
      for (const key of spec.fields) expect(tg.field[key]).toBeTruthy();
    }
    for (const k of [...permissions, ...adminRights(true), ...adminRights(false)])
      expect(tg.right[k]).toBeTruthy();
  }
});
test('Only a delivered support reply clears the unanswered thread', async () => {
  const s = await setup();
  try {
    await s.support.createMessage({
      botId: 'test',
      telegramId: 15,
      userMessageId: 42,
      direction: 'in',
      messageText: 'Hi',
    });
    const payload = {
      requestId: 'support',
      action: 'send',
      support: true,
      draft: { messageText: 'Reply' },
      route: { reply: '42' },
    };
    expect((await s.support.listThreads('test'))[0].unanswered_count).toBe(1);
    await s.ctl.execute('test', '15', payload);
    await s.ctl.execute('test', '15', payload);
    expect((await s.support.listThreads('test'))[0].unanswered_count).toBe(0);
    expect((await s.support.listMessages('test', 3, 15)).length).toBe(2);
  } finally {
    await s.close();
  }
});
