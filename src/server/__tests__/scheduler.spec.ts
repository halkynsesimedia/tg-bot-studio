import { MessageScoreModel } from '../modules/message-score/message-score.model';
import { MessageScoreService } from '../modules/message-score/message-score.service';
import { NightModeService } from '../modules/night-mode/night-mode.service';
import { attachChatApproval } from '../bot-engine/chat-approval';
import { ChatConnectionModel } from '../modules/connections/chat-connection.model';
import { ConnectionsService } from '../modules/connections/connections.service';
import { UploadsService } from '../uploads/uploads.service';
import { afterAll, beforeAll, expect, test } from 'bun:test';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { PrismaClient } from '@prisma/client';
import { PrismaLibSql } from '@prisma/adapter-libsql';
import type { InputFile } from 'grammy';
import type { PrismaService } from '../database/prisma.service';
import { SchedulerController } from '../modules/scheduler/scheduler.controller';
import { SchedulerModel } from '../modules/scheduler/scheduler.model';
import { SchedulerService } from '../modules/scheduler/scheduler.service';
import { createFakeBot } from './helpers/fake-bot';

let prisma: PrismaClient;
let dbDir: string;
const due = new Date(0).toISOString();
const files = [
  { fileName: 'Sınav.pdf', data: 'data:application/pdf;base64,JVBERg==' },
  { fileName: 'Cevap.xlsx', data: 'UEs=' },
];

beforeAll(async () => {
  dbDir = mkdtempSync(join(tmpdir(), 'studio-scheduler-'));
  const dbPath = join(dbDir, 'scheduler.sqlite');
  prisma = new PrismaClient({
    adapter: new PrismaLibSql({ url: `file:${dbPath.replace(/\\/g, '/')}` }),
  });
  await prisma.$connect();
  execFileSync('bun', ['x', 'prisma', 'migrate', 'deploy'], {
    cwd: resolve(__dirname, '../../..'),
    env: { ...process.env, DB_PATH: dbPath },
    stdio: 'ignore',
  });
}, 30_000);

afterAll(async () => {
  await prisma?.$disconnect();
  if (!dbDir) return;
  try {
    rmSync(dbDir, { recursive: true, force: true, maxRetries: 3 });
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    // Windows can temporarily retain an SQLite file handle after disconnect.
    if (process.platform !== 'win32' || (code !== 'EBUSY' && code !== 'EPERM')) throw error;
  }
});

async function setup(name: string, watermarkText = '') {
  const owner = await prisma.bot.create({
    data: { name, token: `123:${name}`, isActive: 0 },
  });
  const { bot, calls } = createFakeBot();
  const scheduler = new SchedulerService(
    new SchedulerModel(prisma as PrismaService),
    { getModule: async () => ({ configJson: JSON.stringify({ watermarkText }) }) } as never,
    {
      readyBotIds: () => [owner.id],
      getBot: (id: string) => (id === owner.id ? bot : undefined),
    } as never,
    { getBotSetting: () => 'UTC' } as never,
    new UploadsService(prisma as PrismaService),
  );
  scheduler.onApplicationShutdown();
  return { botId: owner.id, scheduler, calls, bot };
}

test('rejects past and empty times without queuing any deliveries', async () => {
  const { botId, scheduler, calls } = await setup('past-schedule');
  for (const scheduledAt of [due, '', undefined])
    await expect(scheduler.create(botId, { targetChatId: '@target', scheduledAt })).rejects.toThrow(
      'future time',
    );
  expect(await scheduler.list(botId)).toHaveLength(0);
  expect(calls).toHaveLength(0);
});

