import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Alert,
  Box,
  Button,
  Chip,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Divider,
  FormControlLabel,
  IconButton,
  List,
  ListItemButton,
  ListItemText,
  Menu,
  MenuItem,
  Paper,
  Stack,
  Switch,
  TextField,
  Tooltip,
  Typography,
} from '@mui/material';
import UndoIcon from '@mui/icons-material/Undo';
import RedoIcon from '@mui/icons-material/Redo';
import TitleIcon from '@mui/icons-material/Title';
import FormatBoldIcon from '@mui/icons-material/FormatBold';
import FormatItalicIcon from '@mui/icons-material/FormatItalic';
import FormatUnderlinedIcon from '@mui/icons-material/FormatUnderlined';
import FormatStrikethroughIcon from '@mui/icons-material/FormatStrikethrough';
import FormatListBulletedIcon from '@mui/icons-material/FormatListBulleted';
import TableChartOutlinedIcon from '@mui/icons-material/TableChartOutlined';
import LinkIcon from '@mui/icons-material/Link';
import ImageOutlinedIcon from '@mui/icons-material/ImageOutlined';
import FunctionsIcon from '@mui/icons-material/Functions';
import CodeIcon from '@mui/icons-material/Code';
import DataObjectIcon from '@mui/icons-material/DataObject';
import FormatQuoteIcon from '@mui/icons-material/FormatQuote';
import VisibilityOffOutlinedIcon from '@mui/icons-material/VisibilityOffOutlined';
import HtmlIcon from '@mui/icons-material/Html';
import OpenInFullIcon from '@mui/icons-material/OpenInFull';
import CloseFullscreenIcon from '@mui/icons-material/CloseFullscreen';
import { useTranslation } from 'react-i18next';
import FooterPresetsMenu from './FooterPresetsMenu';
import {
  insertTelegramImage,
  insertTelegramLink,
  insertTelegramList,
  insertTelegramMath,
  insertTelegramSnippet,
  insertTelegramTable,
  isRichArticleHtml,
  serializeEditorRootToTelegramHtml,
  telegramHtmlToEditorHtml,
  toggleTelegramTag,
  type SelectionEditResult,
  type TelegramFormatTag,
} from '../utils/telegramHtml';

export interface TelegramRichTextFieldProps {
  label?: string;
  value: string;
  onChange: (nextValue: string) => void;
  minRows?: number;
  helperText?: string;
  placeholder?: string;
  size?: 'small' | 'medium';
  fullWidth?: boolean;
  disabled?: boolean;
  selectedChatIds?: string[];
  autosaveKey?: string;
}

const VISUAL_CANVAS_SX = {
  fontSize: '0.94rem',
  lineHeight: 1.65,
  wordBreak: 'break-word',
  outline: 'none',
  '&:empty::before': {
    content: 'attr(data-placeholder)',
    color: 'text.disabled',
    pointerEvents: 'none',
  },
  '& h1': { fontSize: '1.5rem', fontWeight: 700, my: 1 },
  '& h2': { fontSize: '1.25rem', fontWeight: 700, my: 0.85 },
  '& h3': { fontSize: '1.08rem', fontWeight: 700, my: 0.7 },
  '& p': { my: 0.5 },
  '& hr': { border: 0, borderTop: '1px solid', borderColor: 'divider', my: 1.5 },
  '& footer': { display: 'block', fontSize: '0.8rem', color: 'text.secondary', mt: 1 },
  '& ul, & ol': { my: 0.75, pl: 3 },
  '& li': { my: 0.25 },
  '& a': { color: 'primary.main', textDecoration: 'underline' },
  '& mark': {
    bgcolor: 'warning.light',
    color: 'warning.contrastText',
    px: 0.35,
    borderRadius: 0.5,
  },
  '& code': {
    fontFamily: 'monospace',
    px: 0.5,
    py: 0.15,
    borderRadius: 0.5,
    bgcolor: 'action.hover',
    fontSize: '0.85em',
  },
  '& pre': {
    fontFamily: 'monospace',
    p: 1.25,
    my: 0.75,
    borderRadius: 1,
    bgcolor: 'action.hover',
    overflowX: 'auto',
    fontSize: '0.85em',
  },
  '& blockquote, & aside': {
    m: 0,
    my: 0.85,
    pl: 1.25,
    py: 0.6,
    borderLeft: '3px solid',
    borderColor: 'primary.main',
    bgcolor: 'action.hover',
    borderRadius: '0 6px 6px 0',
  },
  '& details': {
    my: 0.75,
    p: 1,
    border: '1px solid',
    borderColor: 'divider',
    borderRadius: 1,
  },
  '& summary': { fontWeight: 600, cursor: 'pointer' },
  '& table': {
    width: '100%',
    borderCollapse: 'collapse',
    my: 1,
    fontSize: '0.88rem',
  },
  '& th, & td': {
    border: '1px solid',
    borderColor: 'divider',
    px: 1,
    py: 0.6,
    textAlign: 'left',
    minWidth: 64,
  },
  '& th': { bgcolor: 'action.hover', fontWeight: 600 },
  '& figure': { m: 0, my: 1 },
  '& figcaption': { fontSize: '0.82rem', color: 'text.secondary', mt: 0.5 },
  '& img': { maxWidth: '100%', borderRadius: 1, display: 'block' },
  '& .tg-preview-math': {
    fontFamily: 'monospace',
    px: 0.6,
    py: 0.15,
    borderRadius: 0.5,
    bgcolor: 'action.selected',
  },
  '& .tg-preview-math-block': {
    fontFamily: 'monospace',
    p: 1,
    my: 0.75,
    borderRadius: 1,
    bgcolor: 'action.selected',
    textAlign: 'center',
  },
  '& .tg-preview-spoiler': {
    bgcolor: 'action.selected',
    borderBottom: '2px dotted',
    borderColor: 'text.secondary',
    borderRadius: 0.5,
    px: 0.4,
  },
} as const;

interface SlashCommandDef {
  id: string;
  keywords: string;
  labelKey: string;
}

