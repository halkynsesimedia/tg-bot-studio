import { afterEach, beforeEach, expect, test } from 'bun:test';
import type { Update } from 'grammy/types';
import { AdminGateService } from '../bot-engine/admin-gate.service';
import { BotI18nService } from '../bot-engine/bot-i18n.service';
import { ChatSettingsService } from '../bot-engine/chat-settings.service';
import { CommandAccessService } from '../bot-engine/command-access.service';
import { ModuleHandlerRegistry } from '../bot-engine/module-handler-registry';
import { RestrictionsService } from '../bot-engine/restrictions.service';
import { GroupModerationRuntime } from '../modules/group-moderation/group-moderation.runtime';
import { GroupToolsRuntime } from '../modules/group-tools/group-tools.runtime';
import { createFakeBot } from './helpers/fake-bot';
import { studioDb } from './helpers/studio-db';

const botId = 'test';
const chat = { id: -1001234567890, type: 'supergroup', title: 'Club' } as const;
const user = (id: number) => ({ id, is_bot: false, first_name: 'User' });
const admin = user(123),
  limited = user(124),
  member = user(6000000123);
let fixture: Awaited<ReturnType<typeof studioDb>>;
let telegram: ReturnType<typeof createFakeBot>;
let seq = 10;
beforeEach(async () => {
  fixture = await studioDb();
  await fixture.bot();
  const { db } = fixture;
  const gate = new AdminGateService(),
    service = new ChatSettingsService(db, {} as never);
  const i18n = new BotI18nService(db);
  const registry = new ModuleHandlerRegistry();
  const log = { emit: () => undefined } as never;
  new GroupModerationRuntime(db, gate, new RestrictionsService(), log, i18n, service, registry);
  new GroupToolsRuntime(
    gate,
    log,
    i18n,
    service,
    new CommandAccessService(service, gate),
    registry,
  );
  telegram = createFakeBot();
  telegram.bot.api.config.use(async (prev, method, payload, signal) => {
    if (method === 'getChatAdministrators')
      return {
        ok: true,
        result: [admin, limited].map((user) => ({
          user,
          status: 'administrator',
          can_restrict_members: user.id === admin.id,
        })) as never,
      };
    if (method === 'getChatMember')
      return { ok: true, result: { user: member, status: 'member' } as never };
    return prev(method, payload, signal);
  });
  for (const key of ['group-moderation', 'group-tools']) {
    await service.setOverride(botId, chat.id, key, { enabled: true });
    await registry.get(key)!.register({ botId, bot: telegram.bot, config: {} });
  }
});
afterEach(async () => fixture.close());

async function send(text: string, target?: typeof member, from = admin) {
  telegram.calls.length = 0;
  const update = {
    update_id: ++seq,
    message: {
      date: 1,
      message_id: seq,
      chat,
      from,
      text,
      entities: [{ type: 'bot_command', offset: 0, length: text.split(' ')[0].length }],
      reply_to_message: target
        ? { date: 1, message_id: 1, chat, from: target, text: 'test' }
        : undefined,
    },
  };
  await telegram.bot.handleUpdate(update as Update);
  return telegram.calls.filter((c) => c.method !== 'sendMessage');
}
test('reply and numeric id target the correct member for /ban and /unban', async () => {
  for (const [name, method, flags] of [
    ['/ban', 'banChatMember', { until_date: 0 }],
    ['/unban', 'unbanChatMember', { only_if_banned: true }],
  ] as const) {
    const expected = [{ method, payload: { chat_id: chat.id, user_id: member.id, ...flags } }];
    expect(await send(name, member)).toEqual(expected);
    expect(await send(name + ' ' + member.id)).toEqual(expected);
  }
});
test('mute prevents posting and unmute removes the personal override', async () => {
  for (const command of ['/mute', '/unmute']) {
    const result = await send(command, member);
    expect(result).toHaveLength(1);
    expect(result[0]).toMatchObject({
      method: 'restrictChatMember',
      payload: { chat_id: chat.id, user_id: member.id },
    });
    const permissions = result[0].payload.permissions as Record<string, boolean>;
    expect(permissions.can_send_messages).toBe(command === '/unmute');
    expect(Object.values(permissions).every((v) => v === (command === '/unmute'))).toBe(true);
    expect(await send(command + ' ' + member.id)).toEqual(result);
  }
});
test('no manual restriction without a target or the right to restrict members', async () => {
  for (const cmd of ['/ban', '/unban', '/mute', '/unmute']) {
    expect(await send(cmd)).toEqual([]);
    expect(await send(cmd, member, limited)).toEqual([]);
    expect(await send(cmd, member, user(333))).toEqual([]);
  }
  expect(await send('/ban', admin)).toEqual([]);
  expect(await send('/mute', limited)).toEqual([]);
});
test('/id on a reply shows the author, /id alone shows the group', async () => {
  await send('/id', member);
  expect(telegram.calls[0].payload.text).toContain(String(member.id));
  await send('/id');
  expect(telegram.calls[0].payload.text).toContain(String(chat.id));
});
