import { expect, test } from 'bun:test';
import express from 'express';
import { once } from 'node:events';
import { streamSupportFile } from '../modules/support/support-media';

test('local Bot API returns private media, downloads use safe headers without credentials', async () => {
  const app = express();
  const original = process.env.TELEGRAM_BOT_API_ROOT;
  const bot = '1000:offline';
  app.post('/bot' + bot.replace(':', '\\:') + '/getFile', (_, res) =>
    res.json({ ok: true, result: { file_id: 'id', file_path: 'folder/image.png', file_size: 3 } }),
  );
  app.get('/file/bot' + bot.replace(':', '\\:') + '/folder/image.png', (_, res) => res.end('png'));
  app.get('/preview', async (req, res) => {
    await streamSupportFile(
      res,
      bot,
      { fileId: 'id', mime: 'image/png', name: 'image.png' },
      !!req.query.download,
    );
  });
  const server = app.listen(0, '127.0.0.1');
  try {
    await once(server, 'listening');
    const addr = server.address();
    if (!addr || typeof addr === 'string') throw Error('Missing local port');
    const origin = 'http://127.0.0.1:' + addr.port;
    process.env.TELEGRAM_BOT_API_ROOT = origin;
    for (const query of ['', '?download=1']) {
      const res = await fetch(origin + '/preview' + query);
      expect(res.status).toBe(200);
      expect(res.headers.get('x-content-type-options')).toBe('nosniff');
      expect(res.headers.get('cache-control')).toContain('no-store');
      expect(res.headers.get('content-type')).toContain(
        query ? 'application/octet-stream' : 'image/png',
      );
      expect(JSON.stringify([...res.headers])).not.toContain(bot);
      expect(await res.text()).toBe('png');
    }
  } finally {
    if (original === undefined) delete process.env.TELEGRAM_BOT_API_ROOT;
    else process.env.TELEGRAM_BOT_API_ROOT = original;
    server.closeAllConnections();
    server.close();
  }
});
