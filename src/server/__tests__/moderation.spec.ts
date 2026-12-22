import { afterEach, beforeEach, expect, test } from 'bun:test';
import type { Message, Update } from 'grammy/types';
import { AdminGateService } from '../bot-engine/admin-gate.service';
import { ChatSettingsService } from '../bot-engine/chat-settings.service';
import { runtimeOrder } from '../bot-engine/module-registry';
import { LocksRuntime } from '../modules/locks/locks.runtime';
import { ModuleHandlerRegistry } from '../bot-engine/module-handler-registry';
import { RestrictionsService } from '../bot-engine/restrictions.service';
import { ChatSettingsController } from '../bots/chat-settings.controller';
import { ModerationRuntime } from '../modules/moderation/moderation.runtime';
import { createFakeBot } from './helpers/fake-bot';
import { studioDb } from './helpers/studio-db';

const botId = 'test';
const chat = { id: -1001234567890, type: 'supergroup', title: 'Test' } as const;
const user = { id: 6000000123, is_bot: false, first_name: 'Member' };
let fixture: Awaited<ReturnType<typeof studioDb>>;
let telegram: ReturnType<typeof createFakeBot>;
let settings: ChatSettingsController;
let passed: number[];
let admin: AdminGateService;
let seq = 0;
let bans: number[];
let logs: string[];

beforeEach(async () => {
  fixture = await studioDb();
  await fixture.bot();
  const service = new ChatSettingsService(fixture.db, {} as never);
  settings = new ChatSettingsController(fixture.db, service);
  telegram = createFakeBot();
  admin = new AdminGateService();
  bans = [];
  logs = [];
  const log = { emit: ({ text }: { text: string }) => logs.push(text) } as never;
  const registry = new ModuleHandlerRegistry();
  const restrictions = new RestrictionsService();
  const i18n = { getChatLanguage: async () => 'tr', t: () => 'warning' } as never;
  new ModerationRuntime(
    { blockUser: async (_: string, from: { id: number }) => bans.push(from.id) } as never,
    fixture.db,
    admin,
    restrictions,
    log,
    i18n,
    service,
    registry,
  );
  new LocksRuntime(fixture.db, admin, restrictions, log, i18n, service, registry);
  passed = [];
  const modules = ['autoresponder', 'locks', 'moderation'].map((moduleKey) => ({ moduleKey }));
  for (const { moduleKey } of runtimeOrder(modules)) {
    if (moduleKey === 'autoresponder') {
      telegram.bot.use(async (ctx, next) => {
        passed.push(ctx.update.update_id);
        await next();
      });
    } else {
      await registry.get(moduleKey)!.register({ botId, bot: telegram.bot, config: {} });
    }
  }
});
afterEach(async () => fixture.close());

function save(config: Record<string, unknown>) {
  return settings.save(botId, String(chat.id), 'moderation', config);
}
async function send(fields: Partial<Message>, edited = false) {
  const id = ++seq;
  const message = { chat, from: user, message_id: id, date: 1, ...fields };
  await telegram.bot.handleUpdate({
    update_id: id,
    [edited ? 'edited_message' : 'message']: message,
  } as Update);
  return id;
}
function deleted() {
  return telegram.calls
    .filter((c) => c.method === 'deleteMessage')
    .map((c) => c.payload.message_id);
}

test('saves the editor fields, invalidates cached settings and respects deletion independently of warnings', async () => {
  const clean = await send({ text: 'reklam' });
  const config = {
    blockedWords: ['reklam'],
    blocklistDelete: true,
    blocklistMode: 'nothing',
    floodMode: 'tmute',
    blocklistDurationSeconds: 0,
    floodDurationSeconds: 600,
    autoBanAfterStrikes: 0,
  };
  await save(config);
  const hit = await send({ text: 'Reklam!' });
  expect(deleted()).toEqual([hit]);
  expect(await fixture.db.chatWarn.count()).toBe(0);
  await save({ ...config, blocklistMode: 'warn', blocklistDelete: false });
  await send({ caption: 'reklam' });
  expect(deleted()).toEqual([hit]);
  expect(await fixture.db.chatWarn.count()).toBe(1);
  expect(passed).toEqual([clean]);
  await expect(save({ unknown: true })).rejects.toThrow('Unknown override');
});

test('filters Telegram links and edited captions without counting edits as flood messages', async () => {
  await save({ blockLinks: true, floodMessageLimit: 1, floodWindowSeconds: 60 });
  const links = [
    await send({
      text: 'burada',
      entities: [{ type: 'text_link', offset: 0, length: 6, url: 'https://example.org' }],
    }),
    await send(
      { caption: 'example.org', caption_entities: [{ type: 'url', offset: 0, length: 11 }] },
      true,
    ),
    await send({ text: 'HTTPS://example.org' }),
  ];
  const edit = await send({ text: 'normal' }, true);
  const first = await send({ text: 'normal' });
  const flood = await send({ text: 'repeat' });
  expect(deleted()).toEqual([...links, flood]);
  expect(passed).toEqual([edit, first]);
  expect(telegram.calls.filter((c) => c.method === 'restrictChatMember')).toHaveLength(1);
});

