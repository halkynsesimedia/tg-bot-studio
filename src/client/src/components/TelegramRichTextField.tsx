import React, { useRef, useState } from 'react';
import {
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
  Menu,
  MenuItem,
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
import VisibilityOutlinedIcon from '@mui/icons-material/VisibilityOutlined';
import OpenInFullIcon from '@mui/icons-material/OpenInFull';
import CloseFullscreenIcon from '@mui/icons-material/CloseFullscreen';
import { useTranslation } from 'react-i18next';
import {
  insertTelegramImage,
  insertTelegramLink,
  insertTelegramList,
  insertTelegramMath,
  insertTelegramSnippet,
  insertTelegramTable,
  isRichArticleHtml,
  sanitizeTelegramPreviewHtml,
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
}

const PREVIEW_SX = {
  fontSize: '0.92rem',
  lineHeight: 1.6,
  whiteSpace: 'pre-wrap',
  wordBreak: 'break-word',
  '& h1': { fontSize: '1.45rem', fontWeight: 700, my: 1 },
  '& h2': { fontSize: '1.22rem', fontWeight: 700, my: 0.85 },
  '& h3': { fontSize: '1.05rem', fontWeight: 700, my: 0.7 },
  '& p': { my: 0.5 },
  '& hr': { border: 0, borderTop: '1px solid', borderColor: 'divider', my: 1.5 },
  '& footer': { display: 'block', fontSize: '0.8rem', color: 'text.secondary', mt: 1 },
  '& ul, & ol': { my: 0.75, pl: 3 },
  '& li': { my: 0.25 },
  '& a': { color: 'primary.main', textDecoration: 'underline' },
  '& mark': { bgcolor: 'warning.light', color: 'warning.contrastText', px: 0.35, borderRadius: 0.5 },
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
    fontSize: '0.85rem',
  },
  '& th, & td': {
    border: '1px solid',
    borderColor: 'divider',
    px: 1,
    py: 0.5,
    textAlign: 'left',
  },
  '& th': { bgcolor: 'action.hover', fontWeight: 600 },
  '& figure': { m: 0, my: 1 },
  '& figcaption': { fontSize: '0.8rem', color: 'text.secondary', mt: 0.5 },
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
    bgcolor: 'text.primary',
    color: 'transparent',
    borderRadius: 0.5,
    px: 0.4,
    cursor: 'pointer',
    transition: 'all 0.15s ease',
    '&:hover': {
      bgcolor: 'action.selected',
      color: 'inherit',
    },
  },
} as const;