test('schedules one ordered document album per channel and sends stored bytes when due', async () => {
  const { botId, scheduler, calls } = await setup('scheduler-album', 'Studio');
  const rows = await scheduler.create(botId, {
    targetChatId: ['@examchannel', '-1001234567890'],
    sendNow: true,
    messageText: 'Dosyalar',
    albumFiles: files,
  });

  expect(rows.map((row) => row.albumFileNames)).toEqual([
    ['Sınav.pdf', 'Cevap.xlsx'],
    ['Sınav.pdf', 'Cevap.xlsx'],
  ]);
  expect(JSON.stringify(await scheduler.list(botId))).not.toContain('JVBERg==');
  await scheduler['dispatchDue']();
  expect(calls.map((call) => call.method)).toEqual(['sendMediaGroup', 'sendMediaGroup']);
  expect(new Set(calls.map(({ payload }) => payload.chat_id))).toEqual(
    new Set(['@examchannel', -1001234567890]),
  );
  for (const { payload } of calls) {
    const album = payload.media as Array<{ type: string; media: InputFile; caption?: string }>;
    expect(album.map(({ type }) => type)).toEqual(['document', 'document']);
    expect(album.map(({ media }) => media.filename)).toEqual(['Sınav.pdf', 'Cevap.xlsx']);
    expect(await Promise.all(album.map(({ media }) => media.toRaw()))).toEqual([
      Buffer.from('%PDF'),
      Buffer.from('PK'),
    ]);
    expect(album.map(({ caption }) => caption)).toEqual(['Dosyalar\n\nStudio', undefined]);
  }
  await scheduler['dispatchDue']();
  expect(calls).toHaveLength(2);
  expect((await scheduler.list(botId)).map((row) => row.status)).toEqual(['done', 'done']);
});

test('preserves uploads on text edits and supports replacing an album with a single attachment', async () => {
  const { botId, scheduler, calls } = await setup('scheduler-edit');
  const [row] = await scheduler.create(botId, {
    targetChatId: '@firstchannel',
    sendNow: true,
    albumFiles: files,
  });
  const edited = await scheduler.update(botId, row.id, {
    targetChatId: ['@firstchannel', '@otherchannel'],
    messageText: 'Updated caption',
    mediaUrl: null,
    buttons: [{ text: 'Open', url: 'https://example.com' }],
  });
  expect(edited.albumFileNames).toEqual(['Sınav.pdf', 'Cevap.xlsx']);

  const single = await scheduler.update(botId, row.id, {
    messageText: '',
    albumFiles: [],
    mediaFileName: 'Tek.pdf',
    mediaMime: 'application/pdf',
    mediaData: 'data:application/pdf;base64,JVBERg==',
  });
  expect(single.media_file_name).toBe('Tek.pdf');
  expect(single.mediaPreviewUrl).toContain('/album/0/preview');
  expect(single.albumFileNames).toEqual([]);
  expect(await scheduler.getFile(botId, row.id, 1)).toBeNull();
  await scheduler['dispatchDue']();
  const document = calls.find((call) => call.method === 'sendDocument');
  expect(document?.payload.chat_id).toBe('@firstchannel');
  expect((document?.payload.document as InputFile).filename).toBe('Tek.pdf');
  expect(document?.payload.caption).toBeUndefined();
  expect(
    calls.some(
      (call) => call.method === 'sendMediaGroup' && call.payload.chat_id === '@otherchannel',
    ),
  ).toBe(true);
  const followUp = calls.find((call) => call.method === 'sendMessage');
  expect(followUp?.payload.chat_id).toBe('@otherchannel');
  expect(followUp?.payload.reply_markup).toMatchObject({
    inline_keyboard: [[{ text: 'Open', url: 'https://example.com' }]],
  });
});

