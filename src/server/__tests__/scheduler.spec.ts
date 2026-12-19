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
  return { botId: owner.id, scheduler, calls };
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
