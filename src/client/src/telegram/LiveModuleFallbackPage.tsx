import { Link as RouterLink } from 'react-router-dom';
import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Alert,
  Box,
  Button,
  Card,
  CardContent,
  Chip,
  CircularProgress,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Stack,
  Typography,
} from '@mui/material';
import { useTranslation } from 'react-i18next';
import { read, command } from '../services/query';
import { useBots } from '../context/BotContext';

interface CoreModuleDescriptor {
  key: string;
  name: string;
  category: string;
  description: string;
  isEnabled: boolean;
}

/**
 * Safe fallback for modules added to the server before a bespoke React
 * editor is shipped. Presence, descriptions and status come from the server
 * registry; unknown configuration schemas are never guessed or modified.
 */
export default function LiveModuleFallbackPage({
  botId,
  moduleKey,
}: {
  botId: string;
  moduleKey: string;
}): React.ReactElement {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { refresh } = useBots();
  const [module, setModule] = useState<CoreModuleDescriptor | null>(null);
  const [loading, setLoading] = useState(true);
  const [reload, setReload] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    read<CoreModuleDescriptor[]>(`/api/bots/${encodeURIComponent(botId)}/modules`)
      .then((modules) => {
        if (!cancelled) setModule(modules.find((item) => item.key === moduleKey) ?? null);
      })
      .catch(() => {
        if (!cancelled) {
          setModule(null);
          setError(t('operator.couldNotLoadTheModule'));
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [botId, moduleKey, reload, t]);

  if (!loading && !module && !error)
    return (
      <Alert
        severity="info"
        action={
          <Button component={RouterLink} to={`/bots/${botId}/modules`}>
            {t('nav.modules')}
          </Button>
        }
      >
        {t('ux.featureMissing')}
      </Alert>
    );
  const saveToggle = async (): Promise<void> => {
    if (!module) return;
    setBusy(true);
    setError(null);
    try {
      await command(
        `/api/bots/${encodeURIComponent(botId)}/modules/${encodeURIComponent(moduleKey)}`,
        {
          method: 'PUT',
          body: JSON.stringify({ isEnabled: !module.isEnabled }),
        },
      );
      setConfirm(false);
      setReload((value) => value + 1);
      refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Unable to update the module');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Stack spacing={2}>
      <Box>
        <Typography variant="h6" sx={{ fontWeight: 700 }}>
          {module?.name ?? t('operator.coreModule')}
        </Typography>
        <Typography variant="body2" color="text.secondary">
          {t('operator.liveFromTheTgBotStudio')}
        </Typography>
      </Box>
      {error && (
        <Alert severity="error" role="alert">
          {error}
        </Alert>
      )}
      {loading ? (
        <Box sx={{ display: 'flex', justifyContent: 'center', py: 5 }}>
          <CircularProgress aria-label={t('operator.loading')} />
        </Box>
      ) : !module ? (
        <Alert severity="info">{t('operator.thisModuleIsNotInThe')}</Alert>
      ) : (
        <Card>
          <CardContent>
            <Stack spacing={2}>
              <Stack
                direction="row"
                sx={{ alignItems: 'center', justifyContent: 'space-between', gap: 1 }}
              >
                <Typography variant="subtitle2" sx={{ overflowWrap: 'anywhere' }}>
                  {module.category}
                </Typography>
                <Chip
                  size="small"
                  color={module.isEnabled ? 'success' : 'default'}
                  variant="outlined"
                  label={module.isEnabled ? t('operator.enabled') : t('operator.disabled')}
                />
              </Stack>
              <Typography variant="body2" sx={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>
                {module.description}
              </Typography>
              <Alert severity="info">{t('operator.theServerRecognizesThisModuleBut')}</Alert>
              <Stack direction="row" spacing={1} sx={{ flexWrap: 'wrap' }}>
                <Button variant="contained" onClick={() => setConfirm(true)}>
                  {module.isEnabled ? t('operator.disableModule') : t('operator.enableModule')}
                </Button>
                <Button variant="outlined" onClick={() => navigate(`/bots/${botId}/modules`)}>
                  {t('operator.backToModules')}
                </Button>
              </Stack>
            </Stack>
          </CardContent>
        </Card>
      )}
      <Dialog
        open={confirm}
        onClose={busy ? undefined : () => setConfirm(false)}
        fullWidth
        maxWidth="xs"
      >
        <DialogTitle>{t('operator.confirmChange')}</DialogTitle>
        <DialogContent>
          <Typography variant="body2">
            {t('operator.confirmModuleChange', { name: module?.name ?? '' })}
          </Typography>
        </DialogContent>
        <DialogActions>
          <Button disabled={busy} onClick={() => setConfirm(false)}>
            {t('operator.cancel')}
          </Button>
          <Button disabled={busy} variant="contained" onClick={() => void saveToggle()}>
            {busy ? t('operator.saving') : t('operator.confirm')}
          </Button>
        </DialogActions>
      </Dialog>
    </Stack>
  );
}
