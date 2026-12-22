import { useBotModules } from '../../services/modules';
import { useResource } from '../../services/query';

import { useEffect, useState } from 'react';
import { Alert, Box, Button, Card, Stack, Switch, Typography } from '@mui/material';

import { useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';
import { command } from '../../services/query';

import { localizedErrorMessage } from '../../utils/errors';

export function typeLabel(type: string, t: TFunction): string {
  if (type === 'channel') return t('connections.typeChannel');
  if (type === 'supergroup') return t('connections.typeSupergroup');
  return t('connections.typeGroup');
}

interface Discovery {
  chatId: string;
  title: string;
  type: string;
  rejected: boolean;
}

export function ChatApprovals({ botId }: { botId: string }) {
  const { t } = useTranslation();
  const modules = useBotModules(botId);
  const module = modules.data?.find((entry) => entry.key === 'connections');
  const preference = module
    ? { isEnabled: module.isEnabled, autoApprove: module.config.autoApprove === true }
    : null;
  const {
    data,
    error: refreshError,
    refreshing,
    reload,
  } = useResource<Discovery[]>(`/api/bots/${botId}/connections/discoveries`);
  const rows = data ?? [];
  const [busy, setBusy] = useState(false);
  const [failure, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<'connections' | 'modules' | null>(null);
  const error = failure;
  const failed = !!refreshError;
  useEffect(() => {
    const timer = setInterval(() => {
      if (!document.hidden) reload();
    }, 30000);
    return () => clearInterval(timer);
  }, [reload]);
  async function toggle(autoApprove: boolean) {
    if (!preference || busy) return;
    setBusy(true);
    setError(null);
    try {
      await command(`/api/bots/${botId}/modules/connections`, {
        method: 'PUT',
        body: JSON.stringify({ isEnabled: preference.isEnabled, config: { autoApprove } }),
      });
      setSaved('modules');
    } catch (err) {
      setError(localizedErrorMessage(err as Error));
    } finally {
      setBusy(false);
    }
  }

  async function review(chatId: string, approve: boolean) {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await command(`/api/bots/${botId}/connections/discoveries/${chatId}`, {
        method: 'POST',
        body: JSON.stringify({ approve }),
      });
      setSaved('connections');
    } catch (err) {
      setError(localizedErrorMessage(err as Error));
    } finally {
      setBusy(false);
    }
  }

  const pending = rows.filter((row) => !row.rejected);
  const rejected = rows.filter((row) => row.rejected);
  function renderRow(row: Discovery) {
    return (
      <Stack
        key={row.chatId}
        direction={{ xs: 'column', sm: 'row' }}
        spacing={1}
        sx={{ py: 1.5, borderTop: 1, borderColor: 'divider', alignItems: { sm: 'center' } }}
      >
        <Box sx={{ flex: 1, minWidth: 0, overflowWrap: 'anywhere' }}>
          <Typography variant="subtitle2" dir="auto">
            {row.title}
          </Typography>
          <Typography variant="body2" color="text.secondary">
            {typeLabel(row.type, t)} · {row.chatId}
          </Typography>
        </Box>
        <Stack direction="row" spacing={1}>
          {!row.rejected && (
            <Button
              size="small"
              color="error"
              disabled={busy || refreshing || failed}
              onClick={() => void review(row.chatId, false)}
            >
              {t('connections.reject')}
            </Button>
          )}
          <Button
            size="small"
            variant={row.rejected ? 'outlined' : 'contained'}
            disabled={busy || refreshing || failed}
            onClick={() => void review(row.chatId, true)}
          >
            {t('connections.approve')}
          </Button>
        </Stack>
      </Stack>
    );
  }

  return (
    <Card sx={{ p: 2, mb: 2 }}>
      <Stack direction="row" spacing={2} sx={{ alignItems: 'center', mb: 1 }}>
        <Box sx={{ flex: 1 }}>
          <Typography variant="subtitle1">{t('connections.autoApprove')}</Typography>
          <Typography variant="body2" color="text.secondary">
            {t('connections.approvalHint')}
          </Typography>
        </Box>
        <Switch
          checked={preference?.autoApprove ?? false}
          disabled={!preference || busy || modules.refreshing || !!modules.error}
          onChange={(event) => void toggle(event.target.checked)}
          slotProps={{ input: { 'aria-label': t('connections.autoApprove') } }}
        />
      </Stack>
      {error && <Alert severity="error">{error}</Alert>}
      {modules.error && (
        <Alert
          severity="error"
          action={<Button onClick={modules.reload}>{t('actions.refresh')}</Button>}
        >
          {saved === 'modules' ? t('studio.savedRefreshFailed') : modules.error}
        </Alert>
      )}
      {failed && (
        <Alert severity="error" action={<Button onClick={reload}>{t('actions.refresh')}</Button>}>
          {saved === 'connections' ? t('studio.savedRefreshFailed') : t('ux.groupsFailed')}
        </Alert>
      )}
      {pending.length > 0 && (
        <Typography variant="subtitle2" color="warning.main" sx={{ py: 1 }}>
          {t('connections.pending')} ({pending.length})
        </Typography>
      )}
      {pending.map(renderRow)}
      {rejected.length > 0 && (
        <Box
          component="details"
          sx={{ mt: 1, '& summary': { cursor: 'pointer', color: 'text.secondary' } }}
        >
          <summary>
            {t('connections.rejected')} ({rejected.length})
          </summary>
          {rejected.map(renderRow)}
        </Box>
      )}
    </Card>
  );
}
