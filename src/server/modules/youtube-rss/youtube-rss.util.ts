/**
 * Pure utilities for YouTube RSS feed parsing, channel ID extraction,
 * per-channel active-window scheduling, and HTML-safe Telegram post templates.
 * @module modules/youtube-rss/youtube-rss.util
 */

import { safeTimeZone } from '../../common/utils/tz.util';

export const DEFAULT_YOUTUBE_TEMPLATE =
  '🎬 <b>Yeni Video Yayında!</b>\n\n<b>{{title}}</b>\n📺 {{channel}}\n\n👉 {{url}}';

export interface YoutubeFeedEntry {
  videoId: string;
  title: string;
  videoUrl: string;
  thumbnailUrl: string | null;
  publishedAt: string | null;
  description: string;
  isShort: boolean;
}

export interface ParsedYoutubeFeed {
  channelTitle: string;
  entries: YoutubeFeedEntry[];
}

export interface ChannelInputResolution {
  channelId?: string;
  resolveUrl?: string;
}

const CHANNEL_ID_RE = /^UC[\w-]{22}$/;
const HHMM_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;

/**
 * Escapes HTML special characters for Telegram HTML parse_mode.
 */
export function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

/**
 * Decodes common XML/HTML entities found in YouTube Atom feeds.
 */
export function decodeXmlEntities(text: string): string {
  return text
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex: string) =>
      String.fromCodePoint(Number.parseInt(hex, 16)),
    )
    .replace(/&#(\d+);/g, (_, dec: string) =>
      String.fromCodePoint(Number.parseInt(dec, 10)),
    )
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');
}

/**
 * Builds the official YouTube Atom RSS feed URL for a channel ID.
 */
export function youtubeFeedUrl(channelId: string): string {
  return `https://www.youtube.com/feeds/videos.xml?channel_id=${encodeURIComponent(channelId)}`;
}

/**
 * Extracts a canonical YouTube channel ID (`UC...`) directly from user input
 * when possible, or returns a YouTube channel URL to fetch and resolve.
 */
export function extractChannelIdFromInput(rawInput: string): ChannelInputResolution {
  const trimmed = rawInput.trim();
  if (!trimmed) return {};

  if (CHANNEL_ID_RE.test(trimmed)) {
    return { channelId: trimmed };
  }

  // Bare @handle (e.g. "@MrBeast")
  if (/^@[\w.-]{2,100}$/.test(trimmed)) {
    return { resolveUrl: `https://www.youtube.com/${trimmed}` };
  }

  let candidateUrl = trimmed;
  if (!/^https?:\/\//i.test(candidateUrl)) {
    candidateUrl = `https://${candidateUrl}`;
  }

  try {
    const parsed = new URL(candidateUrl);
    const host = parsed.hostname.toLowerCase().replace(/^www\./, '').replace(/^m\./, '');
    if (host !== 'youtube.com' && host !== 'youtu.be') {
      return {};
    }

    const queryChannelId = parsed.searchParams.get('channel_id');
    if (queryChannelId && CHANNEL_ID_RE.test(queryChannelId)) {
      return { channelId: queryChannelId };
    }

    const channelMatch = parsed.pathname.match(/\/channel\/(UC[\w-]{22})(?:\/|$)/);
    if (channelMatch) {
      return { channelId: channelMatch[1] };
    }

    // Handle /@handle, /c/name, /user/name
    const cleanPath = parsed.pathname.replace(/\/+$/, '');
    if (/^\/(@[\w.-]+|c\/[\w.-]+|user\/[\w.-]+)$/.test(cleanPath)) {
      return { resolveUrl: `https://www.youtube.com${cleanPath}` };
    }
  } catch {
    return {};
  }

  return {};
}

/**
 * Extracts a canonical `UC...` channel ID from a YouTube channel page HTML.
 */
export function extractChannelIdFromHtml(html: string): string | null {
  const patterns = [
    /<meta\s+itemprop="identifier"\s+content="(UC[\w-]{22})"/i,
    /<link\s+rel="canonical"\s+href="https:\/\/www\.youtube\.com\/channel\/(UC[\w-]{22})"/i,
    /"externalId"\s*:\s*"(UC[\w-]{22})"/,
    /"channelId"\s*:\s*"(UC[\w-]{22})"/,
    /https:\/\/www\.youtube\.com\/feeds\/videos\.xml\?channel_id=(UC[\w-]{22})/,
  ];

  for (const pattern of patterns) {
    const match = html.match(pattern);
    if (match?.[1] && CHANNEL_ID_RE.test(match[1])) {
      return match[1];
    }
  }
  return null;
}

/**
 * Parses a YouTube Atom XML feed into channel title and entries (newest first).
 */
