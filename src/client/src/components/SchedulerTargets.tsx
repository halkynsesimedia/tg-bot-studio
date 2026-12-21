import React, { useEffect, useState } from 'react';
import { Alert, Autocomplete, Button, Stack, TextField, Typography } from '@mui/material';
import { useTranslation } from 'react-i18next';
import { useConnections, type ChatConnection } from '../context/ConnectionsContext';
import { apiFetch } from '../services/api';
import { localizedErrorMessage } from '../utils/errors';

interface Discovery {
  chatId: string;
  title: string;
  type: string;
  rejected: boolean;
}

/** Keep approval separate from choosing a destination, including when groups already exist. */
export function SchedulerTargets({
  botId,
  label,
  value,
  onChange,
  busy,
  onBusyChange,
}: {
  botId: string;
  label: string;
  value: string[];
  onChange: (value: string[]) => void;
  busy: boolean;
  onBusyChange: (busy: boolean) => void;
}) {
  const { t } = useTranslation();
  const { connections, refresh, loading, loadError } = useConnections();
  const [pending, setPending] = useState<Discovery[]>([]);
  const [reference, setReference] = useState('');
  const [error, setError] = useState('');
  const [discoveryFailed, setDiscoveryFailed] = useState(false);
  const base = '/api/bots/' + botId + '/connections';
  const active = connections.filter(
    (row) =>
      (row.is_active ?? row.isActive) === 1 &&
      ['group', 'supergroup', 'channel'].includes(row.type),
  );
  const options = new Map(active.map((row) => [String(row.chat_id ?? row.chatId), row]));
  const all = [...options.keys()];
  const selections = [
    { label: t('connections.selectAll'), ids: all },
    {
      label: t('connections.selectAllGroups'),
      ids: all.filter((id) => options.get(id)?.type !== 'channel'),
    },
    {
      label: t('connections.selectAllChannels'),
      ids: all.filter((id) => options.get(id)?.type === 'channel'),
    },
  ];
  useEffect(() => {
    const controller = new AbortController();
    apiFetch<Discovery[]>(base + '/discoveries', { signal: controller.signal })
      .then((rows) => {
        if (controller.signal.aborted) return;
        setDiscoveryFailed(false);
        setPending(rows.filter((row) => !row.rejected && row.type === 'channel'));
      })
      .catch(() => {
        if (!controller.signal.aborted) setDiscoveryFailed(true);
      });
    return () => controller.abort();
  }, [base, connections]);

  async function connect(pendingId?: string) {
    if (busy) return;
    onBusyChange(true);
    setError('');
    try {
      let id = pendingId;
      if (id) {
        await apiFetch(base + '/discoveries/' + id, {
          method: 'POST',
          body: JSON.stringify({ approve: true }),
        });
      } else {
        const row = await apiFetch<ChatConnection>(base + '/channel', {
          method: 'POST',
          body: JSON.stringify({ chatId: reference.trim() }),
        });
        id = row.chat_id ?? row.chatId;
        setReference('');
      }
      const updated = await refresh(botId);
      if (
        id &&
        updated.some(
          (row) => (row.chat_id ?? row.chatId) === id && (row.is_active ?? row.isActive) === 1,
        )
      ) {
        onChange([...new Set([...value, id])]);
      }
    } catch (err) {
      setError(localizedErrorMessage(err));
    } finally {
      onBusyChange(false);
    }
  }

  return (
    <Stack spacing={1} sx={{ minWidth: 0 }}>
      <Stack direction="row" sx={{ flexWrap: 'wrap', gap: 0.75, alignItems: 'center' }}>
        {selections.map(({ label, ids }) => (
          <Button
            key={label}
            size="small"
            variant="outlined"
            disabled={busy || loading || loadError || ids.length === 0}
            onClick={() => onChange(ids)}
          >
            {label}
          </Button>
        ))}
        <Typography variant="caption" color="text.secondary" role="status">
          {t('connections.selectedTargets', { total: value.length })}
        </Typography>
      </Stack>
      <Autocomplete
        limitTags={2}
        clearText={t('connections.clearTargets')}
        sx={{ '& .MuiAutocomplete-inputRoot': { maxHeight: 180, overflowY: 'auto' } }}
        multiple
        disableCloseOnSelect
        size="small"
        disabled={busy}
        loading={loading}
        options={all}
        value={value}
        onChange={(_, selected) => onChange(selected)}
        getOptionLabel={(id) => {
          const row = options.get(id);
          if (!row) return id;
          const type =
            row.type === 'channel' ? t('connections.typeChannel') : t('connections.typeGroup');
          return [type, row.title, id].join(' · ');
        }}
        noOptionsText={t('connections.empty')}
        renderInput={(params) => (
          <TextField {...params} label={label} helperText={t('connections.scheduleHint')} />
        )}
      />
      {(loadError || discoveryFailed) && <Alert severity="warning">{t('ux.groupsFailed')}</Alert>}
      {error && <Alert severity="error">{error}</Alert>}
      {pending.map((row) => (
        <Stack
          key={row.chatId}
          direction="row"
          sx={{ alignItems: 'center', flexWrap: 'wrap', gap: 1 }}
        >
          <Typography variant="body2" sx={{ overflowWrap: 'anywhere' }}>
            {t('connections.typeChannel')} · {row.title} · {row.chatId}
          </Typography>
          <Button size="small" disabled={busy || loading} onClick={() => void connect(row.chatId)}>
            {t('connections.approveSelect')}
          </Button>
        </Stack>
      ))}
      <Stack direction="row" sx={{ flexWrap: 'wrap', gap: 1 }}>
        <TextField
          label={t('connections.addChannel')}
          placeholder={t('connections.chatIdPlaceholder')}
          size="small"
          sx={{ flex: '1 1 220px' }}
          disabled={busy}
          value={reference}
          onChange={(e) => setReference(e.target.value)}
        />
        <Button
          size="small"
          disabled={busy || loading || !reference.trim()}
          onClick={() => void connect()}
        >
          {t('connections.approveSelect')}
        </Button>
        <Button size="small" disabled={loading || busy} onClick={() => void refresh(botId)}>
          {t('actions.refresh')}
        </Button>
      </Stack>
    </Stack>
  );
}
