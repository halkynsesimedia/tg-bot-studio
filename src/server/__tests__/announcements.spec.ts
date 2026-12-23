import { expect, test } from 'bun:test';
import { Bot, InputFile } from 'grammy';
import { studioDb } from './helpers/studio-db';
import { UploadsService } from '../uploads/uploads.service';
import { BroadcastService } from '../modules/broadcast/broadcast.service';
import { BroadcastModel } from '../modules/broadcast/broadcast.model';
import { audienceBucket } from '../modules/broadcast/broadcast-ab.util';
import { parseAnnouncement, storedContent } from '../modules/broadcast/admission';
import { markupFor, dispatch } from '../modules/broadcast/dispatch';
import { contentSchema, keyboardSchema } from '../modules/broadcast/announcement';

function fake() {
  const calls: { method: string; body: Record<string, unknown> }[] = [];
  const bot = new Bot('123:offline');
  bot.api.config.use(async (_prev, method, payload) => {
    calls.push({ method, body: payload as Record<string, unknown> });
    const result = { message_id: calls.length, chat: { id: 11 }, animation: { file_id: 'cached' } };
    return { ok: true, result: method === 'sendMediaGroup' ? [result, result] : result } as never;
  });
  return { bot, calls };
}
async function setup() {
  const state = await studioDb();
  await state.bot();
  await state.bot('other');
  const { bot, calls } = fake();
  const model = new BroadcastModel(state.db, { emit: () => {} } as never);
  const uploads = new UploadsService(state.db);
  const service = new BroadcastService(
    model,
    {
      getModule: async () => ({
        configJson: JSON.stringify({ trackClicks: true, publicBaseUrl: 'https://studio.example' }),
      }),
    } as never,
    { getBot: () => bot } as never,
    uploads,
  );
  const add = async (n: number) =>
    state.db.botUser.create({
      data: { botId: 'test', telegramId: BigInt(n), firstName: 'Ada & Sam' },
    });
  async function until(id: string) {
    for (let tries = 0; tries < 200; tries++) {
      const row = await service.findOne('test', id);
      if (row.status === 'done') return row;
      await Bun.sleep(10);
    }
    throw Error('queue stalled');
  }
  return {
    state,
    calls,
    service,
    model,
    uploads,
    add,
    until,
    close: async () => {
      await service.onApplicationShutdown();
      await state.close();
    },
  };
}

