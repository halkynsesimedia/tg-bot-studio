import { useState, useEffect } from 'react';
import { Alert, Button, Chip, MenuItem, Paper, Stack, TextField, Typography } from '@mui/material';
import { useTranslation } from 'react-i18next';
import { useResource } from '../../services/query';
import { formatDateTime } from '../../utils/format';
import { useBots } from '../../context/BotContext';
import { kinds, type Channel, type DeliveryInfo } from '../../../../server/notifications/contract';
import { base, write } from './push';
import { row } from './Preferences';
const states = [
  'queued',
  'sending',
  'retry',
  'manual',
  'sent',
  'accepted',
  'digest',
  'skipped',
  'cancelled',
  'failed',
  'blocked',
  'unknown',
];
export function History() {
  const { t } = useTranslation(),
    { bots } = useBots();
  const devices = useResource<Channel[]>(base + 'devices'),
    telegram = useResource<Channel[]>(base + 'telegram/targets');
  const [params, set] = useState<Record<string, string>>({}),
    [pages, page] = useState<string[]>([]),
    [expand, show] = useState('');
  const [feedback, notify] = useState('');
  const [busy, lock] = useState(false);
  const q = new URLSearchParams(params);
  if (pages.length) q.set('before', pages[pages.length - 1]);
  if (params.date) q.set('offset', String(new Date(params.date + 'T12:00').getTimezoneOffset()));
  const { data, error, reload } = useResource<DeliveryInfo[]>(base + 'deliveries?' + q.toString());
  const { data: counts, reload: refresh } = useResource<{
    pending: number;
    unknown: number;
    invalid: number;
    minutes: number;
  }>(base + 'delivery-stats');
  useEffect(() => {
    const timer = setInterval(() => {
      if (!document.hidden) {
        reload();
        refresh();
      }
    }, 8000);
    return () => clearInterval(timer);
  }, [reload, refresh]);
  const filter = (key: string, value: string) => {
    const next = { ...params };
    if (value) next[key] = value;
    else delete next[key];
    set(next);
    page([]);
  };
  const select = (key: string, list: [string, string][]) => (
    <TextField
      size="small"
      select
      sx={{ minWidth: 0, flex: '1 1 150px' }}
      label={t('delivery.' + key)}
      value={params[key] || ''}
      onChange={(e) => filter(key, e.target.value)}
    >
      <MenuItem value="">{t('notifications.all')}</MenuItem>
      {list.map(([v, label]) => (
        <MenuItem key={v} value={v}>
          {label}
        </MenuItem>
      ))}
    </TextField>
  );
  const kind = (k: string) =>
    t((k === 'digest' || k === 'test' ? 'delivery.' : 'notifications.events.') + k);
  const retry = async (d: DeliveryInfo) => {
    if (!window.confirm(t('delivery.retryWarn'))) return;
    lock(true);
    try {
      await write('deliveries/' + d.id + '/retry', { tries: d.tries, confirmed: true });
      notify(t('delivery.queued'));
      reload();
      refresh();
    } catch {
      notify(t('delivery.error'));
    } finally {
      lock(false);
    }
  };
  return (
    <Stack spacing={1.25}>
      <Stack sx={row}>
        {select(
          'targetId',
          [...(devices.data ?? []), ...(telegram.data ?? [])].map((c) => [c.id, c.name]),
        )}
        {select(
          'botId',
          bots.map((b) => [b.id, b.name]),
        )}
        {select(
          'kind',
          [...kinds, 'test', 'digest'].map((k) => [k, kind(k)]),
        )}
        {select(
          'state',
          states.map((k) => [k, t('delivery.' + k)]),
        )}
        <TextField
          type="date"
          size="small"
          value={params.date || ''}
          onChange={(e) => filter('date', e.target.value)}
          label={t('delivery.date')}
          slotProps={{ inputLabel: { shrink: true } }}
        />
        <Button
          onClick={() => {
            reload();
            refresh();
          }}
        >
          {t('notifications.refresh')}
        </Button>
      </Stack>
      {counts && (
        <Typography variant="body2" color="text.secondary">
          {t('delivery.stats', { ...counts })}
        </Typography>
      )}
      {feedback && <Alert onClose={() => notify('')}>{feedback}</Alert>}
      {error && <Alert severity="error">{error}</Alert>}
      {data?.length === 0 && <Alert severity="info">{t('delivery.empty')}</Alert>}
      {data?.map((d) => (
        <Paper key={d.id} variant="outlined" sx={{ p: 1.5 }}>
          <Stack sx={row}>
            <Stack sx={{ mr: 'auto', minWidth: 0, overflowWrap: 'anywhere' }}>
              <Typography sx={{ fontWeight: 600 }}>{kind(d.kind)}</Typography>
              <Typography variant="caption" color="text.secondary">
                {d.target.name} · {bots.find((b) => b.id === d.botId)?.name || 'Studio'} ·{' '}
                {formatDateTime(d.created)}
              </Typography>
            </Stack>
            <Chip
              size="small"
              color={
                ['sent', 'accepted'].includes(d.state)
                  ? 'success'
                  : ['blocked', 'failed', 'unknown'].includes(d.state)
                    ? 'warning'
                    : 'default'
              }
              label={t('delivery.' + d.state)}
            />
            <Button size="small" onClick={() => show(d.id === expand ? '' : d.id)}>
              {t('delivery.attempts')} · {d.tries}
            </Button>
            {['unknown', 'failed'].includes(d.state) && (
              <Button variant="outlined" size="small" disabled={busy} onClick={() => void retry(d)}>
                {t('delivery.repeat')}
              </Button>
            )}
          </Stack>
          {d.code && (
            <Typography variant="body2" color="text.secondary">
              {t('delivery.' + d.code)} {d.state === 'retry' && formatDateTime(d.due)}
            </Typography>
          )}
          {expand === d.id &&
            d.attempts.map((a) => (
              <Typography key={a.sequence} variant="body2" sx={{ mt: 1 }}>
                #{a.sequence} · {formatDateTime(a.created)} ·{' '}
                {t('delivery.' + (a.manual ? 'manual' : 'auto'))} · {t('delivery.' + a.result)}{' '}
                {a.code && ' · ' + t('delivery.' + a.code)}
              </Typography>
            ))}
        </Paper>
      ))}
      <Stack sx={row}>
        <Button disabled={!pages.length} onClick={() => page(pages.slice(0, -1))}>
          {t('notifications.newer')}
        </Button>
        <Button
          disabled={data?.length !== 30}
          onClick={() => data && page([...pages, data[data.length - 1].id])}
        >
          {t('notifications.older')}
        </Button>
      </Stack>
    </Stack>
  );
}
