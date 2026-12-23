import { execFile } from 'node:child_process';
import { createWriteStream } from 'node:fs';
import { stat, unlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

export type YoutubePublishMode = 'thumbnail' | 'video';
export type YoutubeVideoQuality = '360' | '480' | '720' | '1080';

const QUALITY_LADDER: readonly YoutubeVideoQuality[] = ['1080', '720', '480', '360'];
const COBALT_REQUEST_TIMEOUT_MS = 30_000;
const DOWNLOAD_TIMEOUT_MS = 180_000;

export function normalizePublishMode(raw: unknown, fallback: YoutubePublishMode = 'thumbnail'): YoutubePublishMode {
  const s = String(raw ?? '').trim().toLowerCase();
  if (s === 'video' || s === 'thumbnail') return s;
  return fallback;
}

export function normalizeVideoQuality(
  raw: unknown,
  fallback: YoutubeVideoQuality = '720',
): YoutubeVideoQuality {
  const s = String(raw ?? '').trim().replace(/p$/i, '');
  if (s === '360' || s === '480' || s === '720' || s === '1080') return s;
  return fallback;
}

export function qualityFallbackChain(requested: YoutubeVideoQuality): YoutubeVideoQuality[] {
  const idx = QUALITY_LADDER.indexOf(requested);
  return idx >= 0 ? [...QUALITY_LADDER.slice(idx)] : ['720', '480', '360'];
}

export function buildYtDlpArgs(
  videoUrl: string,
  quality: YoutubeVideoQuality,
  maxBytes: number,
  outputPath: string,
  cookiesFile?: string,
): string[] {
  const format = [
    `bestvideo[height<=${quality}][vcodec^=avc1][ext=mp4]+bestaudio[ext=m4a]`,
    `bestvideo[height<=${quality}][ext=mp4]+bestaudio[ext=m4a]`,
    `best[height<=${quality}][ext=mp4]`,
    `best[height<=${quality}]`,
  ].join('/');
  const args = [
    '--no-playlist',
    '--no-part',
    '--no-warnings',
    '--js-runtimes',
    'bun',
    '--remote-components',
    'ejs:github',
    '--format',
    format,
    '--merge-output-format',
    'mp4',
    '--max-filesize',
    String(maxBytes),
    '--output',
    outputPath,
  ];
  const cookies = (cookiesFile ?? '').trim();
  if (cookies) {
    args.push('--cookies', cookies);
  }
  args.push(videoUrl);
  return args;
}

export interface DownloadedVideoFile {
  filePath: string;
  sizeBytes: number;
  quality: YoutubeVideoQuality;
  source?: 'cobalt' | 'yt-dlp';
  cleanup: () => Promise<void>;
}

interface CobaltResponse {
  status?: string;
  url?: string;
  error?: { code?: string };
}

async function tryDownloadViaCobalt(
  videoUrl: string,
  requestedQuality: YoutubeVideoQuality,
  maxBytes: number,
  baseUrl: string,
  apiKey: string,
): Promise<DownloadedVideoFile> {
  const qualities = qualityFallbackChain(requestedQuality);
  let lastError = 'Cobalt download failed';

  for (const quality of qualities) {
    const tmpPath = join(tmpdir(), `tg-studio-yt-${randomUUID()}.mp4`);
    const cleanup = async () => {
      await unlink(tmpPath).catch(() => undefined);
    };

    try {
      const headers: Record<string, string> = {
        Accept: 'application/json',
        'Content-Type': 'application/json',
      };
      if (apiKey) {
        headers.Authorization = `Api-Key ${apiKey}`;
      }

      const apiRes = await fetch(`${baseUrl}/`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          url: videoUrl,
          videoQuality: quality,
          filenameStyle: 'basic',
          downloadMode: 'auto',
          youtubeVideoCodec: 'h264',
        }),
        signal: AbortSignal.timeout(COBALT_REQUEST_TIMEOUT_MS),
      });

      const payload = (await apiRes.json().catch(() => ({}))) as CobaltResponse;
      if (!apiRes.ok || !payload.url || payload.status === 'error') {
        lastError = `Cobalt ${quality}p error: ${payload.error?.code ?? `HTTP ${apiRes.status}`}`;
        break;
      }

      // Stream the video file directly to disk while enforcing maxBytes
      const mediaRes = await fetch(payload.url, {
        signal: AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS),
      });
      if (!mediaRes.ok || !mediaRes.body) {
        lastError = `Cobalt stream ${quality}p failed (HTTP ${mediaRes.status})`;
        break;
      }

      const contentLength = Number(mediaRes.headers.get('content-length') ?? 0);
      if (contentLength > 0 && contentLength > maxBytes) {
        lastError = `Video ${quality}p (${Math.round(contentLength / 1_000_000)} MB) exceeds Telegram limit (${Math.round(maxBytes / 1_000_000)} MB)`;
        continue;
      }

      let totalBytes = 0;
      const limitCheck = new TransformStream<Uint8Array, Uint8Array>({
        transform(chunk, controller) {
          totalBytes += chunk.byteLength;
          if (totalBytes > maxBytes) {
            controller.error(new Error('SIZE_LIMIT_EXCEEDED'));
            return;
          }
          controller.enqueue(chunk);
        },
      });

      const limitedStream = mediaRes.body.pipeThrough(limitCheck);
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      await pipeline(Readable.fromWeb(limitedStream as any), createWriteStream(tmpPath));

      if (totalBytes === 0) {
        await cleanup();
        lastError = `Cobalt ${quality}p returned empty file`;
        // Empty tunnel typically means Cobalt cannot stream this YouTube video;
        // break immediately so yt-dlp fallback can try at the requested quality.
        break;
      }

      return {
        filePath: tmpPath,
        sizeBytes: totalBytes,
        quality,
        source: 'cobalt',
        cleanup,
      };
    } catch (error) {
      await cleanup();
      const msg = error instanceof Error ? error.message : String(error);
      if (msg.includes('SIZE_LIMIT_EXCEEDED')) {
        lastError = `Video ${quality}p exceeds Telegram limit (${Math.round(maxBytes / 1_000_000)} MB)`;
        continue;
      }
      lastError = `Cobalt ${quality}p failed: ${msg}`;
      break;
    }
  }

  throw new Error(lastError);
}

