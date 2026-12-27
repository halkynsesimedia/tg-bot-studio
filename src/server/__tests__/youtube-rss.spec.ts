import { describe, expect, it } from 'bun:test';
import { mkdtemp, rm, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  buildYoutubeVideoSendOptions,
  extractChannelIdFromHtml,
  extractChannelIdFromInput,
  isFeedDueForCheck,
  isJpegBytes,
  isVideoCoverFetchError,
  isWithinActiveWindow,
  parseYoutubeAtomFeed,
  parseYoutubeButtons,
  renderYoutubeButtons,
  renderYoutubeTemplate,
  serializeYoutubeButtons,
  youtubeVideoImageCandidates,
} from '../modules/youtube-rss/youtube-rss.util';
import {
  buildYtDlpArgs,
  qualityFallbackChain,
} from '../modules/youtube-rss/cobalt-downloader.util';
import {
  cleanupStagedVideo,
  getStagedVideo,
  stageDraftVideo,
  sweepExpiredStagedVideos,
} from '../modules/youtube-rss/video-staging.util';

const SAMPLE_UC = 'UC_x5XG1OV2P6uZZ5FSM9Ttw';

describe('youtube-rss channel ID extraction', () => {
  it('accepts direct UC channel IDs and canonical channel URLs', () => {
    expect(extractChannelIdFromInput(SAMPLE_UC)).toEqual({ channelId: SAMPLE_UC });
    expect(extractChannelIdFromInput(`https://www.youtube.com/channel/${SAMPLE_UC}`)).toEqual({
      channelId: SAMPLE_UC,
    });
    expect(
      extractChannelIdFromInput(`https://www.youtube.com/feeds/videos.xml?channel_id=${SAMPLE_UC}`),
    ).toEqual({ channelId: SAMPLE_UC });
  });

  it('returns resolveUrl for @handle and custom channel URLs', () => {
    expect(extractChannelIdFromInput('@GoogleDevelopers')).toEqual({
      resolveUrl: 'https://www.youtube.com/@GoogleDevelopers',
    });
    expect(extractChannelIdFromInput('https://youtube.com/@GoogleDevelopers/')).toEqual({
      resolveUrl: 'https://www.youtube.com/@GoogleDevelopers',
    });
    expect(extractChannelIdFromInput('https://example.com/@nope')).toEqual({});
  });

  it('extracts channel ID from YouTube channel page HTML', () => {
    const html = `<html><head><link rel="canonical" href="https://www.youtube.com/channel/${SAMPLE_UC}"></head></html>`;
    expect(extractChannelIdFromHtml(html)).toBe(SAMPLE_UC);
    const jsonHtml = `<script>var x = {"externalId":"${SAMPLE_UC}"};</script>`;
    expect(extractChannelIdFromHtml(jsonHtml)).toBe(SAMPLE_UC);
  });
});

