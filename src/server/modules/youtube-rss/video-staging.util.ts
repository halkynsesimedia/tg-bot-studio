import { copyFile, mkdir, readdir, readFile, rename, stat, unlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { DownloadedVideoFile, YoutubeVideoQuality } from './cobalt-downloader.util';

export const VIDEO_STAGING_DIR = join(tmpdir(), 'tg-studio-yt-staging');
/** Staged videos are automatically purged after 2 hours if never published. */
export const VIDEO_STAGING_TTL_MS = 2 * 60 * 60 * 1000;

export interface PreparedVideoMeta {
  quality: YoutubeVideoQuality;
  sizeBytes: number;
  source: 'cobalt' | 'yt-dlp';
  preparedAt: string;
}

export interface StagedVideoHandle {
  filePath: string;
  meta: PreparedVideoMeta;
}

function sanitizeDraftId(draftId: string): string {
  return draftId.replace(/[^a-zA-Z0-9_-]/g, '_');
}

function stagedPaths(draftId: string, dir = VIDEO_STAGING_DIR): { videoPath: string; metaPath: string } {
  const safe = sanitizeDraftId(draftId);
  return {
    videoPath: join(dir, `${safe}.mp4`),
    metaPath: join(dir, `${safe}.json`),
  };
}

async function moveFile(src: string, dest: string): Promise<void> {
  try {
    await rename(src, dest);
  } catch {
    await copyFile(src, dest);
    await unlink(src).catch(() => undefined);
  }
}

/**
 * Deletes any staged MP4 and metadata sidecar for the given draft.
 */
export async function cleanupStagedVideo(draftId: string, dir = VIDEO_STAGING_DIR): Promise<void> {
  const { videoPath, metaPath } = stagedPaths(draftId, dir);
  await Promise.all([
    unlink(videoPath).catch(() => undefined),
    unlink(metaPath).catch(() => undefined),
  ]);
}

/**
 * Moves a newly downloaded video into the staging directory and writes its metadata.
 * Always removes any previously staged quality for the same draft first so disk never bloats.
 */
export async function stageDraftVideo(
  draftId: string,
  downloaded: DownloadedVideoFile,
  dir = VIDEO_STAGING_DIR,
): Promise<StagedVideoHandle> {
  await mkdir(dir, { recursive: true });
  await cleanupStagedVideo(draftId, dir);

  const { videoPath, metaPath } = stagedPaths(draftId, dir);
  await moveFile(downloaded.filePath, videoPath);

  const meta: PreparedVideoMeta = {
    quality: downloaded.quality,
    sizeBytes: downloaded.sizeBytes,
    source: downloaded.source ?? 'cobalt',
    preparedAt: new Date().toISOString(),
  };
  await writeFile(metaPath, JSON.stringify(meta), 'utf8');
  return { filePath: videoPath, meta };
}

/**
 * Reads a staged video handle if it exists on disk and has not expired.
 * Expired or corrupt staging entries are automatically deleted.
 */
export async function getStagedVideo(
  draftId: string,
  dir = VIDEO_STAGING_DIR,
  ttlMs = VIDEO_STAGING_TTL_MS,
): Promise<StagedVideoHandle | null> {
  const { videoPath, metaPath } = stagedPaths(draftId, dir);
  try {
    const [rawMeta, fileStat] = await Promise.all([readFile(metaPath, 'utf8'), stat(videoPath)]);
    if (!fileStat.isFile() || fileStat.size <= 0) {
      await cleanupStagedVideo(draftId, dir);
      return null;
    }
    const parsed = JSON.parse(rawMeta) as Partial<PreparedVideoMeta>;
    const preparedMs = parsed.preparedAt ? Date.parse(parsed.preparedAt) : 0;
    if (!parsed.quality || !Number.isFinite(preparedMs) || Date.now() - preparedMs > ttlMs) {
      await cleanupStagedVideo(draftId, dir);
      return null;
    }
    return {
      filePath: videoPath,
      meta: {
        quality: parsed.quality,
        sizeBytes: fileStat.size,
        source: parsed.source === 'yt-dlp' ? 'yt-dlp' : 'cobalt',
        preparedAt: parsed.preparedAt!,
      },
    };
  } catch {
    return null;
  }
}

/**
 * Periodic sweeper: removes any staged video or metadata older than `ttlMs`,
 * plus orphaned `.mp4` / `.json` files with no matching pair.
 */
export async function sweepExpiredStagedVideos(
  ttlMs = VIDEO_STAGING_TTL_MS,
  dir = VIDEO_STAGING_DIR,
): Promise<number> {
  let entries: string[];
  try {
    entries = await readdir(dir);
  } catch {
    return 0;
  }

  const now = Date.now();
  const entrySet = new Set(entries);
  let removed = 0;

  for (const name of entries) {
    const fullPath = join(dir, name);
    try {
      const info = await stat(fullPath);
      const isExpired = now - info.mtimeMs > ttlMs;
      const isOrphanMp4 = name.endsWith('.mp4') && !entrySet.has(name.replace(/\.mp4$/, '.json'));
      const isOrphanJson = name.endsWith('.json') && !entrySet.has(name.replace(/\.json$/, '.mp4'));

      if (isExpired || isOrphanMp4 || isOrphanJson) {
        await unlink(fullPath).catch(() => undefined);
        removed += 1;
      }
    } catch {
      await unlink(fullPath).catch(() => undefined);
    }
  }

  return removed;
}