const SLASH_COMMAND_DEFS: readonly SlashCommandDef[] = [
  { id: 'h1', keywords: 'h1 baslik heading 1', labelKey: 'richText.heading1' },
  { id: 'h2', keywords: 'h2 baslik heading 2', labelKey: 'richText.heading2' },
  { id: 'h3', keywords: 'h3 baslik heading 3', labelKey: 'richText.heading3' },
  { id: 'ul', keywords: 'liste bullet ul madde', labelKey: 'richText.bulletList' },
  { id: 'ol', keywords: 'numara ordered ol liste', labelKey: 'richText.numberedList' },
  { id: 'check', keywords: 'gorev checklist checkbox kontrol', labelKey: 'richText.checklist' },
  { id: 'table', keywords: 'tablo table', labelKey: 'richText.table' },
  { id: 'image', keywords: 'gorsel resim image foto', labelKey: 'richText.image' },
  { id: 'math', keywords: 'formul math latex sigma', labelKey: 'richText.math' },
  { id: 'quote', keywords: 'alinti quote', labelKey: 'richText.quote' },
  { id: 'details', keywords: 'detay acilir details', labelKey: 'richText.detailsBox' },
  { id: 'hr', keywords: 'cizgi divider hr', labelKey: 'richText.divider' },
  { id: 'code', keywords: 'kod code pre', labelKey: 'richText.codeBlock' },
];

/**
 * Visual WYSIWYG Telegram HTML & Bot API 10.1+ Native Rich Message (Article)
 * editor. Editors write visually without seeing raw HTML tags, with slash
 * commands (`/`), inline tables/lists/checklists/images/LaTeX math, fullscreen
 * Article Zen mode, and an optional HTML source toggle.
 */