export function parseYoutubeAtomFeed(xml: string): ParsedYoutubeFeed {
  const feedHeader = xml.split('<entry>')[0] ?? xml;
  const channelTitleMatch = feedHeader.match(/<title>([\s\S]*?)<\/title>/i);
  const channelTitle = channelTitleMatch ? decodeXmlEntities(channelTitleMatch[1].trim()) : '';

  const entries: YoutubeFeedEntry[] = [];
  const entryRegex = /<entry>([\s\S]*?)<\/entry>/gi;
  let match: RegExpExecArray | null;

  while ((match = entryRegex.exec(xml)) !== null) {
    const block = match[1];
    const videoIdMatch = block.match(/<yt:videoId>([^<]+)<\/yt:videoId>/i);
    const videoId = videoIdMatch?.[1]?.trim();
    if (!videoId) continue;

    const titleMatch = block.match(/<title>([\s\S]*?)<\/title>/i);
    const title = titleMatch ? decodeXmlEntities(titleMatch[1].trim()) : videoId;

    const linkMatch = block.match(/<link[^>]+rel="alternate"[^>]+href="([^"]+)"/i)
      ?? block.match(/<link[^>]+href="([^"]+)"/i);
    const videoUrl = linkMatch
      ? decodeXmlEntities(linkMatch[1].trim())
      : `https://www.youtube.com/watch?v=${videoId}`;

    const publishedMatch = block.match(/<published>([^<]+)<\/published>/i);
    const publishedAt = publishedMatch?.[1]?.trim() ?? null;

    const thumbMatch = block.match(/<media:thumbnail[^>]+url="([^"]+)"/i);
    const thumbnailUrl = thumbMatch
      ? decodeXmlEntities(thumbMatch[1].trim())
      : `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;

    const descMatch = block.match(/<media:description>([\s\S]*?)<\/media:description>/i);
    const description = descMatch ? decodeXmlEntities(descMatch[1].trim()) : '';

    const isShort = /\/shorts\//i.test(videoUrl);

    entries.push({
      videoId,
      title,
      videoUrl,
      thumbnailUrl,
      publishedAt,
      description,
      isShort,
    });
  }

  return { channelTitle, entries };
}

/**
 * Parses an `HH:MM` wall-clock string into minutes since midnight (0..1439).
 */
export function parseTimeHHMM(value: string | null | undefined): number | null {
  if (!value) return null;
  const trimmed = value.trim();
  const match = trimmed.match(HHMM_RE);
  if (!match) return null;
  return Number.parseInt(match[1], 10) * 60 + Number.parseInt(match[2], 10);
}

/**
 * Normalizes a nullable `HH:MM` input. Empty strings become `null`.
 */
export function normalizeTimeHHMM(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  const trimmed = String(value).trim();
  if (!trimmed) return null;
  return HHMM_RE.test(trimmed) ? trimmed : null;
}

/**
 * Evaluates whether `now` falls inside the configured `[activeFrom, activeTo]`
 * wall-clock window in `timeZone`. Supports overnight windows (e.g. 22:00-02:00).
 * When either boundary is unset, the channel is considered active 24/7.
 */
export function isWithinActiveWindow(
  now: Date,
  activeFrom: string | null | undefined,
  activeTo: string | null | undefined,
  timeZone: string | null | undefined,
): boolean {
  const fromMinutes = parseTimeHHMM(activeFrom);
  const toMinutes = parseTimeHHMM(activeTo);
  if (fromMinutes === null || toMinutes === null) return true;
  if (fromMinutes === toMinutes) return true;

  const tz = safeTimeZone(timeZone || 'Europe/Istanbul');
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: tz,
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(now);

  const hourPart = Number.parseInt(parts.find((p) => p.type === 'hour')?.value ?? '0', 10) % 24;
  const minutePart = Number.parseInt(parts.find((p) => p.type === 'minute')?.value ?? '0', 10);
  const currentMinutes = hourPart * 60 + minutePart;

  if (fromMinutes < toMinutes) {
    return currentMinutes >= fromMinutes && currentMinutes <= toMinutes;
  }
  // Overnight window (e.g. 22:00 -> 02:00)
  return currentMinutes >= fromMinutes || currentMinutes <= toMinutes;
}

/**
 * Determines whether a channel feed should be polled at `now`, respecting
 * `isActive`, its active hours window, and its per-channel check interval.
 */
export function isFeedDueForCheck(
  feed: {
    isActive: number;
    checkIntervalMinutes: number;
    activeFrom: string | null;
    activeTo: string | null;
    timezone: string;
    lastCheckedAt: string | null;
  },
  now: Date = new Date(),
): boolean {
  if (feed.isActive !== 1) return false;
  if (!isWithinActiveWindow(now, feed.activeFrom, feed.activeTo, feed.timezone)) {
    return false;
  }
  if (!feed.lastCheckedAt) return true;

  const lastCheckedMs = Date.parse(feed.lastCheckedAt);
  if (!Number.isFinite(lastCheckedMs)) return true;

  const intervalMs = Math.max(1, feed.checkIntervalMinutes || 30) * 60_000;
  return now.getTime() - lastCheckedMs >= intervalMs;
}

/**
 * Renders a Telegram HTML post template with YouTube video metadata.
 * Dynamic text values are HTML-escaped so special characters in video titles
 * never break Telegram's HTML parser.
 */
export function renderYoutubeTemplate(
  template: string,
  vars: {
    title: string;
    url: string;
    channel: string;
    publishedAt?: string | null;
    description?: string;
    videoId: string;
  },
): string {
  const source = template.trim() || DEFAULT_YOUTUBE_TEMPLATE;
  const shortDesc = (vars.description ?? '').trim().slice(0, 280);
  const replacements: Record<string, string> = {
    '{{title}}': escapeHtml(vars.title),
    '{{url}}': escapeHtml(vars.url),
    '{{channel}}': escapeHtml(vars.channel),
    '{{publishedAt}}': escapeHtml(vars.publishedAt ?? ''),
    '{{description}}': escapeHtml(shortDesc),
    '{{videoId}}': escapeHtml(vars.videoId),
  };

  let out = source;
  for (const [token, value] of Object.entries(replacements)) {
    out = out.split(token).join(value);
  }
  return out;
}

export interface YoutubeVideoSendOptionsInput {
  caption: string;
  captionFits: boolean;
}

export interface YoutubeVideoSendOptions {
  caption?: string;
  parse_mode?: 'HTML';
  supports_streaming: true;
}

export interface YoutubeVideoMediaGroupInput<F = unknown> {
  photoMedia: F | string;
  videoMedia: F | string;
  caption: string;
  captionFits: boolean;
}

export interface YoutubeMediaGroupPhoto<F = unknown> {
  type: 'photo';
  media: F | string;
  caption?: string;
  parse_mode?: 'HTML';
}

export interface YoutubeMediaGroupVideo<F = unknown> {
  type: 'video';
  media: F | string;
  supports_streaming: true;
}

export const TELEGRAM_COVER_MAX_BYTES = 5 * 1024 * 1024;

/**
 * Checks whether a buffer starts with valid JPEG magic bytes (SOI marker).
 */
export function isJpegBytes(bytes: Uint8Array): boolean {
  return bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
}

/**
 * Returns ordered candidate YouTube cover image URLs (preferring high-resolution
 * 16:9 `maxresdefault.jpg` with no black letterbox bars when available).
 */
export function youtubeVideoImageCandidates(
  videoId: string,
  rssThumbnailUrl: string | null | undefined,
): { coverCandidates: string[]; thumbnailUrl: string } {
  const id = encodeURIComponent(videoId.trim());
  const rssUrl = (rssThumbnailUrl ?? '').trim();
  const candidates = [
    `https://i.ytimg.com/vi/${id}/maxresdefault.jpg`,
    `https://i.ytimg.com/vi/${id}/sddefault.jpg`,
    ...(rssUrl && /^https?:\/\//i.test(rssUrl) ? [rssUrl] : []),
    `https://i.ytimg.com/vi/${id}/hqdefault.jpg`,
  ];
  return {
    coverCandidates: [...new Set(candidates)],
    thumbnailUrl: `https://i.ytimg.com/vi/${id}/mqdefault.jpg`,
  };
}

