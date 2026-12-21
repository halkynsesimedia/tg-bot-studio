import React, { useEffect, useState } from 'react';
import {
  Box,
  Button,
  Chip,
  CircularProgress,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Divider,
  IconButton,
  ListItemIcon,
  ListItemText,
  Menu,
  MenuItem,
  Stack,
  TextField,
  Tooltip,
  Typography,
} from '@mui/material';
import PostAddIcon from '@mui/icons-material/PostAdd';
import SettingsOutlinedIcon from '@mui/icons-material/SettingsOutlined';
import EditOutlinedIcon from '@mui/icons-material/EditOutlined';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutlined';
import AddIcon from '@mui/icons-material/Add';
import AutoAwesomeIcon from '@mui/icons-material/AutoAwesome';
import { useTranslation } from 'react-i18next';
import { ConnectionSelect } from './ConnectionSelect';
import { useBots } from '../context/BotContext';
import { useSnackbar } from '../context/SnackbarContext';
import { apiFetch } from '../services/api';
import { localizedErrorMessage } from '../utils/errors';
import { sanitizeTelegramPreviewHtml } from '../utils/telegramHtml';

export interface FooterPreset {
  id: string;
  name: string;
  html: string;
  chatId?: string;
}

interface ModuleStateRow {
  moduleKey: string;
  isEnabled: boolean;
  config: Record<string, unknown>;
}

function parsePresets(raw: unknown): FooterPreset[] {
  if (!Array.isArray(raw)) return [];
  const out: FooterPreset[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    const id = String(obj.id ?? '').trim();
    const name = String(obj.name ?? '').trim();
    const html = String(obj.html ?? '').trim();
    const chatId = String(obj.chatId ?? '').trim() || undefined;
    if (id && name && html) {
      out.push({ id, name, html, ...(chatId ? { chatId } : {}) });
    }
  }
  return out;
}

function stripTagsPreview(html: string): string {
  return html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 64);
}

