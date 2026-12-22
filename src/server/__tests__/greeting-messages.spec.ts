import { expect, test } from 'bun:test';
import { Bot } from 'grammy';
import { AdminGateService } from '../bot-engine/admin-gate.service';
import { ModuleHandlerRegistry } from '../bot-engine/module-handler-registry';
import { WelcomeRuntime } from '../modules/welcome/welcome.runtime';
import { UploadsService } from '../uploads/uploads.service';

const chatId = -1001122334455;
const album = [
  { kind: 'photo', assetId: 'cover' },
  { kind: 'video', value: 'clip' },
];
function setup(config: Record<string, unknown>) {
  const bot = new Bot('123:test');
  bot.botInfo = { id: 123, first_name: 'Helper', is_bot: true, username: 'helper_bot' } as never;
  const calls: { method: string; payload: Record<string, unknown> }[] = [];
  const settings = {
    getEffectiveConfig: async () => ({
      targetChats: [String(chatId)],
      welcomeEnabled: true,
      goodbyeEnabled: true,
      template: '',
      goodbyeText: '',
      ...config,
    }),
  };
  const db = {
    mediaAsset: {
      findFirst: async ({ where }: { where: { botId: string; id: string } }) =>
        where.botId === 'bot' && where.id === 'cover'
          ? { value: 'photoId', source: 'file_id' }
          : null,
    },
  };
  const runtime = new WelcomeRuntime(
    new AdminGateService(),
    settings as never,
    new ModuleHandlerRegistry(),
    new UploadsService(db as never),
    db as never,
  );
  bot.api.config.use(async (_prev, method, payload) => {
    calls.push({ method, payload: payload as Record<string, unknown> });
    const message_id = calls.length * 10;
    return {
      ok: true,
      result: (method === 'sendMediaGroup'
        ? [{ message_id }, { message_id: message_id + 1 }]
        : { message_id }) as never,
    };
  });
  runtime.register({ bot, botId: 'bot', config: {} });
  async function event(id: number, leave = false) {
    const member = { id, is_bot: false, first_name: 'A&B.{user_id}' };
    await bot.handleUpdate({
      update_id: id,
      message: {
        message_id: id,
        date: 1,
        chat: { id: chatId, type: 'supergroup', title: '<Club>' },
        ...(leave ? { left_chat_member: member } : { new_chat_members: [member] }),
      },
    } as never);
  }
  return { event, calls };
}

test('welcome albums render once, use the configured topic and replace every previous item', async () => {
  const { event, calls } = setup({
    template: '{first_name} in {group_name}',
    cleanWelcome: true,
    welcomeMessage: {
      content: { files: album, silent: true, protect: true, spoiler: true },
      thread: 7,
      buttons: [],
    },
  });
  await event(42);
  await event(42);
  await event(43);
  expect(calls.map((c) => c.method)).toEqual([
    'sendMediaGroup',
    'sendMediaGroup',
    'deleteMessage',
    'deleteMessage',
  ]);
  expect(calls[0].payload).toMatchObject({
    chat_id: chatId,
    message_thread_id: 7,
    disable_notification: true,
    protect_content: true,
  });
  const items = calls[0].payload.media as Record<string, unknown>[];
  expect(items[0]).toMatchObject({
    media: 'photoId',
    caption: 'A&amp;B.{user_id} in &lt;Club&gt;',
    has_spoiler: true,
  });
  expect(items[1].media).toBe('clip');
  expect(calls.slice(2).map((c) => c.payload.message_id)).toEqual([10, 11]);
});

test('a quiz and a farewell can have independent keyboards and formatting', async () => {
  const { event, calls } = setup({
    welcomeMessage: {
      content: {
        files: [],
        extra: { kind: 'poll', question: 'Hi {first_name}', options: ['A', 'B'], correct: [1] },
      },
      buttons: [{ text: 'Rules', url: 'https://example.org' }],
    },
    goodbyeText: 'Bye {first_name}',
    goodbyeMessage: { content: { format: 'plain', files: [], keyboard: 'remove' }, buttons: [] },
  });
  await event(2);
  await event(2, true);
  expect(calls[0].payload).toMatchObject({
    type: 'quiz',
    question: 'Hi A&B.{user_id}',
    correct_option_ids: [1],
    reply_markup: { inline_keyboard: [[{ text: 'Rules', url: 'https://example.org' }]] },
  });
  expect(calls[1].payload).toMatchObject({
    text: 'Bye A&B.{user_id}',
    reply_markup: { remove_keyboard: true },
  });
});

const cases: [string, Record<string, unknown>][] = [
  ...['photo', 'video', 'voice', 'audio', 'sticker', 'animation', 'video_note', 'document'].map(
    (kind, i): [string, Record<string, unknown>] => [
      [
        'sendPhoto',
        'sendVideo',
        'sendVoice',
        'sendAudio',
        'sendSticker',
        'sendAnimation',
        'sendVideoNote',
        'sendDocument',
      ][i],
      { files: [{ kind, value: 'fileID' }] },
    ],
  ),
  [
    'sendLivePhoto',
    {
      files: [
        { kind: 'live_photo', assetId: 'cover' },
        { kind: 'photo', value: 'still' },
      ],
    },
  ],
  ['sendPaidMedia', { files: album, stars: 5 }],
  ['sendPoll', { extra: { kind: 'poll', question: 'Q', options: ['yes', 'no'] } }],
  ['sendLocation', { extra: { kind: 'location', latitude: 0, longitude: 0 } }],
  [
    'sendVenue',
    {
      extra: { kind: 'venue', latitude: 41, longitude: 29, title: '{group_name}', address: 'Test' },
    },
  ],
  ['sendContact', { extra: { kind: 'contact', name: '{bot_name}', phone: '12345' } }],
  ['sendDice', { extra: { kind: 'dice', emoji: '🎯' } }],
  ['sendGame', { extra: { kind: 'game', game: 'game_name' } }],
  ['copyMessage', { extra: { kind: 'copy', source: '@source', messageId: 3 } }],
  ['forwardMessage', { extra: { kind: 'forward', source: '@source', messageId: 3 } }],
  ['sendWidget', { extra: { kind: 'widget', html: '<p>Hi</p>' } }],
  ['sendSharedWidget', { extra: { kind: 'sharedWidget', widgetId: 'card' } }],
  ['sendRichMessage', { format: 'richHTML' }],
];
test.each(cases)('dispatches %s on departure', async (method, content) => {
  const { event, calls } = setup({
    goodbyeText: method === 'sendRichMessage' ? '<b>{first_name}</b>' : '',
    goodbyeMessage: {
      content: { files: [], ...content },
      buttons: [],
      live: method === 'sendLocation' ? 120 : undefined,
    },
  });
  await event(9, true);
  expect(calls.map((c) => c.method)).toEqual([method]);
  expect(calls[0].payload.chat_id).toBe(chatId);
  if (method === 'sendLocation') expect(calls[0].payload.live_period).toBe(120);
});

test('rejects private effects, incompatible keyboards and unavailable media before saving', async () => {
  const uploads = new UploadsService({ mediaAsset: { findFirst: async () => null } } as never);
  for (const welcomeMessage of [
    { content: { files: [], effect: '42' }, buttons: [] },
    { content: { files: [] }, buttons: [{ text: 'App', web_app: { url: 'https://example.org' } }] },
    { content: { files: album }, buttons: [{ text: 'Open', url: 'https://example.org' }] },
    { content: { files: album }, buttons: [] },
  ])
    await expect(
      uploads.claimConfigUploads({ template: 'Hi', welcomeMessage }, undefined, 'other'),
    ).rejects.toThrow();
});
