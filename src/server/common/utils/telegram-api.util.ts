import { createReadStream } from 'node:fs';
import { realpath } from 'node:fs/promises';
import { isAbsolute, relative, sep } from 'node:path';
import { Bot } from 'grammy';

const cloudApiRoot = 'https://api.telegram.org';

export function telegramApiRoot(): string {
  return process.env.TELEGRAM_BOT_API_ROOT?.trim().replace(/\/+$/, '') || cloudApiRoot;
}

export function isLocalTelegramBotApi(): boolean {
  return telegramApiRoot() !== cloudApiRoot;
}

/**
 * Calls `logOut` on the official Telegram Cloud Bot API server so a bot that
 * previously ran on the cloud can switch over to a local `telegram-bot-api` server.
 */
export async function callCloudLogOut(
  token: string,
): Promise<{ ok: boolean; description?: string }> {
  try {
    const response = await fetch(`${cloudApiRoot}/bot${token}/logOut`, {
      method: 'POST',
      signal: AbortSignal.timeout(15_000),
      redirect: 'error',
    });
    const payload = (await response.json().catch(() => ({}))) as {
      ok?: boolean;
      description?: string;
    };
    return {
      ok: Boolean(payload.ok),
      description: payload.description,
    };
  } catch (error) {
    return { ok: false, description: error instanceof Error ? error.message : 'Network error' };
  }
}

export function createTelegramBot(token: string): Bot {
  return new Bot(token, { client: { apiRoot: telegramApiRoot() } });
}

export function telegramUploadLimit(): number {
  return telegramApiRoot() === cloudApiRoot ? 50_000_000 : 2_000_000_000;
}

export async function* telegramFileBytes(token: string, path: string, signal: AbortSignal) {
  if (isAbsolute(path)) {
    const filesDir = process.env.TELEGRAM_BOT_API_FILES_DIR;
    if (!filesDir || telegramApiRoot() === cloudApiRoot)
      throw new Error('Telegram media directory is unavailable');
    const root = await realpath(filesDir);
    const file = await realpath(path);
    const withinRoot = relative(root, file);
    if (
      !withinRoot ||
      withinRoot === '..' ||
      withinRoot.startsWith(`..${sep}`) ||
      isAbsolute(withinRoot)
    ) {
      throw new Error('Telegram file is outside the configured media directory');
    }
    yield* createReadStream(file, { signal });
    return;
  }

  const parts = path.split('/');
  if (parts.some((part) => !part || part === '..' || part === '.'))
    throw new Error('Invalid Telegram file path');
  const encodedPath = parts.map(encodeURIComponent).join('/');
  const response = await fetch(`${telegramApiRoot()}/file/bot${token}/${encodedPath}`, {
    signal,
    redirect: 'error',
  });
  if (!response.ok || !response.body) throw new Error('Telegram file is unavailable');
  yield* response.body;
}