/**
 * Telegram HTML & Bot API 10.1+ Native Rich Message (Article) editor with
 * undo/redo, headings, lists/checklists, tables, links, inline images, LaTeX
 * math formulas, live preview, and fullscreen split-pane Article mode.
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
}: TelegramRichTextFieldProps): React.ReactElement {
  const { t } = useTranslation();
  const inlineRef = useRef<HTMLTextAreaElement | null>(null);
  const fullRef = useRef<HTMLTextAreaElement | null>(null);

  const [showPreview, setShowPreview] = useState(false);
  const [fullscreen, setFullscreen] = useState(false);
  const [undoStack, setUndoStack] = useState<string[]>([]);
  const [redoStack, setRedoStack] = useState<string[]>([]);

  // Dropdown menus
  const [headingAnchor, setHeadingAnchor] = useState<HTMLElement | null>(null);
  const [listAnchor, setListAnchor] = useState<HTMLElement | null>(null);

  // Insert dialogs
  const [savedSelection, setSavedSelection] = useState<{ start: number; end: number }>({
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

  const activeInput = (): HTMLTextAreaElement | null =>
    fullscreen ? fullRef.current : inlineRef.current;

  function commitValue(nextValue: string, selStart?: number, selEnd?: number): void {
    if (nextValue !== value) {
      setUndoStack((prev) => [...prev.slice(-39), value]);
      setRedoStack([]);
    }
    onChange(nextValue);
    if (selStart !== undefined && selEnd !== undefined) {
      requestAnimationFrame(() => {
        const el = activeInput();
        if (!el) return;
        el.focus();
        el.setSelectionRange(selStart, selEnd);
      });
    }
  }

  function applyEdit(fn: (start: number, end: number) => SelectionEditResult): void {
    const el = activeInput();
    const start = el?.selectionStart ?? value.length;
    const end = el?.selectionEnd ?? value.length;
    const next = fn(start, end);
    commitValue(next.value, next.selectionStart, next.selectionEnd);
  }

  function applyTag(tag: TelegramFormatTag): void {
    applyEdit((start, end) => toggleTelegramTag(value, start, end, tag));
  }

  function handleUndo(): void {
    if (undoStack.length === 0) return;
    const previous = undoStack[undoStack.length - 1];
    setUndoStack((s) => s.slice(0, -1));
    setRedoStack((s) => [...s.slice(-39), value]);
    onChange(previous);
  }

  function handleRedo(): void {
    if (redoStack.length === 0) return;
    const next = redoStack[redoStack.length - 1];
    setRedoStack((s) => s.slice(0, -1));
    setUndoStack((s) => [...s.slice(-39), value]);
    onChange(next);
  }

  function captureSelection(): { start: number; end: number } {
    const el = activeInput();
    const sel = { start: el?.selectionStart ?? value.length, end: el?.selectionEnd ?? value.length };
    setSavedSelection(sel);
    return sel;
  }

  function openLinkDialog(): void {
    const sel = captureSelection();
    setLinkText(value.slice(sel.start, sel.end));
    setLinkUrl('');
    setLinkOpen(true);
  }

  function confirmInsertLink(): void {
    if (!linkUrl.trim()) return;
    const next = insertTelegramLink(
      value,
      savedSelection.start,
      savedSelection.end,
      linkUrl,
      linkText,
    );
    setLinkOpen(false);
    commitValue(next.value, next.selectionStart, next.selectionEnd);
  }

  function openTableDialog(): void {
    captureSelection();
    setTableRows(2);
    setTableCols(2);
    setTableOpen(true);
  }

  function confirmInsertTable(): void {
    const next = insertTelegramTable(
      value,
      savedSelection.start,
      savedSelection.end,
      tableRows,
      tableCols,
    );
    setTableOpen(false);
    commitValue(next.value, next.selectionStart, next.selectionEnd);
  }

  function openImageDialog(): void {
    captureSelection();
    setImageUrl('');
    setImageCaption('');
    setImageOpen(true);
  }

  function confirmInsertImage(): void {
    if (!imageUrl.trim()) return;
    const next = insertTelegramImage(
      value,
      savedSelection.start,
      savedSelection.end,
      imageUrl,
      imageCaption,
    );
    setImageOpen(false);
    commitValue(next.value, next.selectionStart, next.selectionEnd);
  }

  function openMathDialog(): void {
    const sel = captureSelection();
    const selected = value.slice(sel.start, sel.end).trim();
    setMathLatex(selected || 'E = mc^2');
    setMathBlock(true);
    setMathOpen(true);
  }

  function confirmInsertMath(): void {
    const next = insertTelegramMath(
      value,
      savedSelection.start,
      savedSelection.end,
      mathLatex,
      mathBlock,
    );
    setMathOpen(false);
    commitValue(next.value, next.selectionStart, next.selectionEnd);
  }

  function handleKeyDown(event: React.KeyboardEvent<HTMLDivElement>): void {
    if (disabled) return;
    const mod = event.ctrlKey || event.metaKey;
    if (!mod || event.altKey) return;
    const key = event.key.toLowerCase();
    if (key === 'b') {
      event.preventDefault();
      applyTag('b');
    } else if (key === 'i') {
      event.preventDefault();
      applyTag('i');
    } else if (key === 'u') {
      event.preventDefault();
      applyTag('u');
    } else if (key === 'k') {
      event.preventDefault();
      openLinkDialog();
    } else if (key === 'z' && event.shiftKey) {
      event.preventDefault();
      handleRedo();
    } else if (key === 'z') {
      if (undoStack.length > 0) {
        event.preventDefault();
        handleUndo();
      }
    }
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
                onMouseDown={(e) => e.preventDefault()}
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
                onClick={() => applyTag('b')}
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
                onClick={() => applyTag('i')}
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
                onClick={() => applyTag('u')}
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
                onClick={() => applyTag('s')}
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
                onClick={() => applyTag('code')}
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
                onClick={() => applyTag('pre')}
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
                onClick={() => applyTag('blockquote')}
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
                onClick={() => applyTag('tg-spoiler')}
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
                onMouseDown={(e) => e.preventDefault()}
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
          {!isFullscreenBar && (
            <Button
              size="small"
              variant={showPreview ? 'contained' : 'text'}
              startIcon={<VisibilityOutlinedIcon sx={{ fontSize: 16 }} />}
              onClick={() => setShowPreview((v) => !v)}
              sx={{ py: 0.2, px: 0.9, minHeight: 26, fontSize: '0.75rem' }}
            >
              {t('richText.preview')}
            </Button>
          )}
          <Tooltip
            title={isFullscreenBar ? t('richText.exitFullscreen') : t('richText.fullscreen')}
          >
            <IconButton
              size="small"
              onClick={() => setFullscreen((v) => !v)}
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

  function renderPreviewCard(): React.ReactElement {
    return (
      <Box
        sx={{
          p: 1.5,
          borderRadius: 1.5,
          border: '1px solid',
          borderColor: 'divider',
          bgcolor: 'background.paper',
          height: fullscreen ? '100%' : 'auto',
          overflowY: fullscreen ? 'auto' : 'visible',
        }}
      >
        <Typography
          variant="caption"
          color="text.secondary"
          sx={{ display: 'block', mb: 0.75, fontWeight: 600 }}
        >
          {t('richText.previewTitle')}
        </Typography>
        {value.trim() ? (
          <Box
            sx={PREVIEW_SX}
            dangerouslySetInnerHTML={{ __html: sanitizeTelegramPreviewHtml(value) }}
          />
        ) : (
          <Typography variant="caption" color="text.secondary">
            {t('richText.previewEmpty')}
          </Typography>
        )}
      </Box>
    );
  }

  return (
    <Box sx={{ width: fullWidth ? '100%' : 'auto' }}>
      {renderToolbar(false)}

      <TextField
        inputRef={inlineRef}
        label={label}
        placeholder={placeholder}
        multiline
        minRows={minRows}
        size={size}
        fullWidth={fullWidth}
        disabled={disabled}
        value={value}
        onChange={(event) => commitValue(event.target.value)}
        onKeyDown={handleKeyDown}
        helperText={helperText}
        sx={{
          '& .MuiOutlinedInput-root': {
            borderTopLeftRadius: 0,
            borderTopRightRadius: 0,
          },
        }}
      />

      {showPreview && <Box sx={{ mt: 1 }}>{renderPreviewCard()}</Box>}

      {/* Headings & Blocks Menu */}
      <Menu
        anchorEl={headingAnchor}
        open={Boolean(headingAnchor)}
        onClose={() => setHeadingAnchor(null)}
      >
        <MenuItem
          onClick={() => {
            setHeadingAnchor(null);
            applyTag('h1');
          }}
        >
          <Typography variant="subtitle1" sx={{ fontWeight: 700 }}>
            {t('richText.heading1')}
          </Typography>
        </MenuItem>
        <MenuItem
          onClick={() => {
            setHeadingAnchor(null);
            applyTag('h2');
          }}
        >
          <Typography variant="subtitle2" sx={{ fontWeight: 700 }}>
            {t('richText.heading2')}
          </Typography>
        </MenuItem>
        <MenuItem
          onClick={() => {
            setHeadingAnchor(null);
            applyTag('h3');
          }}
        >
          <Typography variant="body2" sx={{ fontWeight: 700 }}>
            {t('richText.heading3')}
          </Typography>
        </MenuItem>
        <Divider />
        <MenuItem
          onClick={() => {
            setHeadingAnchor(null);
            applyTag('mark');
          }}
        >
          {t('richText.highlight')}
        </MenuItem>
        <MenuItem
          onClick={() => {
            setHeadingAnchor(null);
            applyEdit((s, e) => {
              const sel = value.slice(s, e) || 'Alıntı metni';
              return insertTelegramSnippet(
                value,
                s,
                e,
                `<blockquote expandable>${sel}</blockquote>`,
              );
            });
          }}
        >
          {t('richText.expandableQuote')}
        </MenuItem>
        <MenuItem
          onClick={() => {
            setHeadingAnchor(null);
            applyTag('aside');
          }}
        >
          {t('richText.pullQuote')}
        </MenuItem>
        <MenuItem
          onClick={() => {
            setHeadingAnchor(null);
            applyEdit((s, e) => {
              const sel = value.slice(s, e) || 'Detay içeriği';
              return insertTelegramSnippet(
                value,
                s,
                e,
                `<details><summary>Başlık</summary>${sel}</details>`,
              );
            });
          }}
        >
          {t('richText.detailsBox')}
        </MenuItem>
        <MenuItem
          onClick={() => {
            setHeadingAnchor(null);
            applyEdit((s, e) => insertTelegramSnippet(value, s, e, '\n<hr/>\n'));
          }}
        >
          {t('richText.divider')}
        </MenuItem>
        <MenuItem
          onClick={() => {
            setHeadingAnchor(null);
            applyTag('footer');
          }}
        >
          {t('richText.footer')}
        </MenuItem>
      </Menu>

      {/* Lists Menu */}
      <Menu
        anchorEl={listAnchor}
        open={Boolean(listAnchor)}
        onClose={() => setListAnchor(null)}
      >
        <MenuItem
          onClick={() => {
            setListAnchor(null);
            applyEdit((s, e) => insertTelegramList(value, s, e, 'ul'));
          }}
        >
          {t('richText.bulletList')}
        </MenuItem>
        <MenuItem
          onClick={() => {
            setListAnchor(null);
            applyEdit((s, e) => insertTelegramList(value, s, e, 'ol'));
          }}
        >
          {t('richText.numberedList')}
        </MenuItem>
        <MenuItem
          onClick={() => {
            setListAnchor(null);
            applyEdit((s, e) => insertTelegramList(value, s, e, 'checklist'));
          }}
        >
          {t('richText.checklist')}
        </MenuItem>
      </Menu>

      {/* Fullscreen Article Mode Dialog */}
      <Dialog open={fullscreen} onClose={() => setFullscreen(false)} fullScreen>
        <DialogTitle sx={{ pb: 1 }}>{label || t('richText.articleEditorTitle')}</DialogTitle>
        <DialogContent sx={{ display: 'flex', flexDirection: 'column', gap: 1.5, pt: 1 }}>
          {renderToolbar(true)}
          <Box
            sx={{
              flex: 1,
              display: 'grid',
              gridTemplateColumns: { xs: '1fr', md: '1fr 1fr' },
              gap: 2,
              minHeight: 0,
            }}
          >
            <TextField
              inputRef={fullRef}
              multiline
              value={value}
              onChange={(event) => commitValue(event.target.value)}
              onKeyDown={handleKeyDown}
              placeholder={placeholder}
              fullWidth
              sx={{
                height: '100%',
                '& .MuiInputBase-root': { height: '100%', alignItems: 'flex-start' },
                '& textarea': { height: '100% !important', overflowY: 'auto !important' },
              }}
            />
            {renderPreviewCard()}
          </Box>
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
