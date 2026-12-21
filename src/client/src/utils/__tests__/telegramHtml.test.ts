import { describe, expect, it } from 'bun:test';
import {
  insertTelegramImage,
  insertTelegramLink,
  insertTelegramList,
  insertTelegramMath,
  insertTelegramTable,
  isRichArticleHtml,
  sanitizeTelegramPreviewHtml,
  toggleTelegramTag,
} from '../telegramHtml';

describe('telegramHtml rich-text & Article helpers', () => {
  it('wraps and unwraps selected text cleanly', () => {
    const wrapped = toggleTelegramTag('Merhaba dünya', 8, 13, 'b');
    expect(wrapped.value).toBe('Merhaba <b>dünya</b>');
    const unwrapped = toggleTelegramTag(
      wrapped.value,
      wrapped.selectionStart,
      wrapped.selectionEnd,
      'b',
    );
    expect(unwrapped.value).toBe('Merhaba dünya');
  });

  it('inserts bullet lists, checklists, tables, images, and LaTeX math blocks', () => {
    const list = insertTelegramList('Bir\nİki', 0, 7, 'checklist');
    expect(list.value).toContain('<input type="checkbox">Bir');
    expect(isRichArticleHtml(list.value)).toBe(true);

    const tbl = insertTelegramTable('', 0, 0, 2, 2);
    expect(tbl.value).toContain('<table bordered striped>');
    expect(tbl.value).toContain('<th>Başlık 1</th>');

    const img = insertTelegramImage('', 0, 0, 'example.com/a.jpg', 'Kapak');
    expect(img.value).toBe('<figure><img src="https://example.com/a.jpg"/><figcaption>Kapak</figcaption></figure>');

    const math = insertTelegramMath('', 0, 0, 'a^2 + b^2 = c^2', true);
    expect(math.value).toBe('<tg-math-block>a^2 + b^2 = c^2</tg-math-block>');
  });

  it('inserts Telegram HTML links with https fallback', () => {
    const res = insertTelegramLink('Detaylar burada', 9, 15, 'example.com/news');
    expect(res.value).toBe('Detaylar <a href="https://example.com/news">burada</a>');
  });

  it('sanitizes preview HTML strictly while preserving safe Article elements', () => {
    const safe = sanitizeTelegramPreviewHtml(
      '<h1>Başlık</h1><table bordered><tr><th>A</th></tr><tr><td>1</td></tr></table><tg-math-block>E=mc^2</tg-math-block><script>alert(1)</script><img src="javascript:evil()"/><img src="https://example.com/ok.png"/>',
    );
    expect(safe).toContain('<h1>Başlık</h1>');
    expect(safe).toContain('<table>');
    expect(safe).toContain('<div class="tg-preview-math-block">E=mc^2</div>');
    expect(safe).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
    expect(safe).not.toContain('javascript:');
    expect(safe).toContain('<img src="https://example.com/ok.png" alt="" />');
  });
});