test('skips admins, approved users, unrelated chats, DMs and disabled settings', async () => {
  await save({ blockedWords: ['spam'] });
  admin.isAdmin = async (_, __, id) => id === 11;
  await fixture.db.chatApproval.create({
    data: {
      botId,
      chatId: String(chat.id),
      telegramId: user.id,
      approvedAt: new Date().toISOString(),
    },
  });
  const from = { ...user, id: 12 };
  await send({ text: 'spam', from: { ...user, id: 11 } });
  await send({ text: 'spam' });
  await send({ text: 'spam', from, chat: { ...chat, id: -7 } });
  await send({ text: 'spam', from, chat: { type: 'private', id: 12, first_name: 'User' } });
  const hit = await send({ text: 'spam', from });
  await save({ blockedWords: ['spam'], enabled: false });
  await send({ text: 'spam', from });
  expect(passed).toHaveLength(5);
  expect(deleted()).toEqual([hit]);
});

test('locks consume a violation once before the blocklist and automatic replies', async () => {
  await settings.save(botId, String(chat.id), 'locks', { lockedTypes: ['url'] });
  await save({ blockLinks: true, blocklistMode: 'warn' });
  const hit = await send({ text: 'https://example.com' });
  expect(deleted()).toEqual([hit]);
  expect(passed).toEqual([]);
  expect(await fixture.db.chatWarn.count()).toBe(0);
  expect(logs).toHaveLength(1);
  expect(logs[0]).toContain('Lock hit');
});

test('requires opt-in for bot-wide strike escalation and preserves entry overrides', async () => {
  const config = { blockedWords: ['spam', 'offer {tmute 2h}'], autoBanAfterStrikes: 2 };
  await save(config);
  for (let i = 0; i < 3; i++) await send({ text: 'spam' });
  expect(bans).toEqual([]);
  expect(await fixture.db.chatWarn.count()).toBe(0);
  await save({ ...config, autoBanEnabled: true });
  await send({ text: 'spam' });
  await send({ text: 'offer' });
  expect(bans).toEqual([]);
  expect(telegram.calls.some((c) => c.method === 'restrictChatMember')).toBe(true);
  await send({ text: 'spam' });
  expect(bans).toEqual([user.id]);
  expect(telegram.calls.filter((c) => c.method === 'banChatMember')).toHaveLength(1);
});

test('reports deletion errors without forwarding a rejected message', async () => {
  await save({ blockedWords: ['spam'] });
  telegram.bot.api.config.use(async (prev, method, payload, signal) =>
    method === 'deleteMessage'
      ? ({ ok: false, error_code: 403, description: 'Denied' } as never)
      : prev(method, payload, signal),
  );
  await send({ text: 'spam' });
  expect(logs.some((text) => text.includes('403'))).toBe(true);
  expect(passed).toEqual([]);
});

test('rechecks a previously clean message on edit and deletes the original message ID', async () => {
  await save({ blockedWords: ['/free +crypto/i'] });
  const id = await send({ text: 'merhaba' });
  await send({ text: 'FREE  Crypto', message_id: id }, true);
  expect(passed).toEqual([id]);
  expect(deleted()).toEqual([id]);
  expect(telegram.calls.find((call) => call.method === 'deleteMessage')?.payload.chat_id).toBe(
    chat.id,
  );
});

test('never sends a temporary ban or mute with a duration Telegram treats as permanent', async () => {
  await save({ blockedWords: ['offer {tmute 5s}', 'spam {tban 400d}'] });
  await send({ text: 'offer' });
  await send({ text: 'spam' });
  expect(deleted()).toHaveLength(2);
  expect(
    telegram.calls.filter((call) =>
      ['restrictChatMember', 'banChatMember', 'sendMessage'].includes(call.method),
    ),
  ).toHaveLength(0);
});

test('rejects unsafe durations at save time and still accepts defaults and valid timed actions', async () => {
  for (const value of [-1, 5, 30, 0.5, 400 * 86400]) {
    await expect(save({ floodDurationSeconds: value })).rejects.toThrow('60 seconds');
  }
  await save({
    blockedWords: ['spam'],
    blocklistMode: 'tmute',
    blocklistDurationSeconds: 60,
    floodDurationSeconds: 0,
  });
  const start = Math.floor(Date.now() / 1000);
  await send({ text: 'spam' });
  const restriction = telegram.calls.find((c) => c.method === 'restrictChatMember');
  expect(Number(restriction?.payload.until_date)).toBeGreaterThanOrEqual(start + 60);
});

