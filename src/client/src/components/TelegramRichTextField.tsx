import React, { useRef, useState } from 'react';
import {
  Box,
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Divider,
  IconButton,
  Stack,
  TextField,
  Tooltip,
  Typography,
} from '@mui/material';
import FormatBoldIcon from '@mui/icons-material/FormatBold';
import FormatItalicIcon from '@mui/icons-material/FormatItalic';
import FormatUnderlinedIcon from '@mui/icons-material/FormatUnderlined';
import FormatStrikethroughIcon from '@mui/icons-material/FormatStrikethrough';
import CodeIcon from '@mui/icons-material/Code';
import DataObjectIcon from '@mui/icons-material/DataObject';
import FormatQuoteIcon from '@mui/icons-material/FormatQuote';
import VisibilityOffOutlinedIcon from '@mui/icons-material/VisibilityOffOutlined';
import VisibilityOutlinedIcon from '@mui/icons-material/VisibilityOutlined';
import LinkIcon from '@mui/icons-material/Link';
import { useTranslation } from 'react-i18next';
import {
  insertTelegramLink,
  sanitizeTelegramPreviewHtml,
  toggleTelegramTag,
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

/**
 * Telegram HTML rich-text editor with formatting toolbar, keyboard shortcuts
 * (Ctrl/Cmd+B/I/U/K), and toggleable live Telegram preview.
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
  const inputRef = useRef<HTMLTextAreaElement | null>(null);
  const [showPreview, setShowPreview] = useState(false);
  const [linkDialogOpen, setLinkDialogOpen] = useState(false);
  const [linkUrl, setLinkUrl] = useState('');
  const [linkText, setLinkText] = useState('');
  const [savedSelection, setSavedSelection] = useState<{ start: number; end: number }>({
    start: 0,
    end: 0,
  });

  function applyTag(tag: TelegramFormatTag): void {
    const el = inputRef.current;
    const start = el?.selectionStart ?? value.length;
    const end = el?.selectionEnd ?? value.length;
    const next = toggleTelegramTag(value, start, end, tag);
    onChange(next.value);
    requestAnimationFrame(() => {
      if (!inputRef.current) return;
      inputRef.current.focus();
      inputRef.current.setSelectionRange(next.selectionStart, next.selectionEnd);
    });
  }

  function openLinkDialog(): void {
    const el = inputRef.current;
    const start = el?.selectionStart ?? value.length;
    const end = el?.selectionEnd ?? value.length;
    setSavedSelection({ start, end });
    setLinkText(value.slice(start, end));
    setLinkUrl('');
    setLinkDialogOpen(true);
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
    onChange(next.value);
    setLinkDialogOpen(false);
    requestAnimationFrame(() => {
      if (!inputRef.current) return;
      inputRef.current.focus();
      inputRef.current.setSelectionRange(next.selectionStart, next.selectionEnd);
    });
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
    }
  }

  const formatButtons: Array<{
    tag: TelegramFormatTag;
    title: string;
    icon: React.ReactElement;
  }> = [
    { tag: 'b', title: `${t('richText.bold')} (Ctrl+B)`, icon: <FormatBoldIcon fontSize="small" /> },
    {
      tag: 'i',
      title: `${t('richText.italic')} (Ctrl+I)`,
      icon: <FormatItalicIcon fontSize="small" />,
    },
    {
      tag: 'u',
      title: `${t('richText.underline')} (Ctrl+U)`,
      icon: <FormatUnderlinedIcon fontSize="small" />,
    },
    {
      tag: 's',
      title: t('richText.strikethrough'),
      icon: <FormatStrikethroughIcon fontSize="small" />,
    },
    { tag: 'code', title: t('richText.code'), icon: <CodeIcon fontSize="small" /> },
    { tag: 'pre', title: t('richText.codeBlock'), icon: <DataObjectIcon fontSize="small" /> },
    { tag: 'blockquote', title: t('richText.quote'), icon: <FormatQuoteIcon fontSize="small" /> },
    {
      tag: 'tg-spoiler',
      title: t('richText.spoiler'),
      icon: <VisibilityOffOutlinedIcon fontSize="small" />,
    },
  ];

  return (
    <Box sx={{ width: fullWidth ? '100%' : 'auto' }}>
      <Stack
        direction="row"
        spacing={0.25}
        useFlexGap
        sx={{
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          px: 0.75,
          py: 0.4,
          border: '1px solid',
          borderBottom: 'none',
          borderColor: 'divider',
          borderTopLeftRadius: 8,
          borderTopRightRadius: 8,
          bgcolor: 'action.hover',
        }}
      >
        <Stack direction="row" spacing={0.25} useFlexGap sx={{ alignItems: 'center', flexWrap: 'wrap' }}>
          {formatButtons.map((btn) => (
            <Tooltip key={btn.tag} title={btn.title}>
              <span>
                <IconButton
                  size="small"
                  disabled={disabled}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => applyTag(btn.tag)}
                  aria-label={btn.title}
                  sx={{ p: 0.5 }}
                >
                  {btn.icon}
                </IconButton>
              </span>
            </Tooltip>
          ))}
          <Divider orientation="vertical" flexItem sx={{ mx: 0.5 }} />
          <Tooltip title={`${t('richText.link')} (Ctrl+K)`}>
            <span>
              <IconButton
                size="small"
                disabled={disabled}
                onMouseDown={(e) => e.preventDefault()}
                onClick={openLinkDialog}
                aria-label={t('richText.link')}
                sx={{ p: 0.5 }}
              >
                <LinkIcon fontSize="small" />
              </IconButton>
            </span>
          </Tooltip>
        </Stack>

        <Button
          size="small"
          variant={showPreview ? 'contained' : 'text'}
          startIcon={<VisibilityOutlinedIcon sx={{ fontSize: 16 }} />}
          onClick={() => setShowPreview((v) => !v)}
          sx={{ py: 0.25, px: 1, minHeight: 26, fontSize: '0.75rem' }}
        >
          {t('richText.preview')}
        </Button>
      </Stack>

      <TextField
        inputRef={inputRef}
        label={label}
        placeholder={placeholder}
        multiline
        minRows={minRows}
        size={size}
        fullWidth={fullWidth}
        disabled={disabled}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        onKeyDown={handleKeyDown}
        helperText={helperText}
        sx={{
          '& .MuiOutlinedInput-root': {
            borderTopLeftRadius: 0,
            borderTopRightRadius: 0,
          },
        }}
      />

      {showPreview && (
        <Box
          sx={{
            mt: 1,
            p: 1.5,
            borderRadius: 1.5,
            border: '1px solid',
            borderColor: 'divider',
            bgcolor: 'background.paper',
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
              sx={{
                fontSize: '0.9rem',
                lineHeight: 1.5,
                whiteSpace: 'pre-wrap',
                wordBreak: 'break-word',
                '& a': { color: 'primary.main', textDecoration: 'underline' },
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
                  p: 1,
                  my: 0.75,
                  borderRadius: 1,
                  bgcolor: 'action.hover',
                  overflowX: 'auto',
                  fontSize: '0.85em',
                },
                '& blockquote': {
                  m: 0,
                  my: 0.75,
                  pl: 1.25,
                  py: 0.5,
                  borderLeft: '3px solid',
                  borderColor: 'primary.main',
                  bgcolor: 'action.hover',
                  borderRadius: '0 6px 6px 0',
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
              }}
              dangerouslySetInnerHTML={{ __html: sanitizeTelegramPreviewHtml(value) }}
            />
          ) : (
            <Typography variant="caption" color="text.secondary">
              {t('richText.previewEmpty')}
            </Typography>
          )}
        </Box>
      )}

      <Dialog
        open={linkDialogOpen}
        onClose={() => setLinkDialogOpen(false)}
        maxWidth="xs"
        fullWidth
      >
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
          <Button onClick={() => setLinkDialogOpen(false)}>{t('actions.cancel')}</Button>
          <Button variant="contained" disabled={!linkUrl.trim()} onClick={confirmInsertLink}>
            {t('actions.add')}
          </Button>
        </DialogActions>
      </Dialog>
    </Box>
  );
}