test('serves only the owning bot’s previews and keeps existing video URL posts working', async () => {
  const { botId, scheduler, calls } = await setup('scheduler-preview');
  const [photo] = await scheduler.create(botId, {
    targetChatId: '@firstchannel',
    sendNow: true,
    mediaFileName: 'Kapak.png',
    mediaData: 'data:image/png;base64,iVBORw0KGgo=',
  });
  const controller = new SchedulerController(scheduler);
  const headers = new Map<string, string>();
  const response = {
    setHeader: (header: string, value: string) => headers.set(header, value),
    send: () => undefined,
  } as never;
  await controller.getAttachmentPreview(botId, photo.id, 0, response);
  expect(headers.get('Content-Type')).toBe('image/png');
  await expect(controller.getAttachmentPreview('other-bot', photo.id, 0, response)).rejects.toThrow(
    'Preview not found',
  );
  await scheduler.create(botId, {
    targetChatId: '@secondchannel',
    sendNow: true,
    mediaUrl: 'https://example.com/video.mp4',
  });
  await scheduler['dispatchDue']();
  expect(calls.map((call) => call.method).sort()).toEqual(['sendPhoto', 'sendVideo']);
});

for (const code of [400, 429, 0]) {
  test(`follow-up error ${code} never replays uploaded media`, async () => {
    const { botId, scheduler, bot, calls } = await setup('partial-' + code);
    let attempts = 0;
    bot.api.config.use(async (prev, method, payload, signal) => {
      if (method === 'sendMessage' && ++attempts === 1) {
        if (!code) throw new Error('timeout');
        return {
          ok: false,
          error_code: code,
          description: 'mock rejection',
          parameters: { retry_after: 90 },
        };
      }
      return prev(method, payload, signal);
    });
    const [row] = await scheduler.create(botId, {
      targetChatId: '@target',
      sendNow: true,
      ...(code === 400
        ? { mediaFileName: 'test.pdf', mediaData: files[0].data, messageText: 'a'.repeat(1025) }
        : {
            albumFiles: files,
            messageText: 'Follow up',
            buttons: [{ text: 'Go', url: 'https://example.com' }],
          }),
    });
    await scheduler['dispatchDue']();
    const [partial] = await scheduler.list(botId);
    expect(partial.status).toBe(
      code === 429 ? 'partial_retry' : code ? 'partial_failed' : 'partial_unknown',
    );
    await scheduler.onModuleInit();
    await scheduler['dispatchDue']();
    expect(attempts).toBe(1);
    if (code === 429) {
      expect(Date.parse(partial.retryAt!)).toBeGreaterThan(Date.now() + 80000);
      await prisma.scheduledPost.update({ where: { id: row.id }, data: { retryAt: due } });
    } else {
      await expect(scheduler.resolveFollowUp('another', row.id, 'retry', 0)).rejects.toThrow();
      await scheduler.resolveFollowUp(botId, row.id, 'retry', 0);
      await expect(scheduler.resolveFollowUp(botId, row.id, 'retry', 0)).rejects.toThrow();
    }
    await scheduler['dispatchDue']();
    expect((await scheduler.list(botId))[0].status).toBe('done');
    expect(calls.map((c) => c.method)).toEqual([
      code === 400 ? 'sendDocument' : 'sendMediaGroup',
      'sendMessage',
    ]);
    expect(calls[1].payload.text).toBe(code === 400 ? 'a'.repeat(1025) : 'Follow up');
  });
}

test('interrupted follow-up requires explicit confirmation and sends nothing on recovery', async () => {
  const { botId, scheduler, calls } = await setup('interrupted');
  const [row] = await scheduler.create(botId, {
    targetChatId: '@target',
    sendNow: true,
    albumFiles: files,
  });
  await prisma.scheduledPost.update({
    where: { id: row.id },
    data: { status: 'sending', followUpText: 'ready' },
  });
  await scheduler.onModuleInit();
  expect((await scheduler.list(botId))[0].status).toBe('partial_unknown');
  await scheduler.resolveFollowUp(botId, row.id, 'confirm', 0);
  await scheduler['dispatchDue']();
  expect(calls).toHaveLength(0);
  expect((await scheduler.list(botId))[0].status).toBe('done');
});

