import { expect, test } from 'bun:test';
import { Bot } from 'grammy';
import { studioDb } from './helpers/studio-db';
import { UploadsService } from '../uploads/uploads.service';
import { DeliveryReceiptsService } from '../database/delivery-receipts.service';
import { SupportModel } from '../modules/support/support.model';
import { SupportController } from '../modules/support/support.controller';
import { messageContent } from '../modules/support/support-content';
import { parseSupportReply } from '../modules/support/support-delivery';

async function inbox() {
  const state = await studioDb();
  await state.bot('a');
  await state.bot('b');
  const model = new SupportModel(state.db, { emit: () => {} } as never);
  const bot = new Bot('12345:offline');
  const calls: { method: string; body: Record<string, unknown> }[] = [];
  let seq = 100;
  bot.api.config.use(async (_prev, method, payload) => {
    calls.push({ method, body: payload as Record<string, unknown> });
    const file = { file_id: 'private-ref', mime_type: 'video/mp4', file_name: 'demo.mp4' };
    const message = () => ({
      message_id: ++seq,
      ...(method === 'sendAnimation' ? { animation: file, document: file } : {}),
    });
    return {
      ok: true,
      result: method === 'sendMediaGroup' ? [message(), message()] : message(),
    } as never;
  });
  const uploads = new UploadsService(state.db);
  const createFile = async () => {
    const file = await uploads.create({ fileName: 'demo.gif', size: 3, mime: 'image/gif' });
    await uploads.acceptChunk(
      file.id,
      0,
      (async function* () {
        yield Buffer.from('GIF');
      })(),
    );
    return file.id;
  };
  const api = new SupportController(
    model,
    {} as never,
    { getBot: () => bot } as never,
    {} as never,
    { listBotSettingsByPrefix: () => [] } as never,
    {} as never,
    new DeliveryReceiptsService(state.db),
    uploads,
  );
  return { state, model, api, calls, createFile, uploads };
}

test('waiting conversations first, stable at identical timestamps, per bot and member, independent of history window', async () => {
  const { state, api, model } = await inbox();
  try {
    const save = (telegramId: number, direction: 'in' | 'out', botId = 'a') =>
      model.createMessage({ botId, telegramId, direction, mediaType: 'photo' });
    await save(11, 'in');
    await save(11, 'out');
    await save(11, 'in');
    await save(11, 'in');
    await save(11, 'out', 'b');
    await save(22, 'in');
    await save(22, 'out');
    await state.db.supportMessage.updateMany({ data: { createdAt: '2026-01-01T00:00:00Z' } });
    expect(
      (await api.threads('a')).map((r) => [r.telegram_id, r.unanswered_count, r.message_count]),
    ).toEqual([
      [11, 2, 4],
      [22, 0, 2],
    ]);
    expect((await api.attention('a'))?.telegramId).toBe(11);
    await save(11, 'out');
    expect(await api.attention('a')).toBeNull();
    await state.db.supportMessage.createMany({
      data: Array.from({ length: 205 }, () => ({
        botId: 'a',
        telegramId: 33n,
        direction: 'in',
        createdAt: new Date().toISOString(),
      })),
    });
    expect((await api.threads('a'))[0].unanswered_count).toBe(205);
  } finally {
    await state.close();
  }
});

