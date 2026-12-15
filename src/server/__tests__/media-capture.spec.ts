import { describe, expect, it } from 'bun:test';
import {
  extractTelegramMedia,
  parseAllowedUserIds,
} from '../modules/media-library/media-capture.util';

describe('media-library DM auto-capture helpers', () => {
  it('parses allowed Telegram user IDs from strings and arrays', () => {
    expect([...parseAllowedUserIds('123456789, 987654321\n555555')]).toEqual([
      '123456789',
      '987654321',
      '555555',
    ]);
    expect([...parseAllowedUserIds([123456789, 'invalid', '42'])]).toEqual(['123456789']);
  });

  it('extracts highest-resolution photo and uses first caption line as name', () => {
    const captured = extractTelegramMedia({
      caption: 'Yeni Kampanya Afişi\nİkinci satır açıklama',
      photo: [
        { file_id: 'small_id', file_size: 1000 },
        { file_id: 'large_id', file_size: 42000 },
      ],
    });
    expect(captured).toEqual({
      kind: 'photo',
      fileId: 'large_id',
      name: 'Yeni Kampanya Afişi',
      mimeType: 'image/jpeg',
      fileSize: 42000,
    });
  });

  it('prefers animation over Telegram document mirror', () => {
    const captured = extractTelegramMedia({
      animation: { file_id: 'anim_1', file_name: 'intro.mp4', mime_type: 'video/mp4', file_size: 5000 },
      document: { file_id: 'doc_mirror', file_name: 'intro.mp4', mime_type: 'video/mp4' },
    });
    expect(captured?.kind).toBe('animation');
    expect(captured?.fileId).toBe('anim_1');
    expect(captured?.name).toBe('intro.mp4');
  });

  it('returns null for text-only messages', () => {
    expect(extractTelegramMedia({})).toBeNull();
  });
});
