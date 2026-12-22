import React, { useEffect, useState } from 'react';
import {
  Alert,
  Box,
  Button,
  Card,
  CardContent,
  Chip,
  CircularProgress,
  FormControlLabel,
  IconButton,
  Stack,
  Switch,
  TextField,
  Tooltip,
  Typography,
} from '@mui/material';
import AddIcon from '@mui/icons-material/Add';
import ContentCopyIcon from '@mui/icons-material/ContentCopy';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutlined';
import RefreshIcon from '@mui/icons-material/Refresh';
import { useTranslation } from 'react-i18next';
import { apiFetch } from '../../services/api';
import PageHeader from '../../components/PageHeader';
import { useModuleDocs } from '../../context/ModuleDocsContext';
import { useSnackbar } from '../../context/SnackbarContext';
import ConfirmDialog from '../../components/ConfirmDialog';
import MediaPicker from '../../components/MediaPicker';
import type { ModuleEntry } from '../../registry/modules';
import { localizedErrorMessage } from '../../utils/errors';
import { formatDateTime } from '../../utils/format';

/** Library asset row as returned by the API. */
interface MediaAsset {
  id: string;
  name: string;
  source: string;
  value: string;
  kind: string;
  tags: string | null;
  createdAt: string | null;
}

interface ModuleStateRow {
  moduleKey: string;
  isEnabled: boolean;
  config: Record<string, unknown>;
}

/**
 * Shared Media Library page: reusable URL and Telegram file_id assets picked
 * by every media-capable composer (welcome, broadcast, drip, flows, autoresponder),
 * plus optional DM auto-capture for allowed Telegram user IDs.
 */