test('quoted GIF delivery, reaction, edit and delete respect member and bot scopes and receipt replay', async () => {
  const { state, model, api, calls, createFile, uploads } = await inbox();
  try {
    const input = await model.createMessage({
      botId: 'a',
      telegramId: 22,
      direction: 'in',
      userMessageId: 61,
      messageText: 'Hello',
    });
    const uploadId = await createFile();
    const data = {
      telegramId: 22,
      replyTo: input.id,
      text: 'Demo',
      files: [{ uploadId, kind: 'animation' }],
      requestId: 'gif',
      spoiler: true,
      silent: true,
      link: { label: 'More', url: 'https://example.org' },
    };
    await expect(api.reply('b', data)).rejects.toThrow();
    await expect(api.reply('a', { ...data, telegramId: 11 })).rejects.toThrow();
    await expect(api.act('a', input.id, { action: 'delete' })).rejects.toThrow();
    expect(calls).toHaveLength(0);
    await api.act('a', input.id, { action: 'react', emoji: '👍' });
    expect((await api.threads('a'))[0].unanswered_count).toBe(1);
    const sent = await api.reply('a', data);
    await uploads.cancel(uploadId);
    expect(await api.reply('a', data)).toEqual(sent);
    await expect(api.reply('a', { ...data, spoiler: false })).rejects.toThrow();
    expect(calls.map((c) => c.method)).toEqual(['setMessageReaction', 'sendAnimation']);
    expect(calls[1].body).toMatchObject({
      chat_id: 22,
      caption: 'Demo',
      reply_parameters: { message_id: 61 },
      has_spoiler: true,
      disable_notification: true,
    });
    expect((await api.threads('a'))[0].unanswered_count).toBe(0);
    const row = (await api.threadMessages('a', 22)).find((m) => m.direction === 'out')!;
    expect(row.media_type).toBe('animation');
    expect(row.telegram).toMatchObject({ hasFile: true, replyTo: 61, web: true });
    expect(JSON.stringify(row)).not.toContain('private-ref');
    await api.act('a', row.id, { action: 'edit', text: 'Edited' });
    expect(calls.at(-1)?.method).toBe('editMessageCaption');
    expect((await model.getMessage('a', row.id)).messageText).toBe('Edited');
    await api.act('a', row.id, { action: 'delete' });
    expect((await api.threads('a'))[0].unanswered_count).toBe(1);
    await expect(api.reply('a', { telegramId: 22, text: 'Hi', replyTo: row.id })).rejects.toThrow();
  } finally {
    await state.close();
  }
});

test('routes single attachments, albums and special messages through the matching Bot API method', async () => {
  const { state, api, calls, createFile } = await inbox();
  try {
    const telegramId = 22;
    const uploadId = await createFile();
    for (const [kind, method] of Object.entries({
      photo: 'sendPhoto',
      document: 'sendDocument',
      video: 'sendVideo',
      audio: 'sendAudio',
      voice: 'sendVoice',
      video_note: 'sendVideoNote',
      sticker: 'sendSticker',
    })) {
      await api.reply('a', { telegramId, files: [{ uploadId, kind }] });
      expect(calls.at(-1)?.method).toBe(method);
    }
    for (const pair of [
      ['live_photo', 'photo'],
      ['video', 'photo'],
      ['document', 'document'],
      ['audio', 'audio'],
    ]) {
      await api.reply('a', { telegramId, files: pair.map((kind) => ({ uploadId, kind })) });
      expect(calls.at(-1)?.method).toBe(
        pair[0] === 'live_photo' ? 'sendLivePhoto' : 'sendMediaGroup',
      );
    }
    const geo = { latitude: 41, longitude: 28 };
    for (const [method, extra] of Object.entries({
      sendLocation: { kind: 'location', ...geo },
      sendVenue: { kind: 'venue', title: 'Place', address: 'Street', ...geo },
      sendPoll: { kind: 'poll', question: '?', options: ['One', 'Two'] },
      sendContact: { kind: 'contact', name: 'Ada', phone: '12345' },
      sendDice: { kind: 'dice', emoji: '🎲' },
    })) {
      await api.reply('a', { telegramId, extra });
      expect(calls.at(-1)?.method).toBe(method);
    }
    expect(await api.threadMessages('a', 22)).toHaveLength(19);
  } finally {
    await state.close();
  }
});

test('rejects invalid albums, unsafe buttons and unsupported captions, extracts structured previews', () => {
  const file = (kind: string) => ({ uploadId: crypto.randomUUID(), kind });
  for (const fields of [
    { files: [file('photo'), file('audio')] },
    { files: [file('live_photo')] },
    { text: 'hi', files: [file('video_note')] },
    { text: 'x'.repeat(1025), files: [file('document')] },
    { text: 'go', link: { label: 'external', url: 'javascript:void(0)' } },
    { extra: { kind: 'location', latitude: 91, longitude: 5 } },
  ]) {
    expect(() => parseSupportReply({ telegramId: 1, ...fields })).toThrow();
  }
  expect(
    messageContent({ voice: { file_id: 'voice' }, reply_to_message: { message_id: 65 } } as never)
      .telegram.replyTo,
  ).toBe(65);
  expect(
    messageContent({
      venue: { title: 'Office', location: { latitude: 1, longitude: 2 } },
      location: { latitude: 1, longitude: 2 },
    } as never).mediaType,
  ).toBe('venue');
});

