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
  includeThumbnail: boolean;
  thumbnailUrl: string | null | undefined;
  cover?: unknown;
  thumbnail?: unknown;
  replyMarkup?: unknown;
  useCover?: boolean;
}

export interface YoutubeVideoSendOptions {
  caption?: string;
  parse_mode?: 'HTML';
  cover?: string | unknown;
  thumbnail?: unknown;
  reply_markup?: unknown;
  supports_streaming: true;
}

export const TELEGRAM_THUMBNAIL_MAX_BYTES = 200 * 1024;
export const TELEGRAM_COVER_MAX_BYTES = 5 * 1024 * 1024;

/**
 * Checks whether a buffer starts with valid JPEG magic bytes (SOI marker).
 */
export function isJpegBytes(bytes: Uint8Array): boolean {
  return bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
}

/**
 * Returns ordered candidate YouTube thumbnail URLs for:
 * - `coverCandidates`: high-resolution 16:9 cover image (no letterbox bars when available)
 * - `thumbnailUrl`: `mqdefault.jpg` (320×180 JPEG), matching Telegram's `thumbnail` spec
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
 * Builds Telegram `sendVideo` options for YouTube RSS MP4 uploads.
 * When `includeThumbnail` is enabled:
 * - attaches `cover` (preferring an uploaded `InputFile` when provided, else a valid HTTP(S) URL)
 * - optionally attaches `thumbnail` (320×180 JPEG ≤ 200 kB for multipart uploads)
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
  if (input.replyMarkup !== undefined) {
    options.reply_markup = input.replyMarkup;
  }
  if (input.useCover !== false && input.includeThumbnail) {
    if (input.cover !== undefined) {
      options.cover = input.cover;
    } else {
      const coverUrl = (input.thumbnailUrl ?? '').trim();
      if (/^https?:\/\//i.test(coverUrl)) {
        options.cover = coverUrl;
      }
    }
    if (input.thumbnail !== undefined) {
      options.thumbnail = input.thumbnail;
    }
  }
  return options;
}

/**
 * Detects Telegram Bot API errors caused by rejecting or failing to fetch a
 * remote video `cover` / `thumbnail` so delivery can safely retry without them.
 */
export function isVideoCoverFetchError(error: unknown): boolean {
  const msg = (error instanceof Error ? error.message : String(error)).toLowerCase();
  return (
    msg.includes('cover') ||
    msg.includes('thumbnail') ||
    msg.includes('failed to get http url') ||
    msg.includes('wrong type of the web page content') ||
    msg.includes('image_process_failed') ||
    msg.includes('photo_invalid_dimensions')
  );
}

export interface YoutubeCtaButton {
  text: string;
  url?: string;
  callback_data?: string;
  web_app?: { url: string };
  copy_text?: { text: string };
  [key: string]: unknown;
}

function isValidCtaButton(value: unknown): value is YoutubeCtaButton {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const btn = value as Record<string, unknown>;
  if (typeof btn.text !== 'string' || !btn.text.trim()) return false;
  const webAppUrl =
    btn.web_app && typeof btn.web_app === 'object'
      ? (btn.web_app as Record<string, unknown>).url
      : undefined;
  const copyText =
    btn.copy_text && typeof btn.copy_text === 'object'
      ? (btn.copy_text as Record<string, unknown>).text
      : undefined;
  return Boolean(
    (typeof btn.url === 'string' && btn.url.trim()) ||
      (typeof btn.callback_data === 'string' && btn.callback_data.trim()) ||
      (typeof webAppUrl === 'string' && webAppUrl.trim()) ||
      (typeof copyText === 'string' && copyText.trim()),
  );
}

/**
 * Parses a JSON string or array of inline CTA buttons (flat or 2D rows) into a
 * normalized flat array matching `VisualButtonBuilder` and `SchedulerService`.
 */
export function parseYoutubeButtons(raw: unknown): YoutubeCtaButton[] {
  if (raw === null || raw === undefined || raw === '') return [];
  let parsed: unknown = raw;
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!trimmed) return [];
    try {
      parsed = JSON.parse(trimmed);
    } catch {
      return [];
    }
  }
  if (!Array.isArray(parsed)) return [];
  const flat: unknown[] = [];
  for (const item of parsed) {
    if (Array.isArray(item)) {
      flat.push(...item);
    } else {
      flat.push(item);
    }
  }
  return flat.filter(isValidCtaButton).map((btn) => ({ ...btn, text: btn.text.trim() }));
}

/**
 * Renders YouTube metadata placeholders inside inline CTA button labels and URLs
 * without HTML-escaping (Telegram inline button text/URLs are plain strings).
 */
export function renderYoutubeButtons(
  buttons: YoutubeCtaButton[],
  vars: {
    title: string;
    url: string;
    channel: string;
    publishedAt?: string | null;
    videoId: string;
  },
): YoutubeCtaButton[] {
  if (!buttons.length) return [];
  const replacements: Record<string, string> = {
    '{{title}}': vars.title,
    '{{url}}': vars.url,
    '{{channel}}': vars.channel,
    '{{publishedAt}}': vars.publishedAt ?? '',
    '{{videoId}}': vars.videoId,
  };
  const apply = (value: string): string => {
    let out = value;
    for (const [token, replacement] of Object.entries(replacements)) {
      out = out.split(token).join(replacement);
    }
    return out;
  };
  return buttons.map((btn) => {
    const next: YoutubeCtaButton = { ...btn, text: apply(btn.text) };
    if (typeof btn.url === 'string') next.url = apply(btn.url);
    if (typeof btn.callback_data === 'string') next.callback_data = apply(btn.callback_data);
    if (btn.web_app && typeof btn.web_app.url === 'string') {
      next.web_app = { ...btn.web_app, url: apply(btn.web_app.url) };
    }
    if (btn.copy_text && typeof btn.copy_text.text === 'string') {
      next.copy_text = { ...btn.copy_text, text: apply(btn.copy_text.text) };
    }
    return next;
  });
}

/**
 * Normalizes a JSON string or button array for storage in `buttons_json`.
 */
export function serializeYoutubeButtons(raw: unknown): string {
  const buttons = parseYoutubeButtons(raw);
  return buttons.length > 0 ? JSON.stringify(buttons) : '[]';
}
