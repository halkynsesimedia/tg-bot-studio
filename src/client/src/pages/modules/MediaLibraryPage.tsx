import React, { useEffect, useState } from 'react';
import {
  Box,
  Button,
  Card,
  CardContent,
  CircularProgress,
  FormControlLabel,
  Stack,
  Switch,
  TextField,
  Typography,
} from '@mui/material';
import { useTranslation } from 'react-i18next';
import ModuleGuide from '../../components/ModuleGuide';
import PageHeader from '../../components/ui/PageHeader';
import Library from '../../components/media/Library';
import { useSnackbar } from '../../context/SnackbarContext';
import { apiFetch } from '../../services/api';
import { localizedErrorMessage } from '../../utils/errors';
import type { ModuleEntry } from '../../registry/modules';

interface ModuleStateRow {
  moduleKey: string;
  isEnabled: boolean;
  config: Record<string, unknown>;
}

export default function MediaLibraryPage({
  botId,
  module,
}: {
  botId: string;
  module: ModuleEntry;
}): React.ReactElement {
  const { t } = useTranslation();
  const { showSuccess, showError } = useSnackbar();
  const [moduleEnabled, setModuleEnabled] = useState(true);
  const [autoCaptureDm, setAutoCaptureDm] = useState(false);
  const [allowedUserIdsText, setAllowedUserIdsText] = useState('');
  const [replyOnCapture, setReplyOnCapture] = useState(true);
  const [defaultTags, setDefaultTags] = useState('dm');
  const [savingConfig, setSavingConfig] = useState(false);

  useEffect(() => {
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
  }, [botId]);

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

  return (
    <Box>
      <PageHeader
        title={module.name}
        subtitle={module.description}
        guide={<ModuleGuide entry={module} key={module.key} />}
      />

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

      <Library key={botId} botId={botId} />
    </Box>
  );
}
