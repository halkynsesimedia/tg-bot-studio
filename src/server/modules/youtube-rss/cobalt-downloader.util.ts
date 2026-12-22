import { createWriteStream } from 'node:fs';
import { unlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';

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

export interface DownloadedVideoFile {
  filePath: string;
  sizeBytes: number;
  quality: YoutubeVideoQuality;
  cleanup: () => Promise<void>;
}

interface CobaltResponse {
  status?: string;
  url?: string;
  error?: { code?: string };
}

/**
 * Requests a YouTube MP4 download URL from a self-hosted Cobalt v11 instance
 * and streams it to a temp file, stepping down video quality automatically if
 * the file exceeds `maxBytes` (50 MB on cloud Bot API, 2 GB on local Bot API).
 */
export async function downloadYoutubeVideoViaCobalt(
  videoUrl: string,
  requestedQuality: YoutubeVideoQuality,
  maxBytes: number,
): Promise<DownloadedVideoFile> {
  const baseUrl = (process.env.COBALT_API_URL ?? '').trim().replace(/\/+$/, '');
  if (!baseUrl) {
    throw new Error('COBALT_API_URL is not configured');
  }
  const apiKey = (process.env.COBALT_API_KEY ?? '').trim();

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
        continue;
      }

      // Stream the video file directly to disk while enforcing maxBytes
      const mediaRes = await fetch(payload.url, {
        signal: AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS),
      });
      if (!mediaRes.ok || !mediaRes.body) {
        lastError = `Cobalt stream ${quality}p failed (HTTP ${mediaRes.status})`;
        continue;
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
        continue;
      }

      return {
        filePath: tmpPath,
        sizeBytes: totalBytes,
        quality,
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
    }
  }

  throw new Error(lastError);
}