async function downloadViaYtDlp(
  videoUrl: string,
  requestedQuality: YoutubeVideoQuality,
  maxBytes: number,
): Promise<DownloadedVideoFile> {
  const bin = (process.env.YTDLP_BIN ?? 'yt-dlp').trim() || 'yt-dlp';
  const cookiesFile = (process.env.YTDLP_YOUTUBE_COOKIES_FILE ?? '').trim();
  const qualities = qualityFallbackChain(requestedQuality);
  let lastError = 'yt-dlp download failed';

  for (const quality of qualities) {
    const tmpPath = join(tmpdir(), `tg-studio-yt-${randomUUID()}.mp4`);
    const cleanup = async () => {
      await unlink(tmpPath).catch(() => undefined);
    };

    try {
      const args = buildYtDlpArgs(videoUrl, quality, maxBytes, tmpPath, cookiesFile);
      await execFileAsync(bin, args, {
        timeout: DOWNLOAD_TIMEOUT_MS,
        maxBuffer: 4 * 1024 * 1024,
      });

      const info = await stat(tmpPath).catch(() => null);
      if (!info || info.size <= 0) {
        await cleanup();
        lastError = `yt-dlp ${quality}p produced no file (may exceed size limit)`;
        continue;
      }

      if (info.size > maxBytes) {
        await cleanup();
        lastError = `Video ${quality}p (${Math.round(info.size / 1_000_000)} MB) exceeds Telegram limit (${Math.round(maxBytes / 1_000_000)} MB)`;
        continue;
      }

      return {
        filePath: tmpPath,
        sizeBytes: info.size,
        quality,
        source: 'yt-dlp',
        cleanup,
      };
    } catch (error) {
      await cleanup();
      const stderr =
        error && typeof error === 'object' && 'stderr' in error
          ? String((error as { stderr?: unknown }).stderr ?? '').trim()
          : '';
      const msg = stderr.split('\n').filter(Boolean).pop() || (error instanceof Error ? error.message : String(error));
      lastError = `yt-dlp ${quality}p failed: ${msg}`;
    }
  }

  throw new Error(lastError);
}

/**
 * Downloads a YouTube video as MP4 for Telegram publishing.
 * Tries self-hosted Cobalt v11 first when `COBALT_API_URL` is configured,
 * and automatically falls back to `yt-dlp` if Cobalt is unavailable or returns
 * an empty/blocked stream — stepping down quality automatically to stay within
 * `maxBytes` (50 MB on cloud Bot API, 2 GB on local Bot API).
 */
export async function downloadYoutubeVideoViaCobalt(
  videoUrl: string,
  requestedQuality: YoutubeVideoQuality,
  maxBytes: number,
): Promise<DownloadedVideoFile> {
  const baseUrl = (process.env.COBALT_API_URL ?? '').trim().replace(/\/+$/, '');
  const apiKey = (process.env.COBALT_API_KEY ?? '').trim();

  let cobaltError: string | null = null;
  if (baseUrl) {
    try {
      return await tryDownloadViaCobalt(videoUrl, requestedQuality, maxBytes, baseUrl, apiKey);
    } catch (error) {
      cobaltError = error instanceof Error ? error.message : String(error);
    }
  }

  try {
    return await downloadViaYtDlp(videoUrl, requestedQuality, maxBytes);
  } catch (ytError) {
    const ytMsg = ytError instanceof Error ? ytError.message : String(ytError);
    throw new Error(cobaltError ? `${cobaltError}; fallback ${ytMsg}` : ytMsg);
  }
}