test('pins public and private channels, schedules mixed destinations and checks approval again when due', async () => {
  const { botId, bot, scheduler, calls } = await setup('channel-scheduling');
  const model = new ChatConnectionModel(prisma as PrismaService);
  const connections = new ConnectionsService(
    model,
    prisma as PrismaService,
    { getBot: () => bot } as never,
    new NightModeService(prisma as PrismaService, {} as never),
  );
  connections.onApplicationShutdown();
  const news = -1005555555555;
  const privateId = -1007777777777;
  let canPost = false;
  bot.api.config.use(async (prev, method, payload, signal) => {
    if (method === 'getChat') {
      const ref = String((payload as { chat_id: string }).chat_id);
      return {
        ok: true,
        result: {
          id: ref === '@news' ? news : Number(ref),
          title: 'News',
          type: ref === '-42' ? 'group' : 'channel',
        },
      } as never;
    }
    if (method === 'getChatMember')
      return { ok: true, result: { status: 'administrator', can_post_messages: canPost } } as never;
    return prev(method, payload, signal);
  });
  attachChatApproval(bot, botId, model);
  await expect(connections.connectChannel(botId, '@news')).rejects.toThrow('permission');
  await expect(connections.connectChannel(botId, '-42')).rejects.toThrow('channel ID');
  expect(await connections.list(botId)).toHaveLength(0);
  canPost = true;
  const channel = await connections.connectChannel(botId, '@news');
  expect(channel.chat_id).toBe(String(news));
  expect((await connections.connectChannel(botId, String(news))).id).toBe(channel.id);
  const other = await connections.connectChannel(botId, String(privateId));
  await connections.create(botId, { chatId: '-42', type: 'group' });
  const rows = await scheduler.create(botId, {
    targetChatId: ['-42', channel.chat_id, other.chat_id, String(news)],
    messageText: 'Announcement',
    scheduledAt: new Date(Date.now() + 3600000).toISOString(),
  });
  expect(rows).toHaveLength(3);
  await scheduler['dispatchDue']();
  expect(calls).toHaveLength(0);
  await connections.update(botId, other.id, { isActive: false });
  await prisma.scheduledPost.updateMany({ where: { botId }, data: { scheduledAt: due } });
  await scheduler['dispatchDue']();
  await scheduler['dispatchDue']();
  expect(calls.map((c) => c.method)).toEqual(['sendMessage', 'sendMessage']);
  expect(new Set(calls.map((c) => c.payload.chat_id))).toEqual(new Set([-42, news]));
  const byId = new Map((await scheduler.list(botId)).map((row) => [row.targetChatId, row.status]));
  expect(byId.get(String(news))).toBe('done');
  expect(byId.get(String(privateId))).toBe('failed');
});

const future = () => new Date(Date.now() + 3600_000).toISOString();