test('scheduled GIF snapshots files and recipients, resolves a duplicate review and reuses Telegram uploads', async () => {
  const { service, model, calls, uploads, add, until, close } = await setup();
  try {
    await add(11);
    await add(12);
    const { reviewId } = await service.review('test', {});
    const file = await uploads.create({ size: 3, mime: 'image/gif', fileName: 'a.gif' });
    await uploads.acceptChunk(
      file.id,
      0,
      (async function* () {
        yield Buffer.from('GIF');
      })(),
    );
    const scheduledAt = new Date(Date.now() + 3600000).toISOString();
    const data = {
      reviewId,
      scheduledAt,
      messageText: 'Hello {first_name}',
      content: {
        files: [{ kind: 'animation', uploadId: file.id }],
        spoiler: true,
        above: true,
        protect: true,
        silent: true,
      },
      buttons: [
        [
          { text: 'Open', url: 'https://example.org' },
          { text: 'Copy', copy_text: { text: 'promo' } },
        ],
      ],
    };
    const row = await service.create('test', data);
    if (Array.isArray(row)) throw Error();
    expect(row.status).toBe('scheduled');
    expect((await uploads.get(file.id)).retained).toBe(true);
    await add(13);
    expect(await service.create('test', data)).toMatchObject({ id: row.id });
    await expect(
      service.create('test', { ...data, content: { ...data.content, silent: false } }),
    ).rejects.toThrow();
    await model.sweepInterrupted();
    await service.startDue();
    expect(calls).toHaveLength(0);
    await Promise.all([
      service.startDue(new Date(scheduledAt)),
      service.startDue(new Date(scheduledAt)),
    ]);
    expect((await until(row.id)).success_count).toBe(2);
    expect(calls.map((c) => c.method)).toEqual(['sendAnimation', 'sendAnimation']);
    expect(calls[0].body.animation).toBeInstanceOf(InputFile);
    expect(calls[1].body.animation).toBe('cached');
    expect(calls[0].body).toMatchObject({
      caption: 'Hello Ada &amp; Sam',
      disable_notification: true,
      protect_content: true,
      show_caption_above_media: true,
      has_spoiler: true,
    });
    const keyboard = calls[0].body.reply_markup as {
      inline_keyboard: { url?: string; copy_text?: { text: string } }[][];
    };
    expect(keyboard.inline_keyboard[0][0].url).toStartWith('https://studio.example/api/go/');
    expect(keyboard.inline_keyboard[0][1].copy_text?.text).toBe('promo');
  } finally {
    await close();
  }
});
test('scheduled cancellation and missing or foreign assets never send, media-only winner keeps the frozen file ID', async () => {
  const { state, service, add, calls, until, close } = await setup();
  try {
    const member = (bucket: number) =>
      Array.from({ length: 2000 }, (_, i) => i + 1).find((id) => audienceBucket(id) === bucket)!;
    for (const i of [0, 1, 99]) await add(member(i));
    const asset = await state.db.mediaAsset.create({
      data: { botId: 'test', kind: 'video', name: 'clip', source: 'file_id', value: 'clip-id' },
    });
    const content = { files: [{ assetId: asset.id, kind: 'video' }] };
    await expect(service.create('other', { content })).rejects.toThrow();
    await expect(
      service.create('test', { content, scheduledAt: '2000-01-01T00:00:00Z' }),
    ).rejects.toThrow();
    const scheduledAt = new Date(Date.now() + 3600000).toISOString();
    const cancelled = await service.create('test', { content, scheduledAt });
    if (Array.isArray(cancelled)) throw Error();
    await service.cancel('test', cancelled.id);
    const group = await service.create('test', {
      scheduledAt,
      variants: [{ content }, { messageText: 'B' }],
    });
    if (!Array.isArray(group)) throw Error();
    await state.db.mediaAsset.delete({ where: { id: asset.id } });
    await service.startDue(new Date(scheduledAt));
    for (const row of group) await until(row.id);
    const { rollout } = await service.chooseWinner('test', group[0].experimentId!, group[0].id);
    await until(rollout.id);
    expect(calls.map((c) => c.method)).toEqual(['sendVideo', 'sendMessage', 'sendVideo']);
    expect(calls[2].body.video).toBe('clip-id');
    expect(new Set(calls.map((c) => c.body.chat_id)).size).toBe(3);
  } finally {
    await close();
  }
});
test('structured Telegram messages, keyboards and formatting pass the intended arguments', async () => {
  const { bot, calls } = fake();
  const user = {
    telegram_id: 12,
    username: null,
    first_name: 'A_B',
    last_name: null,
    language_code: null,
  };
  async function send(content: unknown, messageText = '', buttons: unknown = []) {
    const c = storedContent(parseAnnouncement({ content, messageText, buttons }));
    const markup = await markupFor(c, keyboardSchema.parse(buttons));
    await dispatch(
      bot,
      user,
      messageText,
      c,
      c.files.map((f) => ({ kind: f.kind, input: 'value' in f ? f.value : '' })),
      markup,
    );
    return calls.at(-1)!;
  }
  const geo = { latitude: 39, longitude: 32 };
  for (const [method, extra] of Object.entries({
    sendDice: { kind: 'dice', emoji: '🎲' },
    sendLocation: { kind: 'location', ...geo },
    sendVenue: { kind: 'venue', ...geo, title: 'Hall', address: 'Street' },
    sendContact: { kind: 'contact', phone: '123', name: 'Ada' },
    copyMessage: { kind: 'copy', source: '@team', messageId: 42 },
    forwardMessage: { kind: 'forward', source: '@team', messageId: 42 },
    sendGame: { kind: 'game', game: 'mygame' },
    sendWidget: { kind: 'widget', html: '<h1>Hello</h1>' },
    sendSharedWidget: { kind: 'sharedWidget', widgetId: '123' },
  })) {
    expect((await send({ extra })).method).toBe(method);
  }
  const poll = await send({
    extra: {
      kind: 'poll',
      question: 'Pick',
      options: ['A', 'B'],
      correct: [1],
      duration: 60,
      shuffle: true,
    },
  });
  expect(poll.body).toMatchObject({
    type: 'quiz',
    correct_option_ids: [1],
    open_period: 60,
    shuffle_options: true,
  });
  expect((await send({ format: 'richHTML' }, '<b>Hi</b>')).method).toBe('sendRichMessage');
  expect(
    (
      await send(
        { format: 'MarkdownV2', preview: 'off', keyboard: 'custom', keys: [['Yes', 'No']] },
        '{first_name}',
      )
    ).body,
  ).toMatchObject({
    text: 'A\\_B',
    link_preview_options: { is_disabled: true },
    reply_markup: { keyboard: [[{ text: 'Yes' }, { text: 'No' }]], resize_keyboard: true },
  });
  const files = [
    { kind: 'photo', value: 'photo' },
    { kind: 'video', value: 'clip' },
  ];
  expect((await send({ files }, 'Hello')).method).toBe('sendMediaGroup');
  expect((await send({ files, stars: 25 })).body.star_count).toBe(25);
  expect(
    (
      await send({ format: 'plain' }, 'Hi', [
        { text: 'Start', callback_data: 'demo' },
        { text: 'App', web_app: { url: 'https://demo.example' } },
      ])
    ).body.reply_markup,
  ).toMatchObject({
    inline_keyboard: [
      [{ text: 'Start', callback_data: 'demo' }],
      [{ text: 'App', web_app: { url: 'https://demo.example' } }],
    ],
  });
  expect(contentSchema.safeParse({ allow_paid_broadcast: true }).success).toBe(false);
});
test('admission rejects unsupported combinations before a queue can start', () => {
  const file = (kind: string) => ({ kind, value: 'file' });
  for (const data of [
    {},
    { content: { files: [file('photo'), file('audio')] } },
    {
      content: { files: [file('photo'), file('video')] },
      buttons: [{ text: 'Open', url: 'https://example.org' }],
    },
    { messageText: 'caption', content: { files: [file('sticker')] } },
    { messageText: 'x'.repeat(1025), content: { files: [file('photo')] } },
    { messageText: 'hi', buttons: [{ text: 'Test', callback_data: '🚀'.repeat(17) }] },
    {
      messageText: 'hi',
      buttons: [{ text: 'Test', url: 'https://example.org', callback_data: 'demo' }],
    },
    {
      content: {
        extra: { kind: 'poll', question: 'question', options: ['one', 'two'], correct: [2] },
      },
    },
    { content: { files: [file('audio')], stars: 20 } },
    { content: { extra: { kind: 'forward', source: '1234', messageId: 1 } } },
  ])
    expect(() => parseAnnouncement(data)).toThrow();
});