test('deletes externally forwarded files only and keeps local, unknown and automatic posts', async () => {
  await save({ deleteForwardedFiles: true, blocklistDelete: false, blocklistMode: 'ban' });
  const document = { file_id: 'abc', file_unique_id: 'xyz' };
  const external = { type: 'chat', date: 1, sender_chat: { ...chat, id: -10066 } } as const;
  const unknown = { type: 'user', date: 1, sender_user: user } as const;
  await send({ document });
  await send({ document, forward_origin: unknown });
  await send({ document, forward_origin: { ...external, sender_chat: chat } });
  await send({ text: 'plain text', forward_origin: external });
  await send({ document, forward_origin: external, is_automatic_forward: true });
  await send({ document, forward_origin: external, chat: { ...chat, id: -10077 } });
  const hit = await send({ document, forward_origin: external });
  const media = await send({
    photo: [{ ...document, width: 5, height: 5 }],
    forward_origin: external,
  });
  expect(deleted()).toEqual([hit, media]);
  await save({ deleteUnknownForwardedFiles: true });
  const hidden = await send({
    document,
    forward_origin: { type: 'hidden_user', date: 1, sender_user_name: 'Guest' },
  });
  const forwarded = await send({ document, forward_origin: unknown });
  expect(deleted()).toEqual([hit, media, hidden, forwarded]);
  expect(telegram.calls.some((c) => c.method === 'banChatMember')).toBe(false);
});

test('allowed domains require exact hosts or subdomains and do not excuse another URL', async () => {
  await save({ blockLinks: true, allowedDomains: ['Example.ORG'] });
  await send({ text: 'https://example.org/test' });
  await send({ text: 'https://news.example.org/page' });
  const bad = await send({ text: 'https://example.org.evil.test' });
  const other = await send({ text: 'https://notexample.org' });
  const mixed = await send({ text: 'https://example.org https://other.org' });
  const masked = await send(
    {
      caption: 'link',
      caption_entities: [
        { type: 'text_link', url: 'https://example.org@other.org', offset: 0, length: 4 },
      ],
    },
    true,
  );
  expect(deleted()).toEqual([bad, other, mixed, masked]);
  await expect(save({ allowedDomains: ['https://example.org/path'] })).rejects.toThrow();
});

test('the picker keeps command-only penalties for selected locks and discards removed ones', async () => {
  const id = String(chat.id);
  await fixture.db.chatModuleSetting.create({
    data: {
      botId,
      chatId: id,
      moduleKey: 'locks',
      configJson: JSON.stringify({
        lockedTypes: ['gif', 'document'],
        lockRules: { gif: { action: 'mute' }, document: { action: 'ban' } },
      }),
    },
  });
  await settings.save(botId, id, 'locks', {
    lockedTypes: [' GIF ', 'gif', 'url'],
    allowlist: ['command:/id'],
    lockWarns: false,
  });
  const expected = {
    lockedTypes: ['gif', 'url'],
    allowlist: ['command:/id'],
    lockWarns: false,
    lockRules: { gif: { action: 'mute' } },
  };
  expect((await settings.read(botId, id, 'locks')).override).toEqual(expected);
  await settings.save(botId, id, 'locks', { enabled: false });
  expect((await settings.read(botId, id, 'locks')).override).toEqual({
    ...expected,
    enabled: false,
  });
  for (const invalid of [
    { lockRules: { url: { action: 'ban' } } },
    { lockedTypes: 'all' },
    { allowlist: [3] },
    { lockWarns: 'false' },
  ]) {
    await expect(settings.save(botId, id, 'locks', invalid)).rejects.toThrow();
  }
  await settings.save(botId, id, 'locks', { lockedTypes: [] });
  expect((await settings.read(botId, id, 'locks')).override.lockRules).toEqual({});
});

test('saved sharing permissions delete selected types, honor exceptions and stop after clearing', async () => {
  const id = String(chat.id);
  await settings.save(botId, id, 'locks', {
    lockedTypes: ['command', 'document'],
    allowlist: ['command:/id'],
  });
  const ok = await send({ text: '/id', entities: [{ type: 'bot_command', offset: 0, length: 3 }] });
  const blocked = await send({ text: '/other' });
  const pdf = { document: { file_id: 'pdf', file_unique_id: 'file', file_name: 'report.pdf' } };
  const doc = await send(pdf);
  await settings.save(botId, id, 'locks', { lockedTypes: [] });
  const allowed = await send(pdf);
  expect(deleted()).toEqual([blocked, doc]);
  expect(passed).toEqual([ok, allowed]);
});