test('batch editing is scoped, preserves per-chat overrides and attachments, replaces or clears shared content', async () => {
  const { botId, scheduler } = await setup('batch-edit');
  const other = await setup('other-bot');
  const data = {
    messageText: 'Original',
    scheduledAt: future(),
    albumFiles: files,
    buttons: [{ text: 'Open', url: 'https://example.com' }],
  };
  const initial = await scheduler.create(botId, {
    ...data,
    targetChatId: ['-1', '-2', '-3', '-2'],
  });
  const independent = await scheduler.create(botId, { ...data, targetChatId: ['-1', '-2'] });
  const anchor = initial[0];
  expect(initial).toHaveLength(3);
  expect(new Set(initial.map((r) => r.batchId)).size).toBe(1);
  expect(anchor.batchId).toBeTruthy();
  expect(independent[0].batchId).not.toBe(anchor.batchId);
  const load = async () =>
    (await scheduler.list(botId)).filter((row) => row.batchId === anchor.batchId);
  const edit = (expected: typeof initial, changes: Record<string, unknown>) =>
    scheduler.batch(botId, expected[0].id, { expected, action: 'edit', ...changes });
  await expect(
    scheduler.batch(other.botId, anchor.id, { action: 'cancel', expected: initial }),
  ).rejects.toThrow();
  await scheduler.update(botId, initial[1].id, { messageText: 'Custom', revision: 0 });
  await expect(
    scheduler.update(botId, initial[1].id, { messageText: 'Stale', revision: 0 }),
  ).rejects.toThrow();
  await expect(edit(initial, { targetChatId: ['-2'] })).rejects.toThrow('Refresh');
  await expect(edit(await load(), { targetChatId: [] })).rejects.toThrow();
  await expect(edit(await load(), { targetChatId: ['-1'], scheduledAt: due })).rejects.toThrow();
  const next = new Date(Date.now() + 7200_000).toISOString();
  await edit(await load(), { targetChatId: ['-2', '-3', '-4'], scheduledAt: next });
  const updated = await load();
  expect(updated.map((r) => r.targetChatId).sort()).toEqual(['-2', '-3', '-4']);
  expect(updated.find((r) => r.targetChatId === '-2')?.messageText).toBe('Custom');
  expect(
    updated.every(
      (r) =>
        r.albumFileNames.length === 2 &&
        r.scheduledAt === next &&
        r.buttonsJson === anchor.buttonsJson,
    ),
  ).toBe(true);
  await edit(updated, {
    targetChatId: ['-2', '-3', '-4'],
    messageText: 'New',
    buttons: [{ text: 'Use', callback_data: 'go' }],
    mediaData: files[0].data,
    mediaFileName: 'Single.pdf',
  });
  expect(
    (await load()).every(
      (r) =>
        r.media_file_name === 'Single.pdf' &&
        r.messageText === 'New' &&
        r.buttonsJson?.includes('callback_data'),
    ),
  ).toBe(true);
  await edit(await load(), {
    targetChatId: ['-2', '-3', '-4'],
    buttons: null,
    mediaData: null,
    mediaUrl: null,
  });
  expect(
    (await load()).every(
      (r) => r.buttonsJson === null && !r.media_file_name && !r.albumFileNames.length,
    ),
  ).toBe(true);
  expect((await scheduler.findOne(botId, independent[0].id)).messageText).toBe('Original');
});

test('cancelling a batch stops only queued deliveries and rejects stale actions after a claim', async () => {
  const { botId, scheduler, calls } = await setup('batch-cancel');
  const rows = await scheduler.create(botId, {
    targetChatId: ['-1', '-2', '-3', '-4'],
    messageText: 'Hi',
    sendNow: true,
  });
  const model = new SchedulerModel(prisma as PrismaService);
  await model.claimDuePost(rows[0].id, future());
  await expect(
    scheduler.batch(botId, rows[0].id, { action: 'cancel', expected: rows }),
  ).rejects.toThrow('Refresh');
  await prisma.scheduledPost.update({
    where: { id: rows[1].id },
    data: { status: 'partial_retry', followUpText: 'remaining' },
  });
  await prisma.scheduledPost.update({ where: { id: rows[2].id }, data: { status: 'done' } });
  const count = await scheduler.batch(botId, rows[0].id, {
    action: 'cancel',
    expected: await scheduler.list(botId),
  });
  expect(count.count).toBe(2);
  expect((await scheduler.list(botId)).map((r) => r.status).sort()).toEqual([
    'cancelled',
    'cancelled',
    'done',
    'sending',
  ]);
  await scheduler['dispatchDue']();
  expect(calls).toHaveLength(0);
});

test('retry failed never replays successful, uncertain or already uploaded files', async () => {
  const { botId, scheduler, calls } = await setup('batch-retry');
  const statuses = [
    'done',
    'failed',
    'unconfirmed',
    'partial_unknown',
    'partial_failed',
    'cancelled',
  ];
  const rows = await scheduler.create(botId, {
    targetChatId: statuses.map((_, i) => String(-10 - i)),
    albumFiles: files,
    sendNow: true,
    messageText: 'Hi',
  });
  for (const [i, status] of statuses.entries())
    await prisma.scheduledPost.update({
      where: { id: rows[i].id },
      data: { status, followUpText: status.startsWith('partial') ? 'Follow up' : null },
    });
  const expected = await scheduler.list(botId);
  const retry = () => scheduler.batch(botId, rows[0].id, { action: 'retry', expected });
  expect((await retry()).count).toBe(2);
  await expect(retry()).rejects.toThrow('Refresh');
  await scheduler['dispatchDue']();
  await scheduler['dispatchDue']();
  expect(calls.map((c) => [c.method, c.payload.chat_id])).toContainEqual(['sendMediaGroup', -11]);
  expect(calls.map((c) => [c.method, c.payload.chat_id])).toContainEqual(['sendMessage', -14]);
  expect(calls).toHaveLength(2);
});