export default function MediaLibraryPage({
  botId,
  module,
}: {
  botId: string;
  module: ModuleEntry;
}): React.ReactElement {
  const { t } = useTranslation();
  const { openDocs } = useModuleDocs();
  const { showSuccess, showError } = useSnackbar();
  const [assets, setAssets] = useState<MediaAsset[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [deleteId, setDeleteId] = useState<string | null>(null);

  // DM Auto-Capture module config state
  const [moduleEnabled, setModuleEnabled] = useState(true);
  const [autoCaptureDm, setAutoCaptureDm] = useState(false);
  const [allowedUserIdsText, setAllowedUserIdsText] = useState('');
  const [replyOnCapture, setReplyOnCapture] = useState(true);
  const [defaultTags, setDefaultTags] = useState('dm');
  const [savingConfig, setSavingConfig] = useState(false);

  useEffect(() => {
    reload();
    loadConfig();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [botId]);

  function reload(): void {
    apiFetch<MediaAsset[]>(`/api/bots/${botId}/media`)
      .then(setAssets)
      .catch((err: Error) => setError(localizedErrorMessage(err)));
  }

  function loadConfig(): void {
    apiFetch<ModuleStateRow[]>(`/api/bots/${botId}/modules`)
      .then((rows) => {
        const row = rows.find((r) => r.moduleKey === 'media-library');
        if (!row) return;
        setModuleEnabled(Boolean(row.isEnabled));
        const cfg = row.config ?? {};
        setAutoCaptureDm(Boolean(cfg.autoCaptureDm));
        const rawIds = cfg.allowedUserIds;
        setAllowedUserIdsText(
          Array.isArray(rawIds)
            ? rawIds.map(String).join(', ')
            : typeof rawIds === 'string'
              ? rawIds
              : '',
        );
        setReplyOnCapture(cfg.replyOnCapture !== false);
        setDefaultTags(typeof cfg.defaultTags === 'string' ? cfg.defaultTags : 'dm');
      })
      .catch(() => undefined);
  }

  async function saveCaptureConfig(): Promise<void> {
    setSavingConfig(true);
    try {
      const allowedUserIds = allowedUserIdsText
        .split(/[\s,;]+/)
        .map((s) => s.trim())
        .filter((s) => /^\d{4,20}$/.test(s));

      await apiFetch(`/api/bots/${botId}/modules/media-library`, {
        method: 'PUT',
        body: JSON.stringify({
          isEnabled: autoCaptureDm ? true : moduleEnabled,
          config: {
            autoCaptureDm,
            allowedUserIds,
            replyOnCapture,
            defaultTags: defaultTags.trim() || 'dm',
          },
        }),
      });
      if (autoCaptureDm) setModuleEnabled(true);
      setAllowedUserIdsText(allowedUserIds.join(', '));
      showSuccess(t('modules.configSaved'));
    } catch (err) {
      showError(localizedErrorMessage(err as Error));
    } finally {
      setSavingConfig(false);
    }
  }

  function confirmDelete(): void {
    if (deleteId === null) return;
    apiFetch(`/api/bots/${botId}/media/${deleteId}`, { method: 'DELETE' })
      .then(() => {
        setDeleteId(null);
        reload();
      })
      .catch((err: Error) => setError(localizedErrorMessage(err)));
  }

  function copyValue(value: string): void {
    void navigator.clipboard
      ?.writeText(value)
      .then(() => showSuccess(t('actions.copied')))
      .catch(() => undefined);
  }

  return (
    <Box>
      <PageHeader
        title={module.name}
        subtitle={module.description}
        guide={module}
        onDocs={() => openDocs(module)}
        actions={
          <Stack direction="row" spacing={1}>
            <Tooltip title={t('actions.refresh')}>
              <IconButton size="small" onClick={reload}>
                <RefreshIcon fontSize="small" />
              </IconButton>
            </Tooltip>
            <Button
              size="small"
              variant="contained"
              startIcon={<AddIcon />}
              onClick={() => setPickerOpen(true)}
            >
              {t('mediaLibrary.addAsset')}
            </Button>
          </Stack>
        }
      />
      {error && (
        <Alert severity="error" sx={{ mb: 2 }}>
          {error}
        </Alert>
      )}

      <Card sx={{ mb: 2 }}>
        <CardContent>
          <Stack spacing={1.5}>
            <Stack
              direction={{ xs: 'column', sm: 'row' }}
              spacing={1}
              sx={{ justifyContent: 'space-between', alignItems: { sm: 'center' } }}
            >
              <Box>
                <Typography variant="subtitle2" sx={{ fontWeight: 600 }}>
                  {t('mediaLibrary.dmCaptureTitle')}
                </Typography>
                <Typography variant="caption" color="text.secondary">
                  {t('mediaLibrary.dmCaptureSubtitle')}
                </Typography>
              </Box>
              <FormControlLabel
                sx={{ m: 0 }}
                control={
                  <Switch
                    size="small"
                    checked={autoCaptureDm}
                    onChange={(e) => setAutoCaptureDm(e.target.checked)}
                  />
                }
                label={t('mediaLibrary.dmCaptureToggle')}
              />
            </Stack>

            {autoCaptureDm && (
              <Stack spacing={1.5}>
                <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5}>
                  <TextField
                    size="small"
                    label={t('mediaLibrary.allowedUserIdsLabel')}
                    placeholder="123456789"
                    value={allowedUserIdsText}
                    onChange={(e) => setAllowedUserIdsText(e.target.value)}
                    helperText={t('mediaLibrary.allowedUserIdsHelp')}
                    fullWidth
                  />
                  <TextField
                    size="small"
                    label={t('mediaLibrary.defaultTagsLabel')}
                    placeholder="dm"
                    value={defaultTags}
                    onChange={(e) => setDefaultTags(e.target.value)}
                    sx={{ minWidth: { sm: 200 } }}
                  />
                </Stack>
                <Stack
                  direction={{ xs: 'column', sm: 'row' }}
                  spacing={1}
                  sx={{ justifyContent: 'space-between', alignItems: { sm: 'center' } }}
                >
                  <FormControlLabel
                    sx={{ m: 0 }}
                    control={
                      <Switch
                        size="small"
                        checked={replyOnCapture}
                        onChange={(e) => setReplyOnCapture(e.target.checked)}
                      />
                    }
                    label={t('mediaLibrary.replyOnCaptureLabel')}
                  />
                  <Button
                    size="small"
                    variant="contained"
                    disabled={savingConfig}
                    onClick={() => void saveCaptureConfig()}
                  >
                    {savingConfig ? <CircularProgress size={16} /> : t('actions.save')}
                  </Button>
                </Stack>
              </Stack>
            )}

            {!autoCaptureDm && (
              <Box sx={{ display: 'flex', justifyContent: 'flex-end' }}>
                <Button
                  size="small"
                  variant="outlined"
                  disabled={savingConfig}
                  onClick={() => void saveCaptureConfig()}
                >
                  {savingConfig ? <CircularProgress size={16} /> : t('actions.save')}
                </Button>
              </Box>
            )}
          </Stack>
        </CardContent>
      </Card>

      <Card>
        <CardContent>
          <Stack spacing={1}>
            {(assets ?? []).map((asset) => (
              <Stack
                key={asset.id}
                direction="row"
                spacing={1}
                sx={{
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  border: '1px solid',
                  borderColor: 'divider',
                  borderRadius: 1,
                  px: 1.5,
                  py: 1,
                }}
              >
                <Box sx={{ minWidth: 0 }}>
                  <Stack
                    direction="row"
                    spacing={0.5}
                    useFlexGap
                    sx={{
                      alignItems: 'center',
                      flexWrap: 'wrap',
                    }}
                  >
                    <Typography
                      variant="body2"
                      sx={{
                        fontWeight: 600,
                      }}
                    >
                      {asset.name}
                    </Typography>
                    <Chip size="small" label={asset.kind} />
                    <Chip
                      size="small"
                      variant="outlined"
                      label={asset.source === 'url' ? 'URL' : 'file_id'}
                    />
                    {asset.tags
                      ? asset.tags
                          .split(',')
                          .filter(Boolean)
                          .map((tag) => <Chip key={tag} size="small" label={tag.trim()} />)
                      : null}
                  </Stack>
                  <Typography
                    variant="caption"
                    noWrap
                    title={asset.value}
                    sx={{
                      color: 'text.secondary',
                      display: 'block',
                    }}
                  >
                    {asset.value}
                  </Typography>
                </Box>
                <Stack
                  direction="row"
                  spacing={0.5}
                  sx={{
                    alignItems: 'center',
                    flexShrink: 0,
                  }}
                >
                  <Typography
                    variant="caption"
                    sx={{
                      color: 'text.secondary',
                      mr: 0.5,
                    }}
                  >
                    {formatDateTime(asset.createdAt)}
                  </Typography>
                  <Tooltip title={t('actions.copy')}>
                    <IconButton size="small" onClick={() => copyValue(asset.value)}>
                      <ContentCopyIcon fontSize="small" />
                    </IconButton>
                  </Tooltip>
                  <IconButton size="small" color="error" onClick={() => setDeleteId(asset.id)}>
                    <DeleteOutlineIcon fontSize="small" />
                  </IconButton>
                </Stack>
              </Stack>
            ))}
            {assets !== null && assets.length === 0 && (
              <Typography
                variant="body2"
                sx={{
                  color: 'text.secondary',
                }}
              >
                {t('mediaLibrary.empty')}
              </Typography>
            )}
          </Stack>
        </CardContent>
      </Card>

      <MediaPicker
        botId={botId}
        open={pickerOpen}
        onClose={() => {
          setPickerOpen(false);
          reload();
        }}
        onSelect={() => undefined}
      />
      <ConfirmDialog
        open={deleteId !== null}
        title={t('mediaLibrary.deleteTitle')}
        message={t('mediaLibrary.deleteMessage')}
        onConfirm={confirmDelete}
        onCancel={() => setDeleteId(null)}
      />
    </Box>
  );
}