/**
 * Builds plain Telegram `sendVideo` options for video-only YouTube RSS posts.
 */
export function buildYoutubeVideoSendOptions(
  input: YoutubeVideoSendOptionsInput,
): YoutubeVideoSendOptions {
  const options: YoutubeVideoSendOptions = {
    supports_streaming: true,
  };
  if (input.captionFits) {
    options.caption = input.caption;
    options.parse_mode = 'HTML';
  }
  return options;
}

/**
 * Builds a 2-item Telegram `sendMediaGroup` album containing the YouTube cover
 * photo first (with caption when it fits) followed by the MP4 video.
 */
export function buildYoutubeVideoMediaGroup<F = unknown>(
  input: YoutubeVideoMediaGroupInput<F>,
): [YoutubeMediaGroupPhoto<F>, YoutubeMediaGroupVideo<F>] {
  const photo: YoutubeMediaGroupPhoto<F> = {
    type: 'photo',
    media: input.photoMedia,
    ...(input.captionFits ? { caption: input.caption, parse_mode: 'HTML' as const } : {}),
  };
  const video: YoutubeMediaGroupVideo<F> = {
    type: 'video',
    media: input.videoMedia,
    supports_streaming: true,
  };
  return [photo, video];
}

/**
 * Detects Telegram Bot API errors caused by rejecting or failing to fetch the
 * album cover photo so delivery can safely fall back to sending only the video.
 */
export function isVideoCoverFetchError(error: unknown): boolean {
  const msg = (error instanceof Error ? error.message : String(error)).toLowerCase();
  return (
    msg.includes('photo') ||
    msg.includes('cover') ||
    msg.includes('thumbnail') ||
    msg.includes('media group') ||
    msg.includes('failed to get http url') ||
    msg.includes('wrong type of the web page content') ||
    msg.includes('image_process_failed') ||
    msg.includes('photo_invalid_dimensions')
  );
}