test('legacy plans stay separate unless explicitly grouped, and duplicate destinations are rejected', async () => {
  const { botId, scheduler } = await setup('legacy-plans');
  for (const targetChatId of ['-1', '-2', '-1'])
    await prisma.scheduledPost.create({
      data: { botId, targetChatId, messageText: 'Old', scheduledAt: future(), status: 'pending' },
    });
  const old = await scheduler.list(botId);
  expect(old.every((r) => r.batchId === null)).toBe(true);
  const dup = old.filter((r) => r.targetChatId === '-1');
  await expect(
    scheduler.batch(botId, dup[0].id, { action: 'merge', expected: dup }),
  ).rejects.toThrow();
  await scheduler.batch(botId, dup[0].id, {
    action: 'merge',
    expected: [dup[0], old.find((r) => r.targetChatId === '-2')],
  });
  const grouped = (await scheduler.list(botId)).filter((r) => r.batchId);
  expect(grouped).toHaveLength(2);
  expect(grouped[0].batchId).toBe(grouped[1].batchId);
  await expect(
    scheduler.update(botId, grouped[0].id, { targetChatId: grouped[1].targetChatId }),
  ).rejects.toThrow();
});

test('scheduled leaderboard retry sends only rejected chats, keeps recurrence and prevents stale replays', async () => {
  const { botId, bot, calls } = await setup('score-retry');
  const scores = new MessageScoreService(
    new MessageScoreModel(prisma as PrismaService),
    new ChatConnectionModel(prisma as PrismaService),
    { getBot: () => bot } as never,
    { getBotSetting: () => 'UTC' } as never,
    { getEffectiveConfig: async () => ({}) } as never,
  );
  scores.onApplicationShutdown();
  let reject = true;
  bot.api.config.use(async (prev, method, payload, signal) => {
    if (method === 'sendMessage' && 'chat_id' in payload) {
      if (String(payload.chat_id) === '-3') throw Error('timeout');
      if (reject && String(payload.chat_id) === '-2')
        return { ok: false, error_code: 403, description: 'forbidden' };
    }
    return prev(method, payload, signal);
  });
  const schedule = await scores.createSchedule(botId, {
    name: 'Daily',
    frequency: 'daily',
    chatIds: ['-1', '-2', '-3', '-1'],
  });
  const sent = await scores.runScheduleNow(botId, schedule.id);
  expect(sent.delivery.map((r) => r.status)).toEqual(['done', 'failed', 'unconfirmed']);
  reject = false;
  const retried = await scores.retrySchedule(botId, schedule.id, sent.revision);
  expect(retried.runAt).toBe(sent.runAt);
  expect(retried.status).toBe('active');
  expect(retried.delivery.map((r) => r.status)).toEqual(['done', 'done', 'unconfirmed']);
  await expect(scores.retrySchedule(botId, schedule.id, sent.revision)).rejects.toThrow();
  expect(calls.map((c) => String(c.payload.chat_id))).toEqual(['-1', '-2']);
  const edited = await scores.updateSchedule(botId, schedule.id, { name: 'New', chatIds: ['-4'] });
  expect(edited.delivery).toEqual([]);
  expect(JSON.parse(edited.chatIdsJson)).toEqual(['-4']);
  await scores.removeSchedule(botId, schedule.id);
  expect(await scores.listSchedules(botId)).toHaveLength(0);
});
