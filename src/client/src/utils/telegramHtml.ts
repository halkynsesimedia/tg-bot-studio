/**
 * Pure helpers for Telegram HTML rich-text formatting (wrap/unwrap selection,
 * link insertion, and strict safe-subset HTML sanitization for live preview).
 * @module utils/telegramHtml
 */

export type TelegramFormatTag =
  | 'b'
  | 'i'
  | 'u'
  | 's'
  | 'code'
  | 'pre'
  | 'tg-spoiler'
  | 'blockquote';

export interface SelectionEditResult {
  value: string;
  selectionStart: number;
  selectionEnd: number;
}

/**
 * Wraps (or unwraps if already wrapped) the selected range in `value` with
 * `<tag>...</tag>`, returning the updated text and new caret/selection bounds.
 */
export function toggleTelegramTag(
  value: string,
  selectionStart: number,
  selectionEnd: number,
  tag: TelegramFormatTag,
): SelectionEditResult {
  const open = `<${tag}>`;
  const close = `</${tag}>`;
  const start = Math.max(0, Math.min(selectionStart, value.length));
  const end = Math.max(start, Math.min(selectionEnd, value.length));
  const before = value.slice(0, start);
  const selected = value.slice(start, end);
  const after = value.slice(end);

  // Case 1: Selection itself starts and ends with the tag -> unwrap
  if (selected.startsWith(open) && selected.endsWith(close) && selected.length >= open.length + close.length) {
    const inner = selected.slice(open.length, selected.length - close.length);
    return {
      value: `${before}${inner}${after}`,
      selectionStart: start,
      selectionEnd: start + inner.length,
    };
  }

  // Case 2: Surrounding text already wraps the selection with the tag -> unwrap
  if (before.endsWith(open) && after.startsWith(close)) {
    const newBefore = before.slice(0, before.length - open.length);
    const newAfter = after.slice(close.length);
    return {
      value: `${newBefore}${selected}${newAfter}`,
      selectionStart: newBefore.length,
      selectionEnd: newBefore.length + selected.length,
    };
  }

  // Case 3: Wrap selection (or insert empty pair and place caret inside)
  const wrapped = `${open}${selected}${close}`;
  return {
    value: `${before}${wrapped}${after}`,
    selectionStart: start + open.length,
    selectionEnd: start + open.length + selected.length,
  };
}

/**
 * Inserts a Telegram HTML anchor `<a href="...">label</a>` at the selection.
 */
export function insertTelegramLink(
  value: string,
  selectionStart: number,
  selectionEnd: number,
  rawUrl: string,
  rawLabel?: string,
): SelectionEditResult {
  const start = Math.max(0, Math.min(selectionStart, value.length));
  const end = Math.max(start, Math.min(selectionEnd, value.length));
  const before = value.slice(0, start);
  const selected = value.slice(start, end);
  const after = value.slice(end);

  let href = rawUrl.trim();
  if (href && !/^(https?:\/\/|tg:\/\/|mailto:)/i.test(href)) {
    href = `https://${href}`;
  }
  const safeHref = href.replace(/"/g, '&quot;');
  const label = (rawLabel ?? selected).trim() || href;
  const snippet = `<a href="${safeHref}">${label}</a>`;

  return {
    value: `${before}${snippet}${after}`,
    selectionStart: start + snippet.length,
    selectionEnd: start + snippet.length,
  };
}

const ALLOWED_PREVIEW_TAGS = new Set([
  'b',
  'strong',
  'i',
  'em',
  'u',
  'ins',
  's',
  'strike',
  'del',
  'code',
  'pre',
  'blockquote',
  'tg-spoiler',
  'a',
]);

/**
 * Sanitizes Telegram HTML into a strict safe subset for live preview rendering.
 * Any disallowed tag or unsafe attribute/protocol is escaped as plain text.
 */
export function sanitizeTelegramPreviewHtml(input: string): string {
  if (!input) return '';

  // Tokenize HTML tags vs text chunks
  const tokenRegex = /(<\/?[a-zA-Z][a-zA-Z0-9-]*\b[^>]*>)/g;
  const parts = input.split(tokenRegex);

  return parts
    .map((part) => {
      if (!part.startsWith('<') || !part.endsWith('>')) {
        return part
          .replace(/&/g, '&amp;')
          .replace(/</g, '&lt;')
          .replace(/>/g, '&gt;');
      }

      const tagMatch = part.match(/^<(\/)?([a-zA-Z][a-zA-Z0-9-]*)([\s\S]*?)>$/);
      if (!tagMatch) {
        return part.replace(/</g, '&lt;').replace(/>/g, '&gt;');
      }

      const isClosing = Boolean(tagMatch[1]);
      const tagName = tagMatch[2].toLowerCase();
      const attrs = tagMatch[3] ?? '';

      if (!ALLOWED_PREVIEW_TAGS.has(tagName)) {
        return part.replace(/</g, '&lt;').replace(/>/g, '&gt;');
      }

      if (tagName === 'tg-spoiler') {
        return isClosing ? '</span>' : '<span class="tg-preview-spoiler">';
      }

      if (tagName === 'a') {
        if (isClosing) return '</a>';
        const hrefMatch = attrs.match(/\bhref\s*=\s*(?:"([^"]*)"|'([^']*)')/i);
        const href = (hrefMatch?.[1] ?? hrefMatch?.[2] ?? '').trim();
        if (!/^(https?:\/\/|tg:\/\/|mailto:)/i.test(href)) {
          return '<a>';
        }
        const safeHref = href.replace(/"/g, '&quot;');
        return `<a href="${safeHref}" target="_blank" rel="noopener noreferrer">`;
      }

      return isClosing ? `</${tagName}>` : `<${tagName}>`;
    })
    .join('');
}
