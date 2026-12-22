import { GrammyError } from 'grammy';
import { afterEach, beforeEach, expect, test } from 'bun:test';
import type { ChatPermissions } from 'grammy/types';
import { ChatSettingsController } from '../bots/chat-settings.controller';
import { ChatSettingsService } from '../bot-engine/chat-settings.service';
import { NightModeService } from '../modules/night-mode/night-mode.service';
import { nightDefaults, inNightWindow } from '../modules/night-mode/schedule';
import { studioDb } from './helpers/studio-db';

const botId = 'test',
  group = '-1001',
  second = '-1002',
  moduleKey = 'night-mode';
const start = new Date('2026-12-20T21:00:00Z');
const end = new Date('2026-12-21T04:00:00Z');
let fixture: Awaited<ReturnType<typeof studioDb>>;
let settings: ChatSettingsController;
let service: NightModeService;
const original = {
  can_send_messages: true,
  can_send_photos: true,
  can_send_documents: false,
  can_send_polls: false,
  can_react_to_messages: true,
  can_invite_users: true,
};
const rights = new Map<string, ChatPermissions>();
const writes: string[] = [];
let denied = '';
let rejected = false,
  loseResponse = false;
const pool = {
  getBot: () => ({
    api: {
      getChat: async (id: string) => ({
        id: Number(id),
        type: 'supergroup',
        permissions: rights.get(id),
      }),
      setChatPermissions: async (
        id: string,
        permissions: ChatPermissions,
        options: { use_independent_chat_permissions: boolean },
      ) => {
        if (denied === id || options.use_independent_chat_permissions !== true)
          throw new Error('denied');
        if (rejected)
          throw new GrammyError(
            'Rejected',
            { ok: false, error_code: 403, description: 'forbidden' },
            'setChatPermissions',
            {},
          );
        writes.push(id);
        rights.set(id, { ...permissions });
        if (loseResponse) throw new Error('network interruption');
        return true;
      },
    },
  }),
};
function restart() {
  return new NightModeService(fixture.db, pool as never);
}
function save(chatId: string, config: Record<string, unknown> = {}) {
  return settings.save(botId, chatId, moduleKey, config);
}
beforeEach(async () => {
  writes.length = 0;
  rejected = loseResponse = false;
  denied = '';
  rights.clear();
  fixture = await studioDb();
  await fixture.bot();
  const { db } = fixture;
  await db.bot.update({ where: { id: botId }, data: { isActive: 1 } });
  await db.botModule.create({ data: { botId, moduleKey, isEnabled: 1 } });
  for (const chatId of [group, second]) {
    await db.chatConnection.create({ data: { botId, chatId, title: chatId, type: 'supergroup' } });
    rights.set(chatId, { ...original });
  }
  settings = new ChatSettingsController(db, new ChatSettingsService(db, {} as never));
  service = restart();
});
afterEach(async () => fixture.close());