describe('youtube-rss Atom XML parser', () => {
  it('parses channel title, entries, entities, thumbnails, and Shorts flag', () => {
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
<feed xmlns:yt="http://www.youtube.com/xml/schemas/2015" xmlns:media="http://search.yahoo.com/mrss/" xmlns="http://www.w3.org/2005/Atom">
  <title>Tech &amp; Code</title>
  <entry>
    <yt:videoId>abc12345678</yt:videoId>
    <title>Node &lt;22&gt; &amp; Bun Tips</title>
    <link rel="alternate" href="https://www.youtube.com/watch?v=abc12345678"/>
    <published>2026-12-15T18:00:00+00:00</published>
    <media:group>
      <media:thumbnail url="https://i1.ytimg.com/vi/abc12345678/hqdefault.jpg"/>
      <media:description>Fast &amp; clean guide</media:description>
    </media:group>
  </entry>
  <entry>
    <yt:videoId>short123456</yt:videoId>
    <title>Quick Short</title>
    <link rel="alternate" href="https://www.youtube.com/shorts/short123456"/>
    <published>2026-12-15T17:00:00+00:00</published>
  </entry>
</feed>`;

    const parsed = parseYoutubeAtomFeed(xml);
    expect(parsed.channelTitle).toBe('Tech & Code');
    expect(parsed.entries).toHaveLength(2);
    expect(parsed.entries[0]).toEqual({
      videoId: 'abc12345678',
      title: 'Node <22> & Bun Tips',
      videoUrl: 'https://www.youtube.com/watch?v=abc12345678',
      thumbnailUrl: 'https://i1.ytimg.com/vi/abc12345678/hqdefault.jpg',
      publishedAt: '2026-12-15T18:00:00+00:00',
      description: 'Fast & clean guide',
      isShort: false,
    });
    expect(parsed.entries[1].isShort).toBe(true);
    expect(parsed.entries[1].thumbnailUrl).toBe('https://i.ytimg.com/vi/short123456/hqdefault.jpg');
  });
});

describe('youtube-rss active window and polling schedule', () => {
  it('treats empty window as 24/7', () => {
    expect(isWithinActiveWindow(new Date('2026-12-15T06:00:00Z'), null, null, 'Europe/Istanbul')).toBe(
      true,
    );
  });

  it('evaluates evening window in Europe/Istanbul (UTC+3)', () => {
    // 16:00 UTC = 19:00 Europe/Istanbul -> inside 18:00-23:59
    expect(
      isWithinActiveWindow(new Date('2026-12-15T16:00:00Z'), '18:00', '23:59', 'Europe/Istanbul'),
    ).toBe(true);
    // 10:00 UTC = 13:00 Europe/Istanbul -> outside 18:00-23:59
    expect(
      isWithinActiveWindow(new Date('2026-12-15T10:00:00Z'), '18:00', '23:59', 'Europe/Istanbul'),
    ).toBe(false);
  });

  it('supports overnight windows (e.g. 22:00-02:00)', () => {
    // 20:30 UTC = 23:30 Istanbul -> inside
    expect(
      isWithinActiveWindow(new Date('2026-12-15T20:30:00Z'), '22:00', '02:00', 'Europe/Istanbul'),
    ).toBe(true);
    // 22:30 UTC = 01:30 Istanbul -> inside
    expect(
      isWithinActiveWindow(new Date('2026-12-15T22:30:00Z'), '22:00', '02:00', 'Europe/Istanbul'),
    ).toBe(true);
    // 12:00 UTC = 15:00 Istanbul -> outside
    expect(
      isWithinActiveWindow(new Date('2026-12-15T12:00:00Z'), '22:00', '02:00', 'Europe/Istanbul'),
    ).toBe(false);
  });

  it('checks per-channel interval and active flag', () => {
    const now = new Date('2026-12-15T17:00:00Z'); // 20:00 Istanbul
    const base = {
      isActive: 1,
      checkIntervalMinutes: 30,
      activeFrom: '18:00',
      activeTo: '23:59',
      timezone: 'Europe/Istanbul',
      lastCheckedAt: '2026-12-15T16:40:00Z', // 20 min ago -> not due yet
    };
    expect(isFeedDueForCheck(base, now)).toBe(false);
    expect(isFeedDueForCheck({ ...base, lastCheckedAt: '2026-12-15T16:25:00Z' }, now)).toBe(true);
    expect(isFeedDueForCheck({ ...base, isActive: 0, lastCheckedAt: null }, now)).toBe(false);
  });
});

describe('youtube-rss template rendering', () => {
  it('escapes HTML entities in dynamic values while preserving template tags', () => {
    const rendered = renderYoutubeTemplate('🎬 <b>{{title}}</b> ({{channel}})\n{{url}}', {
      title: 'A < B & C > D',
      channel: 'Dev & Ops',
      url: 'https://www.youtube.com/watch?v=abc12345678',
      videoId: 'abc12345678',
    });
    expect(rendered).toBe(
      '🎬 <b>A &lt; B &amp; C &gt; D</b> (Dev &amp; Ops)\nhttps://www.youtube.com/watch?v=abc12345678',
    );
  });
});

describe('youtube-rss yt-dlp video downloader helpers', () => {
  it('builds quality fallback ladder from requested resolution down to 360p', () => {
    expect(qualityFallbackChain('720')).toEqual(['720', '480', '360']);
    expect(qualityFallbackChain('360')).toEqual(['360']);
  });

  it('constructs yt-dlp args preferring H.264 MP4 with optional cookies', () => {
    const args = buildYtDlpArgs(
      'https://www.youtube.com/watch?v=LtScILd9-oI',
      '720',
      50_000_000,
      '/tmp/test.mp4',
      '/app/cookies.txt',
    );
    expect(args).toContain('--js-runtimes');
    expect(args).toContain('bun');
    expect(args).toContain('--remote-components');
    expect(args).toContain('ejs:github');
    expect(args).toContain('--merge-output-format');
    expect(args).toContain('mp4');
    expect(args).toContain('--max-filesize');
    expect(args).toContain('50000000');
    expect(args).toContain('--cookies');
    expect(args).toContain('/app/cookies.txt');
    expect(args[args.length - 1]).toBe('https://www.youtube.com/watch?v=LtScILd9-oI');
  });

  it('stages, replaces, cleans up, and expires temporary video files with zero leftovers', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'yt-stage-test-'));
    try {
      const src1 = join(dir, 'raw1.mp4');
      await writeFile(src1, 'fake-360p-video-bytes');
      const staged1 = await stageDraftVideo(
        'draft-1',
        { filePath: src1, sizeBytes: 21, quality: '360', source: 'yt-dlp', cleanup: async () => {} },
        dir,
      );
      expect(staged1.meta.quality).toBe('360');
      const loaded1 = await getStagedVideo('draft-1', dir);
      expect(loaded1?.meta.sizeBytes).toBe(21);

      // Re-preparing with 720p replaces the old file cleanly
      const src2 = join(dir, 'raw2.mp4');
      await writeFile(src2, 'fake-720p-larger-video-bytes');
      await stageDraftVideo(
        'draft-1',
        { filePath: src2, sizeBytes: 28, quality: '720', source: 'yt-dlp', cleanup: async () => {} },
        dir,
      );
      const loaded2 = await getStagedVideo('draft-1', dir);
      expect(loaded2?.meta.quality).toBe('720');
      expect(loaded2?.meta.sizeBytes).toBe(28);

      // Explicit cleanup removes all files
      await cleanupStagedVideo('draft-1', dir);
      expect(await getStagedVideo('draft-1', dir)).toBeNull();

      // Expired files are swept automatically
      const src3 = join(dir, 'raw3.mp4');
      await writeFile(src3, 'stale-video');
      const staged3 = await stageDraftVideo(
        'draft-old',
        { filePath: src3, sizeBytes: 11, quality: '360', source: 'cobalt', cleanup: async () => {} },
        dir,
      );
      const oldDate = new Date(Date.now() - 10_000);
      await utimes(staged3.filePath, oldDate, oldDate);
      const removed = await sweepExpiredStagedVideos(1_000, dir);
      expect(removed).toBeGreaterThanOrEqual(1);
      expect(await getStagedVideo('draft-old', dir)).toBeNull();
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});

describe('youtube-rss video cover options', () => {
  it('attaches cover URL when thumbnail is enabled and valid HTTP(S)', () => {
    expect(
      buildYoutubeVideoSendOptions({
        caption: '<b>New Video</b>',
        captionFits: true,
        includeThumbnail: true,
        thumbnailUrl: 'https://i1.ytimg.com/vi/abc12345678/hqdefault.jpg',
      }),
    ).toEqual({
      caption: '<b>New Video</b>',
      parse_mode: 'HTML',
      cover: 'https://i1.ytimg.com/vi/abc12345678/hqdefault.jpg',
      supports_streaming: true,
    });
  });

  it('omits cover when disabled, missing, non-HTTP, or retrying without cover', () => {
    expect(
      buildYoutubeVideoSendOptions({
        caption: '<b>New Video</b>',
        captionFits: true,
        includeThumbnail: false,
        thumbnailUrl: 'https://i1.ytimg.com/vi/abc12345678/hqdefault.jpg',
      }),
    ).toEqual({
      caption: '<b>New Video</b>',
      parse_mode: 'HTML',
      supports_streaming: true,
    });

    expect(
      buildYoutubeVideoSendOptions({
        caption: 'Long text',
        captionFits: false,
        includeThumbnail: true,
        thumbnailUrl: 'https://i1.ytimg.com/vi/abc12345678/hqdefault.jpg',
      }),
    ).toEqual({
      cover: 'https://i1.ytimg.com/vi/abc12345678/hqdefault.jpg',
      supports_streaming: true,
    });

    expect(
      buildYoutubeVideoSendOptions({
        caption: 'No cover retry',
        captionFits: true,
        includeThumbnail: true,
        thumbnailUrl: 'https://i1.ytimg.com/vi/abc12345678/hqdefault.jpg',
        useCover: false,
      }).cover,
    ).toBeUndefined();

    expect(
      buildYoutubeVideoSendOptions({
        caption: 'Bad URL',
        captionFits: true,
        includeThumbnail: true,
        thumbnailUrl: 'ftp://example.com/thumb.jpg',
      }).cover,
    ).toBeUndefined();

    expect(
      buildYoutubeVideoSendOptions({
        caption: 'Null URL',
        captionFits: true,
        includeThumbnail: true,
        thumbnailUrl: null,
      }).cover,
    ).toBeUndefined();
  });

  it('identifies Telegram cover fetch errors without masking unrelated failures', () => {
    expect(
      isVideoCoverFetchError(new Error('400: Bad Request: failed to get HTTP URL content')),
    ).toBe(true);
    expect(isVideoCoverFetchError(new Error('400: Bad Request: wrong cover file'))).toBe(true);
    expect(isVideoCoverFetchError(new Error('400: Bad Request: PHOTO_INVALID_DIMENSIONS'))).toBe(
      true,
    );
    expect(isVideoCoverFetchError(new Error('400: Bad Request: wrong thumbnail'))).toBe(true);
    expect(isVideoCoverFetchError(new Error('403: Forbidden: bot was kicked from the group'))).toBe(
      false,
    );
  });

  it('validates JPEG magic bytes and builds ordered YouTube image candidates', () => {
    expect(isJpegBytes(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]))).toBe(true);
    expect(isJpegBytes(new Uint8Array([0x89, 0x50, 0x4e, 0x47]))).toBe(false);
    expect(isJpegBytes(new Uint8Array([0xff, 0xd8]))).toBe(false);

    const images = youtubeVideoImageCandidates(
      'abc12345678',
      'https://i1.ytimg.com/vi/abc12345678/hqdefault.jpg',
    );
    expect(images.thumbnailUrl).toBe('https://i.ytimg.com/vi/abc12345678/mqdefault.jpg');
    expect(images.coverCandidates[0]).toBe('https://i.ytimg.com/vi/abc12345678/maxresdefault.jpg');
    expect(images.coverCandidates).toContain('https://i.ytimg.com/vi/abc12345678/hqdefault.jpg');

    const fakeCover = { tag: 'cover-file' };
    const fakeThumb = { tag: 'thumb-file' };
    expect(
      buildYoutubeVideoSendOptions({
        caption: '<b>Hi</b>',
        captionFits: true,
        includeThumbnail: true,
        thumbnailUrl: 'https://i1.ytimg.com/vi/abc12345678/hqdefault.jpg',
        cover: fakeCover,
        thumbnail: fakeThumb,
      }),
    ).toEqual({
      caption: '<b>Hi</b>',
      parse_mode: 'HTML',
      cover: fakeCover,
      thumbnail: fakeThumb,
      supports_streaming: true,
    });
  });
});

describe('youtube-rss CTA buttons', () => {
  it('parses flat and 2D button arrays while dropping invalid entries', () => {
    expect(
      parseYoutubeButtons(
        JSON.stringify([
          [{ text: '  Watch  ', url: 'https://youtube.com/watch?v=abc' }],
          { text: 'Missing action' },
          { text: 'Copy', copy_text: { text: 'ABC' } },
          { text: '', url: 'https://example.com' },
        ]),
      ),
    ).toEqual([
      { text: 'Watch', url: 'https://youtube.com/watch?v=abc' },
      { text: 'Copy', copy_text: { text: 'ABC' } },
    ]);
    expect(parseYoutubeButtons('not-json')).toEqual([]);
    expect(serializeYoutubeButtons([{ text: 'Watch', url: '{{url}}' }])).toBe(
      '[{"text":"Watch","url":"{{url}}"}]',
    );
    expect(serializeYoutubeButtons([])).toBe('[]');
  });

  it('renders placeholders in CTA buttons without HTML-escaping', () => {
    const rendered = renderYoutubeButtons(
      [
        {
          text: 'Watch {{title}}',
          url: '{{url}}&t=10',
        },
        {
          text: 'Channel: {{channel}}',
          callback_data: 'open:{{videoId}}',
        },
      ],
      {
        title: 'A & B',
        url: 'https://www.youtube.com/watch?v=abc12345678',
        channel: 'Dev & Ops',
        videoId: 'abc12345678',
      },
    );
    expect(rendered).toEqual([
      {
        text: 'Watch A & B',
        url: 'https://www.youtube.com/watch?v=abc12345678&t=10',
      },
      {
        text: 'Channel: Dev & Ops',
        callback_data: 'open:abc12345678',
      },
    ]);
  });

  it('attaches reply_markup to sendVideo options when provided', () => {
    const markup = { inline_keyboard: [[{ text: 'Watch', url: 'https://youtu.be/abc' }]] };
    expect(
      buildYoutubeVideoSendOptions({
        caption: '<b>Hi</b>',
        captionFits: true,
        includeThumbnail: false,
        thumbnailUrl: null,
        replyMarkup: markup,
      }),
    ).toEqual({
      caption: '<b>Hi</b>',
      parse_mode: 'HTML',
      reply_markup: markup,
      supports_streaming: true,
    });
  });
});