export default function TelegramRichTextField({
  label,
  value,
  onChange,
  minRows = 4,
  helperText,
  placeholder,
  size = 'small',
  fullWidth = true,
  disabled = false,
  selectedChatIds,
  autosaveKey,
}: TelegramRichTextFieldProps): React.ReactElement {
  const { t } = useTranslation();
  const visualInlineRef = useRef<HTMLDivElement | null>(null);
  const visualFullRef = useRef<HTMLDivElement | null>(null);
  const htmlInlineRef = useRef<HTMLTextAreaElement | null>(null);
  const htmlFullRef = useRef<HTMLTextAreaElement | null>(null);
  const lastEmittedRef = useRef<string>(value);
  const savedRangeRef = useRef<Range | null>(null);

  const [sourceMode, setSourceMode] = useState(false);
  const [fullscreen, setFullscreen] = useState(false);
  const [undoStack, setUndoStack] = useState<string[]>([]);
  const [redoStack, setRedoStack] = useState<string[]>([]);
  const storageKey =
    autosaveKey ||
    (typeof window !== 'undefined'
      ? `tgstudio:draft:${window.location.pathname}:${label || 'default'}`
      : '');
  const [recoverableDraft, setRecoverableDraft] = useState<string | null>(() => {
    if (!storageKey || value.trim()) return null;
    try {
      const saved = window.localStorage.getItem(storageKey);
      return saved && saved.trim() ? saved : null;
    } catch {
      return null;
    }
  });

  // Debounced autosave to localStorage while typing
  useEffect(() => {
    if (!storageKey) return;
    if (!value.trim()) return;
    const timer = window.setTimeout(() => {
      try {
        window.localStorage.setItem(storageKey, value);
      } catch {
        // Ignore quota errors
      }
    }, 700);
    return () => window.clearTimeout(timer);
  }, [storageKey, value]);

  function clearAutosave(): void {
    setRecoverableDraft(null);
    if (!storageKey) return;
    try {
      window.localStorage.removeItem(storageKey);
    } catch {
      // Ignore storage errors
    }
  }

  // Dropdown menus
  const [headingAnchor, setHeadingAnchor] = useState<HTMLElement | null>(null);
  const [listAnchor, setListAnchor] = useState<HTMLElement | null>(null);

  // Slash command palette state
  const [slashQuery, setSlashQuery] = useState<string | null>(null);
  const [slashIndex, setSlashIndex] = useState(0);

  // Insert dialogs
  const [savedHtmlSelection, setSavedHtmlSelection] = useState<{ start: number; end: number }>({
    start: 0,
    end: 0,
  });
  const [linkOpen, setLinkOpen] = useState(false);
  const [linkUrl, setLinkUrl] = useState('');
  const [linkText, setLinkText] = useState('');

  const [tableOpen, setTableOpen] = useState(false);
  const [tableRows, setTableRows] = useState(2);
  const [tableCols, setTableCols] = useState(2);

  const [imageOpen, setImageOpen] = useState(false);
  const [imageUrl, setImageUrl] = useState('');
  const [imageCaption, setImageCaption] = useState('');

  const [mathOpen, setMathOpen] = useState(false);
  const [mathLatex, setMathLatex] = useState('E = mc^2');
  const [mathBlock, setMathBlock] = useState(true);

  const activeVisualEl = (): HTMLDivElement | null =>
    fullscreen ? visualFullRef.current : visualInlineRef.current;

  const activeHtmlEl = (): HTMLTextAreaElement | null =>
    fullscreen ? htmlFullRef.current : htmlInlineRef.current;

  // Keep visual DOM synced when external value changes, switching mode, or opening/closing fullscreen
  useEffect(() => {
    if (sourceMode) return;
    const el = activeVisualEl();
    if (!el) return;
    if (value !== lastEmittedRef.current || el.innerHTML === '') {
      const targetHtml = telegramHtmlToEditorHtml(value);
      if (el.innerHTML !== targetHtml) {
        el.innerHTML = targetHtml;
      }
      lastEmittedRef.current = value;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value, sourceMode, fullscreen]);

  function pushUndo(prev: string): void {
    setUndoStack((s) => [...s.slice(-39), prev]);
    setRedoStack([]);
  }

  function emitFromVisual(recordHistory = true): void {
    const el = activeVisualEl();
    if (!el) return;
    const serialized = serializeEditorRootToTelegramHtml(el);
    if (serialized !== value) {
      if (recordHistory) pushUndo(value);
      lastEmittedRef.current = serialized;
      onChange(serialized);
    }
  }

  function commitHtmlValue(nextValue: string, selStart?: number, selEnd?: number): void {
    if (nextValue !== value) {
      pushUndo(value);
    }
    lastEmittedRef.current = nextValue;
    onChange(nextValue);
    if (selStart !== undefined && selEnd !== undefined) {
      requestAnimationFrame(() => {
        const el = activeHtmlEl();
        if (!el) return;
        el.focus();
        el.setSelectionRange(selStart, selEnd);
      });
    }
  }

  function saveVisualSelection(): void {
    const sel = window.getSelection();
    const root = activeVisualEl();
    if (!sel || sel.rangeCount === 0 || !root) return;
    const range = sel.getRangeAt(0);
    if (root.contains(range.commonAncestorContainer)) {
      savedRangeRef.current = range.cloneRange();
    }
  }

  function restoreVisualSelection(): Range | null {
    const root = activeVisualEl();
    if (!root) return null;
    root.focus();
    const sel = window.getSelection();
    if (!sel) return null;
    if (savedRangeRef.current && root.contains(savedRangeRef.current.commonAncestorContainer)) {
      sel.removeAllRanges();
      sel.addRange(savedRangeRef.current);
      return savedRangeRef.current;
    }
    const range = document.createRange();
    range.selectNodeContents(root);
    range.collapse(false);
    sel.removeAllRanges();
    sel.addRange(range);
    return range;
  }

  function insertVisualHtml(htmlFragment: string): void {
    const root = activeVisualEl();
    if (!root) return;
    const range = restoreVisualSelection();
    if (!range) return;
    range.deleteContents();
    const template = document.createElement('template');
    template.innerHTML = htmlFragment;
    const frag = template.content;
    const lastNode = frag.lastChild;
    range.insertNode(frag);
    if (lastNode) {
      const nextRange = document.createRange();
      nextRange.setStartAfter(lastNode);
      nextRange.collapse(true);
      const sel = window.getSelection();
      sel?.removeAllRanges();
      sel?.addRange(nextRange);
      savedRangeRef.current = nextRange.cloneRange();
    }
    emitFromVisual(true);
  }

  function removeCurrentSlashTrigger(): void {
    const sel = window.getSelection();
    if (!sel || sel.rangeCount === 0) return;
    const range = sel.getRangeAt(0);
    if (range.startContainer.nodeType !== 3) return;
    const textNode = range.startContainer as Text;
    const before = textNode.data.slice(0, range.startOffset);
    const match = before.match(/(?:^|\s)(\/[^\s/]*)$/);
    if (!match) return;
    const tokenLen = match[1].length;
    const startIdx = range.startOffset - tokenLen;
    textNode.deleteData(startIdx, tokenLen);
    const nextRange = document.createRange();
    nextRange.setStart(textNode, startIdx);
    nextRange.collapse(true);
    sel.removeAllRanges();
    sel.addRange(nextRange);
    savedRangeRef.current = nextRange.cloneRange();
  }

  function applyVisualWrap(tagName: string, attrs?: Record<string, string>, fallbackText = ''): void {
    const root = activeVisualEl();
    if (!root) return;
    const range = restoreVisualSelection();
    if (!range) return;
    const selectedText = range.toString();
    const el = document.createElement(tagName);
    if (attrs) {
      for (const [k, v] of Object.entries(attrs)) {
        el.setAttribute(k, v);
      }
    }
    el.textContent = selectedText || fallbackText || '\u200B';
    range.deleteContents();
    range.insertNode(el);
    const nextRange = document.createRange();
    nextRange.selectNodeContents(el);
    nextRange.collapse(false);
    const sel = window.getSelection();
    sel?.removeAllRanges();
    sel?.addRange(nextRange);
    savedRangeRef.current = nextRange.cloneRange();
    emitFromVisual(true);
  }

  function applyHtmlEdit(fn: (start: number, end: number) => SelectionEditResult): void {
    const el = activeHtmlEl();
    const start = el?.selectionStart ?? value.length;
    const end = el?.selectionEnd ?? value.length;
    const next = fn(start, end);
    commitHtmlValue(next.value, next.selectionStart, next.selectionEnd);
  }

  function applyFormatTag(tag: TelegramFormatTag): void {
    if (sourceMode) {
      applyHtmlEdit((s, e) => toggleTelegramTag(value, s, e, tag));
      return;
    }
    restoreVisualSelection();
    if (tag === 'b') {
      document.execCommand('bold');
      emitFromVisual(true);
    } else if (tag === 'i') {
      document.execCommand('italic');
      emitFromVisual(true);
    } else if (tag === 'u') {
      document.execCommand('underline');
      emitFromVisual(true);
    } else if (tag === 's') {
      document.execCommand('strikeThrough');
      emitFromVisual(true);
    } else if (tag === 'tg-spoiler') {
      applyVisualWrap('span', { class: 'tg-preview-spoiler' }, 'gizli metin');
    } else if (tag === 'h1' || tag === 'h2' || tag === 'h3') {
      applyVisualWrap(tag, undefined, 'Başlık');
    } else if (tag === 'blockquote') {
      applyVisualWrap('blockquote', undefined, 'Alıntı');
    } else if (tag === 'aside') {
      applyVisualWrap('aside', undefined, 'Öne çıkan alıntı');
    } else if (tag === 'footer') {
      applyVisualWrap('footer', undefined, 'Dipnot');
    } else if (tag === 'mark') {
      applyVisualWrap('mark', undefined, 'vurgulu');
    } else if (tag === 'code') {
      applyVisualWrap('code', undefined, 'kod');
    } else if (tag === 'pre') {
      applyVisualWrap('pre', undefined, 'kod bloğu');
    } else {
      applyVisualWrap(tag);
    }
  }

  function handleUndo(): void {
    if (undoStack.length === 0) return;
    const previous = undoStack[undoStack.length - 1];
    setUndoStack((s) => s.slice(0, -1));
    setRedoStack((s) => [...s.slice(-39), value]);
    lastEmittedRef.current = '__force_sync__';
    onChange(previous);
  }

  function handleRedo(): void {
    if (redoStack.length === 0) return;
    const next = redoStack[redoStack.length - 1];
    setRedoStack((s) => s.slice(0, -1));
    setUndoStack((s) => [...s.slice(-39), value]);
    lastEmittedRef.current = '__force_sync__';
    onChange(next);
  }

  function captureAnySelection(): string {
    if (sourceMode) {
      const el = activeHtmlEl();
      const sel = { start: el?.selectionStart ?? value.length, end: el?.selectionEnd ?? value.length };
      setSavedHtmlSelection(sel);
      return value.slice(sel.start, sel.end);
    }
    saveVisualSelection();
    return savedRangeRef.current?.toString() ?? '';
  }

  function openLinkDialog(): void {
    const selected = captureAnySelection();
    setLinkText(selected);
    setLinkUrl('');
    setLinkOpen(true);
  }

  function confirmInsertLink(): void {
    if (!linkUrl.trim()) return;
    let href = linkUrl.trim();
    if (!/^(https?:\/\/|tg:\/\/|mailto:|#)/i.test(href)) href = `https://${href}`;
    setLinkOpen(false);
    if (sourceMode) {
      const next = insertTelegramLink(
        value,
        savedHtmlSelection.start,
        savedHtmlSelection.end,
        href,
        linkText,
      );
      commitHtmlValue(next.value, next.selectionStart, next.selectionEnd);
    } else {
      const safeHref = href.replace(/"/g, '&quot;');
      const labelText = (linkText || href).replace(/</g, '&lt;').replace(/>/g, '&gt;');
      insertVisualHtml(`<a href="${safeHref}" target="_blank" rel="noopener noreferrer">${labelText}</a>`);
    }
  }

  function openTableDialog(): void {
    captureAnySelection();
    setTableRows(2);
    setTableCols(2);
    setTableOpen(true);
  }

  function confirmInsertTable(): void {
    setTableOpen(false);
    const snippet = insertTelegramTable('', 0, 0, tableRows, tableCols).value;
    if (sourceMode) {
      const next = insertTelegramSnippet(
        value,
        savedHtmlSelection.start,
        savedHtmlSelection.end,
        snippet,
      );
      commitHtmlValue(next.value, next.selectionStart, next.selectionEnd);
    } else {
      insertVisualHtml(`${snippet}<p><br/></p>`);
    }
  }

  function openImageDialog(): void {
    captureAnySelection();
    setImageUrl('');
    setImageCaption('');
    setImageOpen(true);
  }

  function confirmInsertImage(): void {
    if (!imageUrl.trim()) return;
    setImageOpen(false);
    const snippet = insertTelegramImage('', 0, 0, imageUrl, imageCaption).value;
    if (sourceMode) {
      const next = insertTelegramSnippet(
        value,
        savedHtmlSelection.start,
        savedHtmlSelection.end,
        snippet,
      );
      commitHtmlValue(next.value, next.selectionStart, next.selectionEnd);
    } else {
      insertVisualHtml(`${snippet}<p><br/></p>`);
    }
  }

  function openMathDialog(): void {
    const selected = captureAnySelection().trim();
    setMathLatex(selected || 'E = mc^2');
    setMathBlock(true);
    setMathOpen(true);
  }

  function confirmInsertMath(): void {
    setMathOpen(false);
    if (sourceMode) {
      const next = insertTelegramMath(
        value,
        savedHtmlSelection.start,
        savedHtmlSelection.end,
        mathLatex,
        mathBlock,
      );
      commitHtmlValue(next.value, next.selectionStart, next.selectionEnd);
    } else {
      const safeLatex = (mathLatex.trim() || 'E = mc^2').replace(/</g, '&lt;').replace(/>/g, '&gt;');
      insertVisualHtml(
        mathBlock
          ? `<div class="tg-preview-math-block">${safeLatex}</div><p><br/></p>`
          : `<span class="tg-preview-math">${safeLatex}</span>&nbsp;`,
      );
    }
  }

  function insertListBlock(kind: 'ul' | 'ol' | 'checklist'): void {
    if (sourceMode) {
      applyHtmlEdit((s, e) => insertTelegramList(value, s, e, kind));
      return;
    }
    const selected = captureAnySelection();
    const snippet = insertTelegramList(selected, 0, selected.length, kind).value;
    insertVisualHtml(`${snippet}<p><br/></p>`);
  }

  function insertExpandableQuote(): void {
    if (sourceMode) {
      applyHtmlEdit((s, e) => {
        const sel = value.slice(s, e) || 'Alıntı metni';
        return insertTelegramSnippet(value, s, e, `<blockquote expandable>${sel}</blockquote>`);
      });
      return;
    }
    applyVisualWrap('blockquote', { expandable: '' }, 'Katlanabilir alıntı metni');
  }

  function insertDetailsBlock(): void {
    if (sourceMode) {
      applyHtmlEdit((s, e) => {
        const sel = value.slice(s, e) || 'Detay içeriği';
        return insertTelegramSnippet(value, s, e, `<details><summary>Başlık</summary>${sel}</details>`);
      });
      return;
    }
    insertVisualHtml('<details open><summary>Başlık</summary><p>Detay içeriği</p></details><p><br/></p>');
  }

  function insertDividerBlock(): void {
    if (sourceMode) {
      applyHtmlEdit((s, e) => insertTelegramSnippet(value, s, e, '\n<hr/>\n'));
      return;
    }
    insertVisualHtml('<hr/><p><br/></p>');
  }

  function appendFooterHtml(footerHtml: string): void {
    const trimmed = footerHtml.trim();
    if (!trimmed) return;
    const nextValue = value.trim() ? `${value.trimEnd()}\n\n${trimmed}` : trimmed;
    pushUndo(value);
    lastEmittedRef.current = '__force_sync__';
    onChange(nextValue);
  }

  const filteredSlashCommands = useMemo(() => {
    if (slashQuery === null) return [];
    const q = slashQuery.trim().toLowerCase();
    if (!q) return [...SLASH_COMMAND_DEFS];
    return SLASH_COMMAND_DEFS.filter(
      (cmd) => cmd.keywords.includes(q) || t(cmd.labelKey).toLowerCase().includes(q),
    );
  }, [slashQuery, t]);

  function executeSlashCommand(cmd: SlashCommandDef): void {
    removeCurrentSlashTrigger();
    setSlashQuery(null);
    setSlashIndex(0);
    switch (cmd.id) {
      case 'h1':
        applyFormatTag('h1');
        break;
      case 'h2':
        applyFormatTag('h2');
        break;
      case 'h3':
        applyFormatTag('h3');
        break;
      case 'ul':
        insertListBlock('ul');
        break;
      case 'ol':
        insertListBlock('ol');
        break;
      case 'check':
        insertListBlock('checklist');
        break;
      case 'table':
        openTableDialog();
        break;
      case 'image':
        openImageDialog();
        break;
      case 'math':
        openMathDialog();
        break;
      case 'quote':
        applyFormatTag('blockquote');
        break;
      case 'details':
        insertDetailsBlock();
        break;
      case 'hr':
        insertDividerBlock();
        break;
      case 'code':
        applyFormatTag('pre');
        break;
    }
  }

  function detectSlashTrigger(): void {
    const sel = window.getSelection();
    if (!sel || sel.rangeCount === 0) {
      setSlashQuery(null);
      return;
    }
    const range = sel.getRangeAt(0);
    if (!range.collapsed || range.startContainer.nodeType !== 3) {
      setSlashQuery(null);
      return;
    }
    const before = (range.startContainer as Text).data.slice(0, range.startOffset);
    const match = before.match(/(?:^|\s)\/([^\s/]*)$/);
    if (match) {
      setSlashQuery(match[1]);
      setSlashIndex(0);
    } else {
      setSlashQuery(null);
    }
  }

  function handleVisualKeyDown(event: React.KeyboardEvent<HTMLDivElement>): void {
    if (disabled) return;

    if (slashQuery !== null && filteredSlashCommands.length > 0) {
      if (event.key === 'ArrowDown') {
        event.preventDefault();
        setSlashIndex((i) => (i + 1) % filteredSlashCommands.length);
        return;
      }
      if (event.key === 'ArrowUp') {
        event.preventDefault();
        setSlashIndex((i) => (i - 1 + filteredSlashCommands.length) % filteredSlashCommands.length);
        return;
      }
      if (event.key === 'Enter') {
        event.preventDefault();
        executeSlashCommand(filteredSlashCommands[slashIndex] ?? filteredSlashCommands[0]);
        return;
      }
      if (event.key === 'Escape') {
        event.preventDefault();
        setSlashQuery(null);
        return;
      }
    }

    const mod = event.ctrlKey || event.metaKey;
    if (!mod || event.altKey) return;
    const key = event.key.toLowerCase();
    if (key === 'b') {
      event.preventDefault();
      applyFormatTag('b');
    } else if (key === 'i') {
      event.preventDefault();
      applyFormatTag('i');
    } else if (key === 'u') {
      event.preventDefault();
      applyFormatTag('u');
    } else if (key === 'k') {
      event.preventDefault();
      openLinkDialog();
    } else if (key === 'z' && event.shiftKey) {
      event.preventDefault();
      handleRedo();
    } else if (key === 'z' && undoStack.length > 0) {
      event.preventDefault();
      handleUndo();
    }
  }

  function handleVisualPaste(event: React.ClipboardEvent<HTMLDivElement>): void {
    event.preventDefault();
    const plain = event.clipboardData.getData('text/plain');
    if (!plain) return;
    document.execCommand('insertText', false, plain);
    emitFromVisual(true);
  }

  const richMode = isRichArticleHtml(value);
  const charLimit = richMode ? 32768 : 4096;

  function renderToolbar(isFullscreenBar: boolean): React.ReactElement {
    return (
      <Stack
        direction="row"
        spacing={0.25}
        useFlexGap
        sx={{
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          px: 0.75,
          py: 0.45,
          border: '1px solid',
          borderBottom: isFullscreenBar ? '1px solid' : 'none',
          borderColor: 'divider',
          borderTopLeftRadius: 8,
          borderTopRightRadius: 8,
          borderBottomLeftRadius: isFullscreenBar ? 8 : 0,
          borderBottomRightRadius: isFullscreenBar ? 8 : 0,
          bgcolor: 'action.hover',
        }}
      >
        <Stack direction="row" spacing={0.25} useFlexGap sx={{ alignItems: 'center', flexWrap: 'wrap' }}>
          <Tooltip title={t('richText.undo')}>
            <span>
              <IconButton
                size="small"
                disabled={disabled || undoStack.length === 0}
                onMouseDown={(e) => e.preventDefault()}
                onClick={handleUndo}
                sx={{ p: 0.5 }}
              >
                <UndoIcon fontSize="small" />
              </IconButton>
            </span>
          </Tooltip>
          <Tooltip title={t('richText.redo')}>
            <span>
              <IconButton
                size="small"
                disabled={disabled || redoStack.length === 0}
                onMouseDown={(e) => e.preventDefault()}
                onClick={handleRedo}
                sx={{ p: 0.5 }}
              >
                <RedoIcon fontSize="small" />
              </IconButton>
            </span>
          </Tooltip>

          <Divider orientation="vertical" flexItem sx={{ mx: 0.4 }} />

          <Tooltip title={t('richText.headingsAndBlocks')}>
            <span>
              <IconButton
                size="small"
                disabled={disabled}
                onMouseDown={(e) => {
                  e.preventDefault();
                  saveVisualSelection();
                }}
                onClick={(e) => setHeadingAnchor(e.currentTarget)}
                sx={{ p: 0.5 }}
              >
                <TitleIcon fontSize="small" />
              </IconButton>
            </span>
          </Tooltip>

          <Tooltip title={`${t('richText.bold')} (Ctrl+B)`}>
            <span>
              <IconButton
                size="small"
                disabled={disabled}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => applyFormatTag('b')}
                sx={{ p: 0.5 }}
              >
                <FormatBoldIcon fontSize="small" />
              </IconButton>
            </span>
          </Tooltip>
          <Tooltip title={`${t('richText.italic')} (Ctrl+I)`}>
            <span>
              <IconButton
                size="small"
                disabled={disabled}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => applyFormatTag('i')}
                sx={{ p: 0.5 }}
              >
                <FormatItalicIcon fontSize="small" />
              </IconButton>
            </span>
          </Tooltip>
          <Tooltip title={`${t('richText.underline')} (Ctrl+U)`}>
            <span>
              <IconButton
                size="small"
                disabled={disabled}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => applyFormatTag('u')}
                sx={{ p: 0.5 }}
              >
                <FormatUnderlinedIcon fontSize="small" />
              </IconButton>
            </span>
          </Tooltip>
          <Tooltip title={t('richText.strikethrough')}>
            <span>
              <IconButton
                size="small"
                disabled={disabled}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => applyFormatTag('s')}
                sx={{ p: 0.5 }}
              >
                <FormatStrikethroughIcon fontSize="small" />
              </IconButton>
            </span>
          </Tooltip>
          <Tooltip title={t('richText.code')}>
            <span>
              <IconButton
                size="small"
                disabled={disabled}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => applyFormatTag('code')}
                sx={{ p: 0.5 }}
              >
                <CodeIcon fontSize="small" />
              </IconButton>
            </span>
          </Tooltip>
          <Tooltip title={t('richText.codeBlock')}>
            <span>
              <IconButton
                size="small"
                disabled={disabled}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => applyFormatTag('pre')}
                sx={{ p: 0.5 }}
              >
                <DataObjectIcon fontSize="small" />
              </IconButton>
            </span>
          </Tooltip>
          <Tooltip title={t('richText.quote')}>
            <span>
              <IconButton
                size="small"
                disabled={disabled}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => applyFormatTag('blockquote')}
                sx={{ p: 0.5 }}
              >
                <FormatQuoteIcon fontSize="small" />
              </IconButton>
            </span>
          </Tooltip>
          <Tooltip title={t('richText.spoiler')}>
            <span>
              <IconButton
                size="small"
                disabled={disabled}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => applyFormatTag('tg-spoiler')}
                sx={{ p: 0.5 }}
              >
                <VisibilityOffOutlinedIcon fontSize="small" />
              </IconButton>
            </span>
          </Tooltip>

          <Divider orientation="vertical" flexItem sx={{ mx: 0.4 }} />

          <Tooltip title={t('richText.lists')}>
            <span>
              <IconButton
                size="small"
                disabled={disabled}
                onMouseDown={(e) => {
                  e.preventDefault();
                  saveVisualSelection();
                }}
                onClick={(e) => setListAnchor(e.currentTarget)}
                sx={{ p: 0.5 }}
              >
                <FormatListBulletedIcon fontSize="small" />
              </IconButton>
            </span>
          </Tooltip>
          <Tooltip title={t('richText.table')}>
            <span>
              <IconButton
                size="small"
                disabled={disabled}
                onMouseDown={(e) => e.preventDefault()}
                onClick={openTableDialog}
                sx={{ p: 0.5 }}
              >
                <TableChartOutlinedIcon fontSize="small" />
              </IconButton>
            </span>
          </Tooltip>
          <Tooltip title={`${t('richText.link')} (Ctrl+K)`}>
            <span>
              <IconButton
                size="small"
                disabled={disabled}
                onMouseDown={(e) => e.preventDefault()}
                onClick={openLinkDialog}
                sx={{ p: 0.5 }}
              >
                <LinkIcon fontSize="small" />
              </IconButton>
            </span>
          </Tooltip>
          <Tooltip title={t('richText.image')}>
            <span>
              <IconButton
                size="small"
                disabled={disabled}
                onMouseDown={(e) => e.preventDefault()}
                onClick={openImageDialog}
                sx={{ p: 0.5 }}
              >
                <ImageOutlinedIcon fontSize="small" />
              </IconButton>
            </span>
          </Tooltip>
          <Tooltip title={t('richText.math')}>
            <span>
              <IconButton
                size="small"
                disabled={disabled}
                onMouseDown={(e) => e.preventDefault()}
                onClick={openMathDialog}
                sx={{ p: 0.5 }}
              >
                <FunctionsIcon fontSize="small" />
              </IconButton>
            </span>
          </Tooltip>

          <Divider orientation="vertical" flexItem sx={{ mx: 0.4 }} />

          <FooterPresetsMenu
            onInsert={appendFooterHtml}
            disabled={disabled}
            selectedChatIds={selectedChatIds}
            currentValue={value}
          />
        </Stack>

        <Stack direction="row" spacing={0.75} sx={{ alignItems: 'center' }}>
          {richMode && (
            <Chip size="small" color="primary" variant="outlined" label={t('richText.articleMode')} />
          )}
          <Typography
            variant="caption"
            color={value.length > charLimit ? 'error' : 'text.secondary'}
          >
            {value.length}/{charLimit}
          </Typography>
          <Button
            size="small"
            variant={sourceMode ? 'contained' : 'text'}
            startIcon={<HtmlIcon sx={{ fontSize: 18 }} />}
            onClick={() => {
              setSlashQuery(null);
              setSourceMode((v) => !v);
            }}
            sx={{ py: 0.2, px: 0.85, minHeight: 26, fontSize: '0.75rem' }}
          >
            {sourceMode ? t('richText.visualMode') : t('richText.htmlSource')}
          </Button>
          <Tooltip
            title={isFullscreenBar ? t('richText.exitFullscreen') : t('richText.fullscreen')}
          >
            <IconButton
              size="small"
              onClick={() => {
                setSlashQuery(null);
                setFullscreen((v) => !v);
              }}
              sx={{ p: 0.5 }}
            >
              {isFullscreenBar ? (
                <CloseFullscreenIcon fontSize="small" />
              ) : (
                <OpenInFullIcon fontSize="small" />
              )}
            </IconButton>
          </Tooltip>
        </Stack>
      </Stack>
    );
  }

  const visualEditorNode = (
    <Box
      sx={{
        position: 'relative',
        flex: fullscreen ? 1 : undefined,
        display: 'flex',
        flexDirection: 'column',
      }}
    >
      <Box
        ref={fullscreen ? visualFullRef : visualInlineRef}
        contentEditable={!disabled}
        suppressContentEditableWarning
        role="textbox"
        aria-multiline="true"
        aria-label={label}
        data-placeholder={placeholder || t('richText.slashHint')}
        onInput={() => {
          emitFromVisual(true);
          detectSlashTrigger();
        }}
        onBlur={() => {
          saveVisualSelection();
          emitFromVisual(false);
        }}
        onKeyUp={() => {
          saveVisualSelection();
          detectSlashTrigger();
        }}
        onMouseUp={saveVisualSelection}
        onKeyDown={handleVisualKeyDown}
        onPaste={handleVisualPaste}
        sx={{
          ...VISUAL_CANVAS_SX,
          minHeight: fullscreen ? 480 : Math.max(108, minRows * 26),
          flex: fullscreen ? 1 : undefined,
          px: fullscreen ? 3 : 1.75,
          py: fullscreen ? 2.5 : 1.25,
          border: '1px solid',
          borderColor: 'divider',
          borderBottomLeftRadius: 8,
          borderBottomRightRadius: 8,
          borderTopLeftRadius: fullscreen ? 8 : 0,
          borderTopRightRadius: fullscreen ? 8 : 0,
          bgcolor: 'background.paper',
          overflowY: 'auto',
          maxWidth: fullscreen ? 820 : '100%',
          width: '100%',
          mx: fullscreen ? 'auto' : 0,
          '&:focus': {
            borderColor: 'primary.main',
            boxShadow: (theme) => `0 0 0 1px ${theme.palette.primary.main}`,
          },
        }}
      />

      {slashQuery !== null && filteredSlashCommands.length > 0 && (
        <Paper
          elevation={6}
          sx={{
            position: 'absolute',
            left: fullscreen ? '50%' : 12,
            transform: fullscreen ? 'translateX(-50%)' : undefined,
            bottom: fullscreen ? 16 : undefined,
            top: fullscreen ? undefined : '100%',
            mt: 0.5,
            zIndex: 1400,
            width: 260,
            maxHeight: 260,
            overflowY: 'auto',
            borderRadius: 1.5,
          }}
        >
          <List dense disablePadding>
            {filteredSlashCommands.map((cmd, idx) => (
              <ListItemButton
                key={cmd.id}
                selected={idx === slashIndex}
                onMouseDown={(e) => {
                  e.preventDefault();
                  executeSlashCommand(cmd);
                }}
              >
                <ListItemText
                  primary={t(cmd.labelKey)}
                  secondary={`/${cmd.id}`}
                  slotProps={{
                    primary: { variant: 'body2', sx: { fontWeight: 500 } },
                    secondary: { variant: 'caption' },
                  }}
                />
              </ListItemButton>
            ))}
          </List>
        </Paper>
      )}
    </Box>
  );

  return (
    <Box sx={{ width: fullWidth ? '100%' : 'auto' }}>
      {label && (
        <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mb: 0.5, fontWeight: 500 }}>
          {label}
        </Typography>
      )}
      {recoverableDraft && !value.trim() && (
        <Alert
          severity="info"
          sx={{ mb: 1, py: 0.25 }}
          action={
            <Stack direction="row" spacing={0.5}>
              <Button
                size="small"
                onClick={() => {
                  lastEmittedRef.current = '__force_sync__';
                  onChange(recoverableDraft);
                  setRecoverableDraft(null);
                }}
              >
                {t('richText.restoreDraft')}
              </Button>
              <Button size="small" color="inherit" onClick={clearAutosave}>
                {t('actions.discard')}
              </Button>
            </Stack>
          }
        >
          {t('richText.unsavedDraftFound')}
        </Alert>
      )}
      {renderToolbar(false)}

      {sourceMode ? (
        <TextField
          inputRef={htmlInlineRef}
          placeholder={placeholder}
          multiline
          minRows={minRows}
          size={size}
          fullWidth={fullWidth}
          disabled={disabled}
          value={value}
          onChange={(event) => commitHtmlValue(event.target.value)}
          sx={{
            '& .MuiOutlinedInput-root': {
              borderTopLeftRadius: 0,
              borderTopRightRadius: 0,
              fontFamily: 'monospace',
              fontSize: '0.85rem',
            },
          }}
        />
      ) : !fullscreen ? (
        visualEditorNode
      ) : null}

      {helperText && (
        <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 0.5 }}>
          {helperText}
        </Typography>
      )}

      {/* Headings & Blocks Menu */}
      <Menu
        anchorEl={headingAnchor}
        open={Boolean(headingAnchor)}
        onClose={() => setHeadingAnchor(null)}
      >
        <MenuItem onClick={() => { setHeadingAnchor(null); applyFormatTag('h1'); }}>
          <Typography variant="subtitle1" sx={{ fontWeight: 700 }}>{t('richText.heading1')}</Typography>
        </MenuItem>
        <MenuItem onClick={() => { setHeadingAnchor(null); applyFormatTag('h2'); }}>
          <Typography variant="subtitle2" sx={{ fontWeight: 700 }}>{t('richText.heading2')}</Typography>
        </MenuItem>
        <MenuItem onClick={() => { setHeadingAnchor(null); applyFormatTag('h3'); }}>
          <Typography variant="body2" sx={{ fontWeight: 700 }}>{t('richText.heading3')}</Typography>
        </MenuItem>
        <Divider />
        <MenuItem onClick={() => { setHeadingAnchor(null); applyFormatTag('mark'); }}>
          {t('richText.highlight')}
        </MenuItem>
        <MenuItem onClick={() => { setHeadingAnchor(null); insertExpandableQuote(); }}>
          {t('richText.expandableQuote')}
        </MenuItem>
        <MenuItem onClick={() => { setHeadingAnchor(null); applyFormatTag('aside'); }}>
          {t('richText.pullQuote')}
        </MenuItem>
        <MenuItem onClick={() => { setHeadingAnchor(null); insertDetailsBlock(); }}>
          {t('richText.detailsBox')}
        </MenuItem>
        <MenuItem onClick={() => { setHeadingAnchor(null); insertDividerBlock(); }}>
          {t('richText.divider')}
        </MenuItem>
        <MenuItem onClick={() => { setHeadingAnchor(null); applyFormatTag('footer'); }}>
          {t('richText.footer')}
        </MenuItem>
      </Menu>

      {/* Lists Menu */}
      <Menu anchorEl={listAnchor} open={Boolean(listAnchor)} onClose={() => setListAnchor(null)}>
        <MenuItem onClick={() => { setListAnchor(null); insertListBlock('ul'); }}>
          {t('richText.bulletList')}
        </MenuItem>
        <MenuItem onClick={() => { setListAnchor(null); insertListBlock('ol'); }}>
          {t('richText.numberedList')}
        </MenuItem>
        <MenuItem onClick={() => { setListAnchor(null); insertListBlock('checklist'); }}>
          {t('richText.checklist')}
        </MenuItem>
      </Menu>

      {/* Fullscreen Article Zen Mode */}
      <Dialog open={fullscreen} onClose={() => setFullscreen(false)} fullScreen>
        <DialogTitle sx={{ pb: 1 }}>{label || t('richText.articleEditorTitle')}</DialogTitle>
        <DialogContent sx={{ display: 'flex', flexDirection: 'column', gap: 1.5, pt: 1 }}>
          <Box sx={{ maxWidth: 820, width: '100%', mx: 'auto' }}>{renderToolbar(true)}</Box>
          {sourceMode ? (
            <Box sx={{ flex: 1, maxWidth: 820, width: '100%', mx: 'auto' }}>
              <TextField
                inputRef={htmlFullRef}
                multiline
                value={value}
                onChange={(event) => commitHtmlValue(event.target.value)}
                fullWidth
                sx={{
                  height: '100%',
                  '& .MuiInputBase-root': {
                    height: '100%',
                    alignItems: 'flex-start',
                    fontFamily: 'monospace',
                    fontSize: '0.88rem',
                  },
                  '& textarea': { height: '100% !important', overflowY: 'auto !important' },
                }}
              />
            </Box>
          ) : fullscreen ? (
            visualEditorNode
          ) : null}
        </DialogContent>
        <DialogActions>
          <Button variant="contained" onClick={() => setFullscreen(false)}>
            {t('actions.done')}
          </Button>
        </DialogActions>
      </Dialog>

      {/* Insert Link Dialog */}
      <Dialog open={linkOpen} onClose={() => setLinkOpen(false)} maxWidth="xs" fullWidth>
        <DialogTitle>{t('richText.linkDialogTitle')}</DialogTitle>
        <DialogContent dividers>
          <Stack spacing={1.5}>
            <TextField
              size="small"
              label={t('richText.linkTextLabel')}
              value={linkText}
              onChange={(e) => setLinkText(e.target.value)}
              fullWidth
            />
            <TextField
              size="small"
              label={t('richText.linkUrlLabel')}
              placeholder="https://..."
              value={linkUrl}
              onChange={(e) => setLinkUrl(e.target.value)}
              autoFocus
              fullWidth
            />
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setLinkOpen(false)}>{t('actions.cancel')}</Button>
          <Button variant="contained" disabled={!linkUrl.trim()} onClick={confirmInsertLink}>
            {t('actions.add')}
          </Button>
        </DialogActions>
      </Dialog>

      {/* Insert Table Dialog */}
      <Dialog open={tableOpen} onClose={() => setTableOpen(false)} maxWidth="xs" fullWidth>
        <DialogTitle>{t('richText.tableDialogTitle')}</DialogTitle>
        <DialogContent dividers>
          <Stack direction="row" spacing={1.5}>
            <TextField
              size="small"
              type="number"
              label={t('richText.tableRowsLabel')}
              value={tableRows}
              slotProps={{ htmlInput: { min: 1, max: 12 } }}
              onChange={(e) => setTableRows(Number(e.target.value) || 2)}
              fullWidth
            />
            <TextField
              size="small"
              type="number"
              label={t('richText.tableColsLabel')}
              value={tableCols}
              slotProps={{ htmlInput: { min: 1, max: 6 } }}
              onChange={(e) => setTableCols(Number(e.target.value) || 2)}
              fullWidth
            />
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setTableOpen(false)}>{t('actions.cancel')}</Button>
          <Button variant="contained" onClick={confirmInsertTable}>
            {t('actions.add')}
          </Button>
        </DialogActions>
      </Dialog>

      {/* Insert Image Dialog */}
      <Dialog open={imageOpen} onClose={() => setImageOpen(false)} maxWidth="xs" fullWidth>
        <DialogTitle>{t('richText.imageDialogTitle')}</DialogTitle>
        <DialogContent dividers>
          <Stack spacing={1.5}>
            <TextField
              size="small"
              label={t('richText.imageUrlLabel')}
              placeholder="https://..."
              value={imageUrl}
              onChange={(e) => setImageUrl(e.target.value)}
              autoFocus
              fullWidth
            />
            <TextField
              size="small"
              label={t('richText.imageCaptionLabel')}
              value={imageCaption}
              onChange={(e) => setImageCaption(e.target.value)}
              fullWidth
            />
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setImageOpen(false)}>{t('actions.cancel')}</Button>
          <Button variant="contained" disabled={!imageUrl.trim()} onClick={confirmInsertImage}>
            {t('actions.add')}
          </Button>
        </DialogActions>
      </Dialog>

      {/* Insert Math Formula Dialog */}
      <Dialog open={mathOpen} onClose={() => setMathOpen(false)} maxWidth="xs" fullWidth>
        <DialogTitle>{t('richText.mathDialogTitle')}</DialogTitle>
        <DialogContent dividers>
          <Stack spacing={1.5}>
            <TextField
              size="small"
              label={t('richText.mathLatexLabel')}
              placeholder="E = mc^2"
              value={mathLatex}
              onChange={(e) => setMathLatex(e.target.value)}
              autoFocus
              fullWidth
            />
            <FormControlLabel
              sx={{ m: 0 }}
              control={
                <Switch
                  size="small"
                  checked={mathBlock}
                  onChange={(e) => setMathBlock(e.target.checked)}
                />
              }
              label={t('richText.mathBlockLabel')}
            />
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setMathOpen(false)}>{t('actions.cancel')}</Button>
          <Button variant="contained" disabled={!mathLatex.trim()} onClick={confirmInsertMath}>
            {t('actions.add')}
          </Button>
        </DialogActions>
      </Dialog>
    </Box>
  );
}