function makePresetId(): string {
  return `ft_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

/**
 * Modular one-click Footer / Signature Presets dropdown + in-place manager
 * stored per-bot inside the `scheduler` module config (`footerPresets`).
 */
export default function FooterPresetsMenu({
  onInsert,
  disabled = false,
  selectedChatIds,
  currentValue = '',
}: {
  onInsert: (html: string) => void;
  disabled?: boolean;
  selectedChatIds?: string[];
  currentValue?: string;
}): React.ReactElement | null {
  const { t } = useTranslation();
  const { activeBot } = useBots();
  const { showSuccess, showError } = useSnackbar();
  const botId = activeBot?.id;

  const [anchorEl, setAnchorEl] = useState<HTMLElement | null>(null);
  const [manageOpen, setManageOpen] = useState(false);
  const [presets, setPresets] = useState<FooterPreset[]>([]);
  const [moduleRow, setModuleRow] = useState<ModuleStateRow | null>(null);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);

  // Add/Edit form inside Manage dialog
  const [editingId, setEditingId] = useState<string | null>(null);
  const [nameInput, setNameInput] = useState('');
  const [htmlInput, setHtmlInput] = useState('');
  const [chatIdInput, setChatIdInput] = useState('');

  async function loadPresets(): Promise<void> {
    if (!botId) return;
    setLoading(true);
    try {
      const rows = await apiFetch<ModuleStateRow[]>(`/api/bots/${botId}/modules`);
      const sched = rows.find((r) => r.moduleKey === 'scheduler') ?? null;
      setModuleRow(sched);
      setPresets(parsePresets(sched?.config?.footerPresets));
    } catch {
      // Silently ignore if modules endpoint is unavailable
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadPresets();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [botId]);

  if (!botId) return null;

  async function persistPresets(nextPresets: FooterPreset[]): Promise<void> {
    if (!botId) return;
    setSaving(true);
    try {
      // Refresh latest module config before saving to avoid clobbering sibling keys
      const rows = await apiFetch<ModuleStateRow[]>(`/api/bots/${botId}/modules`);
      const sched = rows.find((r) => r.moduleKey === 'scheduler') ?? moduleRow;
      const baseConfig = sched?.config ?? {};
      const isEnabled = sched ? Boolean(sched.isEnabled) : true;

      await apiFetch(`/api/bots/${botId}/modules/scheduler`, {
        method: 'PUT',
        body: JSON.stringify({
          isEnabled,
          config: {
            ...baseConfig,
            footerPresets: nextPresets,
          },
        }),
      });
      setPresets(nextPresets);
      setModuleRow({ moduleKey: 'scheduler', isEnabled, config: { ...baseConfig, footerPresets: nextPresets } });
      showSuccess(t('richText.footerSaved'));
    } catch (err) {
      showError(localizedErrorMessage(err as Error));
    } finally {
      setSaving(false);
    }
  }

  function resetForm(): void {
    setEditingId(null);
    setNameInput('');
    setHtmlInput('');
    setChatIdInput('');
  }

  function startEdit(preset: FooterPreset): void {
    setEditingId(preset.id);
    setNameInput(preset.name);
    setHtmlInput(preset.html);
    setChatIdInput(preset.chatId ?? '');
  }

  async function handleSavePreset(): Promise<void> {
    const cleanName = nameInput.trim();
    const cleanHtml = htmlInput.trim();
    const cleanChatId = chatIdInput.trim() || undefined;
    if (!cleanName || !cleanHtml) return;

    const nextPresets = editingId
      ? presets.map((p) =>
          p.id === editingId
            ? { id: p.id, name: cleanName, html: cleanHtml, ...(cleanChatId ? { chatId: cleanChatId } : {}) }
            : p,
        )
      : [
          ...presets,
          { id: makePresetId(), name: cleanName, html: cleanHtml, ...(cleanChatId ? { chatId: cleanChatId } : {}) },
        ];

    await persistPresets(nextPresets);
    resetForm();
  }

  async function handleDeletePreset(id: string): Promise<void> {
    const nextPresets = presets.filter((p) => p.id !== id);
    await persistPresets(nextPresets);
    if (editingId === id) resetForm();
  }

  function appendSnippet(snippet: string): void {
    setHtmlInput((prev) => `${prev}${prev && !prev.endsWith('\n') ? '\n' : ''}${snippet}`);
  }

  const matchedPreset =
    selectedChatIds && selectedChatIds.length > 0
      ? presets.find(
          (p) =>
            p.chatId &&
            selectedChatIds.includes(p.chatId) &&
            !currentValue.includes(p.html.trim()),
        )
      : undefined;

  return (
    <>
      <Tooltip title={t('richText.footersTooltip')}>
        <span>
          <Button
            size="small"
            variant="text"
            disabled={disabled}
            startIcon={<PostAddIcon sx={{ fontSize: 17 }} />}
            onMouseDown={(e) => e.preventDefault()}
            onClick={(e) => {
              setAnchorEl(e.currentTarget);
              void loadPresets();
            }}
            sx={{ py: 0.2, px: 0.85, minHeight: 26, fontSize: '0.75rem' }}
          >
            {t('richText.footers')}
          </Button>
        </span>
      </Tooltip>

      {matchedPreset && (
        <Tooltip title={t('richText.suggestedFooterTooltip')}>
          <Chip
            size="small"
            color="primary"
            variant="outlined"
            icon={<AutoAwesomeIcon sx={{ fontSize: 14 }} />}
            label={`+ ${matchedPreset.name}`}
            onClick={() => onInsert(matchedPreset.html)}
            sx={{ height: 24, fontSize: '0.72rem' }}
          />
        </Tooltip>
      )}

      <Menu
        anchorEl={anchorEl}
        open={Boolean(anchorEl)}
        onClose={() => setAnchorEl(null)}
        slotProps={{ paper: { sx: { minWidth: 240, maxWidth: 340 } } }}
      >
        {loading && presets.length === 0 ? (
          <MenuItem disabled>
            <CircularProgress size={16} sx={{ mr: 1 }} />
            <ListItemText primary={t('common.loading')} />
          </MenuItem>
        ) : presets.length === 0 ? (
          <MenuItem disabled>
            <ListItemText
              primary={t('richText.noFootersYet')}
              slotProps={{ primary: { variant: 'caption' } }}
            />
          </MenuItem>
        ) : (
          presets.map((preset) => (
            <MenuItem
              key={preset.id}
              onClick={() => {
                setAnchorEl(null);
                onInsert(preset.html);
              }}
            >
              <ListItemText
                primary={preset.name}
                secondary={stripTagsPreview(preset.html)}
                slotProps={{
                  primary: { variant: 'body2', sx: { fontWeight: 600 } },
                  secondary: { variant: 'caption', noWrap: true },
                }}
              />
            </MenuItem>
          ))
        )}
        <Divider />
        <MenuItem
          onClick={() => {
            setAnchorEl(null);
            resetForm();
            setManageOpen(true);
          }}
        >
          <ListItemIcon>
            <SettingsOutlinedIcon fontSize="small" />
          </ListItemIcon>
          <ListItemText primary={t('richText.manageFooters')} />
        </MenuItem>
      </Menu>

      <Dialog
        open={manageOpen}
        onClose={() => setManageOpen(false)}
        maxWidth="sm"
        fullWidth
      >
        <DialogTitle>{t('richText.manageFootersTitle')}</DialogTitle>
        <DialogContent dividers>
          <Stack spacing={2}>
            {/* Saved footers list */}
            {presets.length > 0 && (
              <Stack spacing={1}>
                {presets.map((preset) => (
                  <Box
                    key={preset.id}
                    sx={{
                      p: 1.25,
                      border: '1px solid',
                      borderColor: editingId === preset.id ? 'primary.main' : 'divider',
                      borderRadius: 1,
                    }}
                  >
                    <Stack
                      direction="row"
                      spacing={1}
                      sx={{ alignItems: 'center', justifyContent: 'space-between', mb: 0.5 }}
                    >
                      <Typography variant="subtitle2" sx={{ fontWeight: 600 }}>
                        {preset.name}
                      </Typography>
                      <Stack direction="row" spacing={0.25}>
                        <Button
                          size="small"
                          onClick={() => {
                            onInsert(preset.html);
                            setManageOpen(false);
                          }}
                        >
                          {t('richText.insertNow')}
                        </Button>
                        <IconButton size="small" onClick={() => startEdit(preset)}>
                          <EditOutlinedIcon fontSize="small" />
                        </IconButton>
                        <IconButton
                          size="small"
                          color="error"
                          disabled={saving}
                          onClick={() => void handleDeletePreset(preset.id)}
                        >
                          <DeleteOutlineIcon fontSize="small" />
                        </IconButton>
                      </Stack>
                    </Stack>
                    <Box
                      sx={{
                        fontSize: '0.84rem',
                        lineHeight: 1.5,
                        whiteSpace: 'pre-wrap',
                        color: 'text.secondary',
                        '& a': { color: 'primary.main', textDecoration: 'underline' },
                      }}
                      dangerouslySetInnerHTML={{
                        __html: sanitizeTelegramPreviewHtml(preset.html),
                      }}
                    />
                  </Box>
                ))}
              </Stack>
            )}

            <Divider />

            {/* Add / Edit form */}
            <Typography variant="subtitle2" sx={{ fontWeight: 600 }}>
              {editingId ? t('richText.editFooter') : t('richText.addFooter')}
            </Typography>
            <TextField
              size="small"
              label={t('richText.footerNameLabel')}
              placeholder={t('richText.footerNamePlaceholder')}
              value={nameInput}
              onChange={(e) => setNameInput(e.target.value)}
              fullWidth
            />
            <ConnectionSelect
              botId={botId}
              label={t('richText.footerChatLabel')}
              value={chatIdInput}
              onChange={setChatIdInput}
              helperText={t('richText.footerChatHelp')}
            />
            <Box>
              <TextField
                size="small"
                multiline
                minRows={4}
                label={t('richText.footerContentLabel')}
                placeholder={t('richText.footerContentPlaceholder')}
                value={htmlInput}
                onChange={(e) => setHtmlInput(e.target.value)}
                fullWidth
              />
              <Stack direction="row" spacing={0.75} useFlexGap sx={{ mt: 0.75, flexWrap: 'wrap' }}>
                <Chip
                  size="small"
                  variant="outlined"
                  label={t('richText.snippetDivider')}
                  onClick={() => appendSnippet('──────────────')}
                />
                <Chip
                  size="small"
                  variant="outlined"
                  label={t('richText.snippetChannel')}
                  onClick={() => appendSnippet('📢 <b>Kanal Adı</b>')}
                />
                <Chip
                  size="small"
                  variant="outlined"
                  label={t('richText.snippetLink')}
                  onClick={() => appendSnippet('👉 <a href="https://t.me/kanal">Takip Et</a>')}
                />
                <Chip
                  size="small"
                  variant="outlined"
                  label={t('richText.snippetSocials')}
                  onClick={() =>
                    appendSnippet(
                      '<a href="https://t.me/kanal">Telegram</a> • <a href="https://youtube.com/@kanal">YouTube</a> • <a href="https://x.com/kanal">X</a>',
                    )
                  }
                />
              </Stack>
            </Box>

            {htmlInput.trim() && (
              <Box
                sx={{
                  p: 1.25,
                  borderRadius: 1,
                  bgcolor: 'action.hover',
                  fontSize: '0.86rem',
                  lineHeight: 1.5,
                  whiteSpace: 'pre-wrap',
                  '& a': { color: 'primary.main', textDecoration: 'underline' },
                }}
              >
                <Typography
                  variant="caption"
                  color="text.secondary"
                  sx={{ display: 'block', mb: 0.5, fontWeight: 600 }}
                >
                  {t('richText.previewTitle')}
                </Typography>
                <Box
                  dangerouslySetInnerHTML={{ __html: sanitizeTelegramPreviewHtml(htmlInput) }}
                />
              </Box>
            )}

            <Stack direction="row" spacing={1} sx={{ justifyContent: 'flex-end' }}>
              {editingId && (
                <Button size="small" onClick={resetForm}>
                  {t('actions.cancel')}
                </Button>
              )}
              <Button
                size="small"
                variant="contained"
                startIcon={saving ? <CircularProgress size={14} /> : <AddIcon />}
                disabled={saving || !nameInput.trim() || !htmlInput.trim()}
                onClick={() => void handleSavePreset()}
              >
                {editingId ? t('actions.save') : t('richText.addFooter')}
              </Button>
            </Stack>
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setManageOpen(false)}>{t('actions.close')}</Button>
        </DialogActions>
      </Dialog>
    </>
  );
}