test('a saved attachment belongs to a single bot and keeps its media type', async () => {
  const { state, api, calls } = await inbox();
  try {
    const asset = await state.db.mediaAsset.create({
      data: {
        botId: 'a',
        source: 'file_id',
        name: 'Demo',
        kind: 'animation',
        value: 'telegram-asset',
      },
    });
    const reply = { telegramId: 22, files: [{ assetId: asset.id, kind: 'animation' }] };
    await expect(api.reply('b', reply)).rejects.toThrow();
    await expect(
      api.reply('a', { ...reply, files: [{ assetId: asset.id, kind: 'photo' }] }),
    ).rejects.toThrow();
    await api.reply('a', reply);
    expect(calls).toHaveLength(1);
    expect(calls[0].body.animation).toBe('telegram-asset');
  } finally {
    await state.close();
  }
});

test('shared read state, sort dates and atomic batch actions respect the last seen message and bot', async () => {
  const { state, api, model, calls } = await inbox();
  try {
    const save = (telegramId: number, direction: 'in' | 'out', botId = 'a') =>
      model.createMessage({ botId, telegramId, direction });
    const first = await save(11, 'in');
    const second = await save(22, 'in');
    await save(11, 'in', 'b');
    const selection = [first, second].map((m) => ({ telegramId: m.telegram_id, latestId: m.id }));
    const apply = (action: string, threads = selection) =>
      api.changeThreads('a', { action, threads });
    expect((await api.threads('a')).every((row) => row.unread && !row.read_at)).toBe(true);
    await apply('read');
    const read = (await api.threads('a')).find((row) => row.telegram_id === 11)!;
    expect(read).toMatchObject({
      unread: false,
      unanswered_count: 1,
      last_incoming: first.created_at,
      first_activity: first.created_at,
      last_reply: null,
    });
    expect(read.read_at).toBeTruthy();
    expect((await api.threads('b'))[0].unread).toBe(true);
    await apply('unread', [selection[1]]);
    expect((await api.threads('a')).find((row) => row.telegram_id === 22)?.unread).toBe(true);
    const latest = await save(11, 'in');
    expect((await api.threads('a'))[0]).toMatchObject({
      unread: true,
      read_at: read.read_at,
      latest_id: latest.id,
    });
    await expect(apply('delete')).rejects.toThrow('Conversation changed');
    await expect(apply('read')).rejects.toThrow('Conversation changed');
    await expect(apply('delete', [])).rejects.toThrow();
    await expect(apply('delete', [selection[1], selection[1]])).rejects.toThrow();
    await expect(apply('delete', [{ telegramId: 11, latestId: second.id }])).rejects.toThrow();
    expect(await api.messages('a')).toHaveLength(3);
    expect((await api.threads('a')).every((row) => row.unread)).toBe(true);
    const reply = await save(11, 'out');
    const answered = (await api.threads('a')).find((row) => row.telegram_id === 11)!;
    expect(answered).toMatchObject({
      unread: false,
      last_reply: reply.created_at,
      last_incoming: latest.created_at,
      unanswered_count: 0,
    });
    selection[0].latestId = reply.id;
    await apply('unread');
    expect((await api.threads('a')).every((row) => row.unread)).toBe(true);
    await state.db.supportReply.create({
      data: { botId: 'a', messageId: first.id, adminChatId: -55n, adminMessageId: 13 },
    });
    await apply('delete');
    expect(await api.messages('a')).toHaveLength(0);
    expect(await state.db.supportReply.count()).toBe(0);
    expect(await api.messages('b')).toHaveLength(1);
    expect(calls).toEqual([]);
  } finally {
    await state.close();
  }
});
