import { describe, expect, it } from 'bun:test';
import {
  insertTelegramLink,
  sanitizeTelegramPreviewHtml,
  toggleTelegramTag,
} from '../telegramHtml';

describe('telegramHtml rich-text helpers', () => {
  it('wraps and unwraps selected text cleanly', () => {
    const wrapped = toggleTelegramTag('Merhaba dünya', 8, 13, 'b');
    expect(wrapped.value).toBe('Merhaba <b>dünya</b>');
    expect(wrapped.selectionStart).toBe(11);
    expect(wrapped.selectionEnd).toBe(16);

    const unwrapped = toggleTelegramTag(
      wrapped.value,
      wrapped.selectionStart,
      wrapped.selectionEnd,
      'b',
    );
    expect(unwrapped.value).toBe('Merhaba dünya');
  });

  it('inserts empty tag pair with caret inside when nothing is selected', () => {
    const res = toggleTelegramTag('Test ', 5, 5, 'tg-spoiler');
    expect(res.value).toBe('Test <tg-spoiler></tg-spoiler>');
    expect(res.selectionStart).toBe(17);
    expect(res.selectionEnd).toBe(17);
  });

  it('inserts Telegram HTML links with https fallback', () => {
    const res = insertTelegramLink('Detaylar burada', 9, 15, 'example.com/news');
    expect(res.value).toBe('Detaylar <a href="https://example.com/news">burada</a>');
  });

  it('sanitizes preview HTML strictly and strips unsafe tags/protocols', () => {
    const safe = sanitizeTelegramPreviewHtml(
      '<b>Başlık</b> <tg-spoiler>sır</tg-spoiler> <script>alert(1)</script> <a href="javascript:evil()">bad</a> <a href="https://t.me/test">ok</a>',
    );
    expect(safe).toContain('<b>Başlık</b>');
    expect(safe).toContain('<span class="tg-preview-spoiler">sır</span>');
    expect(safe).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
    expect(safe).not.toContain('javascript:');
    expect(safe).toContain('<a href="https://t.me/test" target="_blank" rel="noopener noreferrer">ok</a>');
  });
});
