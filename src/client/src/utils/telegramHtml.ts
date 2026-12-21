/**
 * Pure helpers for Telegram HTML & Bot API 10.1+ Rich Message (Article)
 * formatting: wrap/unwrap tags, headings, lists/checklists, tables, inline
 * images, LaTeX math blocks, details accordions, dividers, and strict
 * safe-subset HTML sanitization for live preview.
 * @module utils/telegramHtml
 */

export type TelegramFormatTag =
  | 'b'
  | 'i'
  | 'u'
  | 's'
  | 'mark'
  | 'sub'
  | 'sup'
  | 'code'
  | 'pre'
  | 'tg-spoiler'
  | 'blockquote'
  | 'aside'
  | 'footer'
  | 'h1'
  | 'h2'
  | 'h3'
  | 'p'
  | 'tg-math'
  | 'tg-math-block';

export interface SelectionEditResult {
  value: string;
  selectionStart: number;
  selectionEnd: number;
}

const RICH_ARTICLE_TAG_RE =
  /<\/?(?:h[1-6]|p|ul|ol|li|table|thead|tbody|tr|th|td|hr|footer|aside|figure|figcaption|img|video|audio|details|summary|mark|sub|sup|tg-math|tg-math-block|input)\b/i;

/**
 * Returns true when `value` uses Telegram Bot API 10.1+ Rich Message
 * (Article) tags or exceeds the 4096-character standard message limit.
 */
export function isRichArticleHtml(value: string): boolean {
  if (!value) return false;
  return value.length > 4096 || RICH_ARTICLE_TAG_RE.test(value);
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

  if (
    selected.startsWith(open) &&
    selected.endsWith(close) &&
    selected.length >= open.length + close.length
  ) {
    const inner = selected.slice(open.length, selected.length - close.length);
    return {
      value: `${before}${inner}${after}`,
      selectionStart: start,
      selectionEnd: start + inner.length,
    };
  }

  if (before.endsWith(open) && after.startsWith(close)) {
    const newBefore = before.slice(0, before.length - open.length);
    const newAfter = after.slice(close.length);
    return {
      value: `${newBefore}${selected}${newAfter}`,
      selectionStart: newBefore.length,
      selectionEnd: newBefore.length + selected.length,
    };
  }

  const wrapped = `${open}${selected}${close}`;
  return {
    value: `${before}${wrapped}${after}`,
    selectionStart: start + open.length,
    selectionEnd: start + open.length + selected.length,
  };
}

/**
 * Inserts a raw snippet at the selection, optionally placing the caret at
 * `caretOffset` inside the snippet.
 */