test('independent local hours include start and exclude end across midnight', async () => {
  await save(group);
  await save(second, { startTime: '23:30', endTime: '05:20', timeZone: 'UTC' });
  await service.tick(new Date(start.valueOf() - 1));
  expect(writes).toEqual([]);
  await Promise.all([service.tick(start), service.tick(start)]);
  expect(writes).toEqual([group]);
  expect(rights.get(group)).toMatchObject({
    can_send_messages: false,
    can_send_photos: false,
    can_react_to_messages: true,
    can_invite_users: true,
  });
  await service.tick(new Date('2026-12-20T23:30:00Z'));
  expect(writes).toEqual([group, second]);
  await restart().tick(end);
  expect(rights.get(group)).toMatchObject(original);
  expect(rights.get(second)?.can_send_messages).toBe(false);
  await service.tick(new Date('2026-12-21T05:20:00Z'));
  expect(rights.get(second)).toMatchObject(original);
  expect(writes).toEqual([group, second, group, second]);
  expect(await fixture.db.nightModeLock.count()).toBe(0);
});
test('both repeated local hours in a daylight saving transition are quiet', () => {
  const rule = {
    ...nightDefaults,
    startTime: '22:30',
    endTime: '03:00',
    timeZone: 'Europe/Berlin',
  };
  expect(inNightWindow(rule, new Date('2026-10-25T00:30:00Z'))).toBe(true);
  expect(inNightWindow(rule, new Date('2026-10-25T01:30:00Z'))).toBe(true);
  expect(inNightWindow(rule, new Date('2026-10-25T02:00:00Z'))).toBe(false);
});
test('rejects invalid schedules, channels, unknown or disabled groups', async () => {
  for (const value of [
    { startTime: '7:00' },
    { endTime: '25:00' },
    { endTime: '00:00' },
    { timeZone: 'Not/Real' },
    { enabled: 'false' },
  ])
    await expect(save(group, value)).rejects.toThrow();
  await expect(save('-99')).rejects.toThrow();
  await fixture.db.chatConnection.updateMany({
    where: { chatId: group },
    data: { type: 'channel' },
  });
  await fixture.db.chatConnection.updateMany({ where: { chatId: second }, data: { isActive: 0 } });
  await expect(save(group)).rejects.toThrow();
  await expect(save(second)).rejects.toThrow();
  expect(await fixture.db.chatModuleSetting.count()).toBe(0);
});
test('does not open previously read-only groups or overwrite manual reopening', async () => {
  rights.set(second, { can_send_messages: false });
  await save(group);
  await save(second);
  await service.tick(start);
  rights.set(group, { can_send_messages: true, can_send_photos: false });
  await service.tick(end);
  expect(writes).toEqual([group]);
  expect(rights.get(group)?.can_send_photos).toBe(false);
  expect(rights.get(second)?.can_send_messages).toBe(false);
});
test('revoking a schedule restores only sending permissions, not unrelated changes', async () => {
  await save(group);
  await service.tick(start);
  rights.get(group)!.can_invite_users = false;
  await settings.clear(botId, group, moduleKey);
  await service.tick(start);
  expect(rights.get(group)).toMatchObject({ ...original, can_invite_users: false });
});
test('module toggle, group toggle and allowed group setting are enforced', async () => {
  await save(group);
  await save(second);
  await fixture.db.botSetting.create({ data: { botId, key: 'allowed_group_id', value: group } });
  await service.tick(start);
  await save(group, { enabled: false });
  await service.tick(start);
  await save(group);
  await service.tick(start);
  await fixture.db.botModule.updateMany({ data: { isEnabled: 0 } });
  await service.tick(start);
  expect(writes).toEqual([group, group, group, group]);
  expect(rights.get(group)).toMatchObject(original);
});
test('failed close or restore retries independently and survives a restart', async () => {
  await save(group);
  await save(second);
  denied = group;
  await service.tick(start);
  expect(writes).toEqual([second]);
  denied = '';
  await restart().tick(start);
  expect(writes).toEqual([second, group]);
  denied = group;
  await service.tick(end);
  expect(rights.get(second)).toMatchObject(original);
  expect(await fixture.db.nightModeLock.count()).toBe(1);
  denied = '';
  await restart().tick(end);
  expect(rights.get(group)).toMatchObject(original);
});
test('restores before disconnect and aborts a disconnect on failed restoration', async () => {
  await save(group);
  await service.tick(start);
  let disconnected = false;
  const change = async () => {
    disconnected = true;
  };
  denied = group;
  await expect(service.beforeDisconnect(botId, group, change)).rejects.toThrow();
  expect(disconnected).toBe(false);
  denied = '';
  await service.beforeDisconnect(botId, group, change);
  expect(disconnected).toBe(true);
  expect(rights.get(group)).toMatchObject(original);
});

test('a definitive rejection never authorizes opening a later manual lock', async () => {
  await save(group);
  rejected = true;
  await service.tick(start);
  expect(await fixture.db.nightModeLock.count()).toBe(0);
  rejected = false;
  rights.set(group, { can_send_messages: false });
  await restart().tick(end);
  expect(writes).toEqual([]);
});
test('a lost response after Telegram closes the group preserves recovery data', async () => {
  await save(group);
  loseResponse = true;
  await service.tick(start);
  expect(rights.get(group)?.can_send_messages).toBe(false);
  loseResponse = false;
  await restart().tick(start);
  await restart().tick(end);
  expect(writes).toEqual([group, group]);
  expect(rights.get(group)).toMatchObject(original);
});