export function insertTelegramSnippet(
  value: string,
  selectionStart: number,
  selectionEnd: number,
  snippet: string,
  caretOffset?: number,
): SelectionEditResult {
  const start = Math.max(0, Math.min(selectionStart, value.length));
  const end = Math.max(start, Math.min(selectionEnd, value.length));
  const before = value.slice(0, start);
  const after = value.slice(end);
  const pos = start + (caretOffset ?? snippet.length);
  return {
    value: `${before}${snippet}${after}`,
    selectionStart: pos,
    selectionEnd: pos,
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
  const selected = value.slice(start, end);

  let href = rawUrl.trim();
  if (href && !/^(https?:\/\/|tg:\/\/|mailto:|#)/i.test(href)) {
    href = `https://${href}`;
  }
  const safeHref = href.replace(/"/g, '&quot;');
  const label = (rawLabel ?? selected).trim() || href;
  return insertTelegramSnippet(value, start, end, `<a href="${safeHref}">${label}</a>`);
}

/**
 * Converts selected lines (or inserts a starter list) into a Telegram Rich
 * Message `<ul>`, `<ol>`, or checkbox list.
 */
export function insertTelegramList(
  value: string,
  selectionStart: number,
  selectionEnd: number,
  kind: 'ul' | 'ol' | 'checklist',
): SelectionEditResult {
  const start = Math.max(0, Math.min(selectionStart, value.length));
  const end = Math.max(start, Math.min(selectionEnd, value.length));
  const selected = value.slice(start, end).trim();
  const lines = selected
    ? selected
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean)
    : ['Madde 1', 'Madde 2'];

  const tag = kind === 'ol' ? 'ol' : 'ul';
  const items = lines
    .map((line) =>
      kind === 'checklist'
        ? `<li><input type="checkbox">${line}</li>`
        : `<li>${line}</li>`,
    )
    .join('\n');
  const snippet = `<${tag}>\n${items}\n</${tag}>`;
  return insertTelegramSnippet(value, start, end, snippet);
}

/**
 * Inserts a Telegram Rich Message table with the requested dimensions.
 */
export function insertTelegramTable(
  value: string,
  selectionStart: number,
  selectionEnd: number,
  rows: number,
  cols: number,
): SelectionEditResult {
  const safeRows = Math.max(1, Math.min(12, Math.round(rows)));
  const safeCols = Math.max(1, Math.min(6, Math.round(cols)));
  const headerCells = Array.from({ length: safeCols }, (_, i) => `<th>Başlık ${i + 1}</th>`).join(
    '',
  );
  const bodyRows = Array.from({ length: safeRows }, (_, r) => {
    const cells = Array.from(
      { length: safeCols },
      (_, c) => `<td>Değer ${r + 1}.${c + 1}</td>`,
    ).join('');
    return `<tr>${cells}</tr>`;
  }).join('\n');
  const snippet = `<table bordered striped>\n<tr>${headerCells}</tr>\n${bodyRows}\n</table>`;
  return insertTelegramSnippet(value, selectionStart, selectionEnd, snippet);
}

/**
 * Inserts an inline image block (`<img>` or `<figure>`) for `sendRichMessage`.
 */
export function insertTelegramImage(
  value: string,
  selectionStart: number,
  selectionEnd: number,
  rawUrl: string,
  caption?: string,
): SelectionEditResult {
  let src = rawUrl.trim();
  if (src && !/^https?:\/\//i.test(src)) {
    src = `https://${src}`;
  }
  const safeSrc = src.replace(/"/g, '&quot;');
  const cleanCaption = (caption ?? '').trim();
  const snippet = cleanCaption
    ? `<figure><img src="${safeSrc}"/><figcaption>${cleanCaption}</figcaption></figure>`
    : `<img src="${safeSrc}"/>`;
  return insertTelegramSnippet(value, selectionStart, selectionEnd, snippet);
}

/**
 * Inserts a LaTeX mathematical expression (`<tg-math>` or `<tg-math-block>`).
 */
export function insertTelegramMath(
  value: string,
  selectionStart: number,
  selectionEnd: number,
  latex: string,
  block: boolean,
): SelectionEditResult {
  const formula = latex.trim() || 'E = mc^2';
  const tag = block ? 'tg-math-block' : 'tg-math';
  return insertTelegramSnippet(value, selectionStart, selectionEnd, `<${tag}>${formula}</${tag}>`);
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
  'mark',
  'sub',
  'sup',
  'code',
  'pre',
  'blockquote',
  'aside',
  'footer',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'p',
  'br',
  'hr',
  'ul',
  'ol',
  'li',
  'table',
  'thead',
  'tbody',
  'tr',
  'th',
  'td',
  'caption',
  'details',
  'summary',
  'figure',
  'figcaption',
  'cite',
  'img',
  'tg-spoiler',
  'tg-math',
  'tg-math-block',
  'input',
  'a',
]);

/**
 * Sanitizes Telegram HTML & Rich Message Article HTML into a strict safe
 * subset for live preview rendering. Any disallowed tag or unsafe protocol
 * is escaped as plain text.
 */
export function sanitizeTelegramPreviewHtml(input: string): string {
  if (!input) return '';

  const tokenRegex = /(<\/?[a-zA-Z][a-zA-Z0-9-]*\b[^>]*>)/g;
  const parts = input.split(tokenRegex);

  return parts
    .map((part) => {
      if (!part.startsWith('<') || !part.endsWith('>')) {
        return part.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
      }

      const tagMatch = part.match(/^<(\/)?([a-zA-Z][a-zA-Z0-9-]*)([\s\S]*?)(\/)?>$/);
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

      if (tagName === 'tg-math') {
        return isClosing ? '</span>' : '<span class="tg-preview-math">';
      }

      if (tagName === 'tg-math-block') {
        return isClosing ? '</div>' : '<div class="tg-preview-math-block">';
      }

      if (tagName === 'input') {
        if (isClosing) return '';
        const isCheckbox = /\btype\s*=\s*["']?checkbox["']?/i.test(attrs);
        if (!isCheckbox) return '';
        const checked = /\bchecked\b/i.test(attrs) ? ' checked' : '';
        return `<input type="checkbox"${checked} disabled /> `;
      }

      if (tagName === 'img') {
        if (isClosing) return '';
        const srcMatch = attrs.match(/\bsrc\s*=\s*(?:"([^"]*)"|'([^']*)')/i);
        const src = (srcMatch?.[1] ?? srcMatch?.[2] ?? '').trim();
        if (!/^https?:\/\//i.test(src)) return '';
        const safeSrc = src.replace(/"/g, '&quot;');
        return `<img src="${safeSrc}" alt="" />`;
      }

      if (tagName === 'a') {
        if (isClosing) return '</a>';
        const hrefMatch = attrs.match(/\bhref\s*=\s*(?:"([^"]*)"|'([^']*)')/i);
        const href = (hrefMatch?.[1] ?? hrefMatch?.[2] ?? '').trim();
        if (!/^(https?:\/\/|tg:\/\/|mailto:|#)/i.test(href)) {
          return '<a>';
        }
        const safeHref = href.replace(/"/g, '&quot;');
        return `<a href="${safeHref}" target="_blank" rel="noopener noreferrer">`;
      }

      if (tagName === 'hr' || tagName === 'br') {
        return `<${tagName}/>`;
      }

      if (tagName === 'details') {
        if (isClosing) return '</details>';
        return /\bopen\b/i.test(attrs) ? '<details open>' : '<details>';
      }

      if (tagName === 'blockquote') {
        if (isClosing) return '</blockquote>';
        return /\bexpandable\b/i.test(attrs) ? '<blockquote expandable>' : '<blockquote>';
      }

      return isClosing ? `</${tagName}>` : `<${tagName}>`;
    })
    .join('');
}

/**
 * Converts stored Telegram HTML into safe visual editor HTML for `contentEditable`.
 * Plain newlines outside block tags become `<br>` so line breaks render naturally.
 */
export function telegramHtmlToEditorHtml(telegramHtml: string): string {
  if (!telegramHtml) return '';
  const safe = sanitizeTelegramPreviewHtml(telegramHtml);
  // Preserve explicit newlines between inline text as <br>, avoiding extra <br> right after block boundaries
  return safe
    .replace(/(<\/(?:h[1-6]|p|ul|ol|li|table|tr|th|td|blockquote|aside|footer|details|figure|pre|div)>|<hr\/>)\n/gi, '$1')
    .replace(/\n(<(?:h[1-6]|p|ul|ol|li|table|tr|th|td|blockquote|aside|footer|details|figure|pre|div|hr)\b)/gi, '$1')
    .replace(/\n/g, '<br/>');
}

function escapeTextNode(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function serializeChildNodes(node: Node): string {
  let out = '';
  node.childNodes.forEach((child) => {
    out += serializeNodeToTelegramHtml(child);
  });
  return out;
}

/**
 * Serializes a live `contentEditable` DOM subtree into clean, valid Telegram
 * Bot API HTML (normal HTML or Bot API 10.1+ `sendRichMessage` HTML).
 */
export function serializeNodeToTelegramHtml(node: Node): string {
  if (node.nodeType === 3) {
    // TEXT_NODE
    return escapeTextNode(node.textContent ?? '');
  }
  if (node.nodeType !== 1) return '';

  const el = node as HTMLElement;
  const tag = el.tagName.toLowerCase();

  if (tag === 'br') return '\n';
  if (tag === 'hr') return '\n<hr/>\n';

  if (tag === 'img') {
    const src = (el.getAttribute('src') ?? '').trim();
    if (!/^https?:\/\//i.test(src)) return '';
    return `<img src="${src.replace(/"/g, '&quot;')}"/>`;
  }

  if (tag === 'input') {
    if (el.getAttribute('type') === 'checkbox') {
      const checked = (el as HTMLInputElement).checked || el.hasAttribute('checked');
      return checked ? '<input type="checkbox" checked>' : '<input type="checkbox">';
    }
    return '';
  }

  if (tag === 'span') {
    const inner = serializeChildNodes(el);
    if (el.classList.contains('tg-preview-spoiler')) {
      return inner ? `<tg-spoiler>${inner}</tg-spoiler>` : '';
    }
    if (el.classList.contains('tg-preview-math')) {
      return inner ? `<tg-math>${inner}</tg-math>` : '';
    }
    // Map browser-generated inline styles (e.g. from execCommand) to Telegram tags
    const fw = el.style?.fontWeight;
    const fs = el.style?.fontStyle;
    const td = el.style?.textDecoration || el.style?.textDecorationLine;
    let wrapped = inner;
    if (fw === 'bold' || Number(fw) >= 600) wrapped = `<b>${wrapped}</b>`;
    if (fs === 'italic') wrapped = `<i>${wrapped}</i>`;
    if (td?.includes('underline')) wrapped = `<u>${wrapped}</u>`;
    if (td?.includes('line-through')) wrapped = `<s>${wrapped}</s>`;
    return wrapped;
  }

  if (tag === 'div') {
    if (el.classList.contains('tg-preview-math-block')) {
      const inner = (el.textContent ?? '').trim();
      return inner ? `<tg-math-block>${escapeTextNode(inner)}</tg-math-block>` : '';
    }
    const inner = serializeChildNodes(el);
    if (!inner) return '\n';
    // Browser inserts <div> on Enter in contentEditable -> separate lines cleanly
    const prev = el.previousSibling;
    const prefix = prev && !(prev.nodeType === 1 && (prev as HTMLElement).tagName.toLowerCase() === 'br') ? '\n' : '';
    return `${prefix}${inner}`;
  }

  const inner = serializeChildNodes(el);

  switch (tag) {
    case 'b':
    case 'strong':
      return inner ? `<b>${inner}</b>` : '';
    case 'i':
    case 'em':
      return inner ? `<i>${inner}</i>` : '';
    case 'u':
    case 'ins':
      return inner ? `<u>${inner}</u>` : '';
    case 's':
    case 'strike':
    case 'del':
      return inner ? `<s>${inner}</s>` : '';
    case 'mark':
    case 'sub':
    case 'sup':
    case 'code':
    case 'pre':
    case 'aside':
    case 'footer':
    case 'summary':
    case 'figcaption':
    case 'cite':
    case 'h1':
    case 'h2':
    case 'h3':
    case 'h4':
    case 'h5':
    case 'h6':
      return inner ? `<${tag}>${inner}</${tag}>` : '';
    case 'p': {
      const trimmed = inner.replace(/^\n+|\n+$/g, '');
      return trimmed ? `${el.previousSibling ? '\n' : ''}${trimmed}` : '';
    }
    case 'blockquote': {
      if (!inner) return '';
      return el.hasAttribute('expandable')
        ? `<blockquote expandable>${inner}</blockquote>`
        : `<blockquote>${inner}</blockquote>`;
    }
    case 'details':
      return inner ? (el.hasAttribute('open') ? `<details open>${inner}</details>` : `<details>${inner}</details>`) : '';
    case 'figure':
      return inner ? `<figure>${inner}</figure>` : '';
    case 'ul':
    case 'ol':
      return inner ? `<${tag}>\n${inner}</${tag}>` : '';
    case 'li':
      return `<li>${inner.trim()}</li>\n`;
    case 'table':
      return inner ? `<table bordered striped>\n${inner}</table>` : '';
    case 'thead':
    case 'tbody':
      return inner;
    case 'tr':
      return inner ? `<tr>${inner}</tr>\n` : '';
    case 'th':
    case 'td':
      return `<${tag}>${inner.trim()}</${tag}>`;
    case 'a': {
      const href = (el.getAttribute('href') ?? '').trim();
      if (!href || !/^(https?:\/\/|tg:\/\/|mailto:|#)/i.test(href)) return inner;
      return `<a href="${href.replace(/"/g, '&quot;')}">${inner || href}</a>`;
    }
    default:
      return inner;
  }
}

/**
 * Serializes the root `contentEditable` element into clean Telegram HTML.
 */
export function serializeEditorRootToTelegramHtml(root: HTMLElement): string {
  const raw = serializeChildNodes(root);
  return raw.replace(/\n{3,}/g, '\n\n').replace(/^\n+|\n+$/g, '');
}
