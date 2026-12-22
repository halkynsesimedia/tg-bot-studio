import { useStudioForm, useFormField, z } from '../hooks/useStudioForm';
import React, { useState } from 'react';
import {
  Box,
  Button,
  Card,
  Checkbox,
  Chip,
  Divider,
  FormControlLabel,
  Pagination,
  Stack,
  TextField,
  Typography,
} from '@mui/material';
import ScheduleIcon from '@mui/icons-material/Schedule';
import { useTranslation } from 'react-i18next';
import { useConnections } from '../context/ConnectionsContext';
import { command } from '../services/query';
import { useSnackbar } from '../context/SnackbarContext';
import { localizedErrorMessage } from '../utils/errors';
import ConfirmDialog from './ui/ConfirmDialog';

const querySchema = z.object({ query: z.string() });

type Row = Record<string, unknown>;
type Action = 'cancel' | 'merge' | 'retry';
export function snapshot(rows: Row[]) {
  return rows.map(({ id, status, revision, retryCount }) => ({ id, status, revision, retryCount }));
}

function describe(rows: Row[]) {
  const totals = { done: 0, pending: 0, failed: 0, unknown: 0, sending: 0, cancelled: 0 };
  for (const { status } of rows) {
    if (status === 'done' || status === 'sending' || status === 'cancelled') totals[status]++;
    else if (status === 'failed' || status === 'partial_failed') totals.failed++;
    else if (status === 'pending' || status === 'partial_retry') totals.pending++;
    else totals.unknown++;
  }
  return totals;
}
const when = (row: Row) =>
  new Date(String(row.scheduled_at)).toLocaleString(undefined, {
    dateStyle: 'medium',
    timeStyle: 'short',
  });

export function ScheduledPlans({
  rows,
  endpoint,
  edit,
  remove,
  refresh,
  followUp,
  media,
}: {
  rows: Row[];
  endpoint: string;
  edit: (row: Row, group?: Row[]) => void;
  remove: (row: Row) => void;
  refresh: () => void;
  followUp: (row: Row, action: 'retry' | 'confirm') => void;
  media: (row: Row) => React.ReactNode;
}) {
  const { t } = useTranslation();
  const { showSuccess, showError } = useSnackbar();
  const { connections } = useConnections();
  const chats = new Map(connections.map((c) => [String(c.chat_id ?? c.chatId), c]));
  const queryFormState = useStudioForm(() => ({ query: '' }), querySchema);
  const [query, setQuery] = useFormField(queryFormState, 'query');
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState<string[]>([]);
  const [confirm, setConfirm] = useState<{ action: Action; rows: Row[] } | null>(null);
  const [busy, setBusy] = useState(false);
  const groups = new Map<string, Row[]>();
  for (const row of rows) {
    const key = String(row.batchId ?? row.id);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push(row);
  }
  const title = (row: Row) =>
    chats.get(String(row.target_chat_id))?.title ?? String(row.target_chat_id);
  const legacy = rows.filter((r) => !r.telegram && !r.batchId && r.status === 'pending');
  const checked = legacy.filter((r) => selected.includes(String(r.id)));
  const filtered = [...groups.values()].filter((group) =>
    group.some((r) =>
      [title(r), r.target_chat_id, r.message_text, r.status, when(r), r.media_file_name]
        .join(' ')
        .toLocaleLowerCase()
        .includes(query.trim().toLocaleLowerCase()),
    ),
  );
  const current = Math.min(page, Math.max(1, Math.ceil(filtered.length / 10)));
  async function change(action: Action, group: Row[]) {
    if (busy) return;
    setBusy(true);
    try {
      await command('/api' + endpoint + '/' + group[0].id + '/batch', {
        method: 'POST',
        body: JSON.stringify({ action, expected: snapshot(group) }),
      });
      setSelected([]);
      showSuccess(t('plans.saved'));
    } catch (err) {
      showError(localizedErrorMessage(err));
    } finally {
      setConfirm(null);
      setBusy(false);
      refresh();
    }
  }
  return (
    <Stack spacing={1.5} sx={{ minWidth: 0 }}>
      <TextField
        size="small"
        type="search"
        label={t('plans.search')}
        value={query}
        onChange={(e) => {
          setQuery(e.target.value);
          setPage(1);
        }}
      />
      {legacy.length > 1 && (
        <Stack direction="row" sx={{ alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
          <Typography variant="caption" color="text.secondary">
            {t('plans.legacy')}
          </Typography>
          <Button
            size="small"
            disabled={busy || checked.length < 2}
            onClick={() => setConfirm({ action: 'merge', rows: checked })}
          >
            {t('plans.merge')} ({checked.length})
          </Button>
        </Stack>
      )}
      {!filtered.length && <Typography color="text.secondary">{t('plans.empty')}</Typography>}
      {filtered.slice((current - 1) * 10, current * 10).map((group) => {
        const pending = group.filter((r) => r.status === 'pending');
        const first = pending[0] ?? group[0];
        const counts = describe(group);
        const types = group.map((r) => chats.get(String(r.target_chat_id))?.type);
        const channels = types.filter((type) => type === 'channel').length;
        const groupCount = types.filter((type) => type === 'group' || type === 'supergroup').length;
        const mixed = group.some((r) => r.scheduled_at !== first.scheduled_at);
        const single = group.length === 1;
        const key = String(first.batchId ?? first.id);
        return (
          <Card
            component="article"
            key={key}
            variant="outlined"
            sx={{ p: 2, minWidth: 0, overflowWrap: 'anywhere' }}
          >
            <Stack spacing={1.25}>
              <Stack direction="row" sx={{ alignItems: 'center', flexWrap: 'wrap', gap: 1 }}>
                <ScheduleIcon color="action" fontSize="small" />
                <Typography variant="subtitle2">
                  {mixed ? t('plans.mixed') : when(first)}
                </Typography>
                <Typography variant="body2" color="text.secondary">
                  {single
                    ? title(first)
                    : t('plans.summary', { total: group.length, groups: groupCount, channels })}
                </Typography>
              </Stack>
              {Boolean(first.telegram) && <Typography variant="caption">{t('tg.plan')}</Typography>}
              {Boolean(first.message_text) && (
                <Typography
                  variant="body1"
                  sx={{
                    whiteSpace: 'pre-wrap',
                    display: '-webkit-box',
                    WebkitLineClamp: 3,
                    WebkitBoxOrient: 'vertical',
                    overflow: 'hidden',
                  }}
                >
                  {String(first.message_text)}
                </Typography>
              )}
              {single && media(first)}
              <Stack direction="row" sx={{ gap: 0.75, flexWrap: 'wrap' }}>
                {Object.entries(counts).map(
                  ([status, count]) =>
                    count > 0 && (
                      <Chip
                        key={status}
                        size="small"
                        variant="outlined"
                        label={count + ' ' + t('plans.' + status)}
                        color={
                          status === 'done'
                            ? 'success'
                            : status === 'failed'
                              ? 'error'
                              : status === 'unknown'
                                ? 'warning'
                                : 'default'
                        }
                      />
                    ),
                )}
              </Stack>
              {legacy.length > 1 &&
                !first.telegram &&
                !first.batchId &&
                first.status === 'pending' && (
                  <FormControlLabel
                    control={
                      <Checkbox
                        size="small"
                        checked={selected.includes(key)}
                        onChange={(e) =>
                          setSelected(
                            e.target.checked
                              ? [...selected, key]
                              : selected.filter((id) => id !== key),
                          )
                        }
                      />
                    }
                    label={t('plans.pick')}
                  />
                )}
              <Stack direction="row" sx={{ gap: 1, flexWrap: 'wrap' }}>
                {!first.telegram && pending.length > 0 && (
                  <Button
                    size="small"
                    variant="outlined"
                    disabled={busy}
                    onClick={() => edit(first, group)}
                  >
                    {t(single ? 'actions.edit' : 'plans.edit')}
                  </Button>
                )}
                {counts.failed > 0 && (
                  <Button size="small" disabled={busy} onClick={() => void change('retry', group)}>
                    {t('plans.retry')}
                  </Button>
                )}
                {counts.pending > 0 && (
                  <Button
                    size="small"
                    color="error"
                    disabled={busy}
                    onClick={() => setConfirm({ action: 'cancel', rows: group })}
                  >
                    {t(single ? 'plans.cancelOne' : 'plans.cancel')}
                  </Button>
                )}
              </Stack>
              <Divider />
              <Box
                component="details"
                open={
                  (single &&
                    ['partial_failed', 'partial_unknown'].includes(String(first.status))) ||
                  undefined
                }
              >
                <Typography
                  component="summary"
                  variant="body2"
                  sx={{ cursor: 'pointer', fontWeight: 600 }}
                >
                  {t('plans.details')} ({group.length})
                </Typography>
                {group.map((r) => (
                  <Stack
                    key={String(r.id)}
                    sx={{ py: 1, borderBottom: '1px solid', borderColor: 'divider', gap: 0.5 }}
                  >
                    <Typography variant="body2" sx={{ fontWeight: 600 }}>
                      {title(r)} · {String(r.target_chat_id)}
                    </Typography>
                    <Typography variant="caption" color="text.secondary">
                      {when(r)} · {t('status.' + r.status, { defaultValue: String(r.status) })}
                    </Typography>
                    <Typography variant="body2" sx={{ whiteSpace: 'pre-wrap' }}>
                      {String(r.message_text ?? '')}
                    </Typography>
                    {!single && media(r)}
                    {typeof r.retryAt === 'string' && (
                      <Typography variant="caption">
                        {new Date(r.retryAt).toLocaleString()}
                      </Typography>
                    )}
                    <Stack direction="row" sx={{ gap: 0.5, flexWrap: 'wrap' }}>
                      {!r.telegram && !single && r.status === 'pending' && (
                        <Button size="small" disabled={busy} onClick={() => edit(r)}>
                          {t('plans.editOne')}
                        </Button>
                      )}
                      {(r.status === 'partial_failed' || r.status === 'partial_unknown') && (
                        <Button size="small" onClick={() => followUp(r, 'retry')}>
                          {t('status.retryMessage')}
                        </Button>
                      )}
                      {r.status === 'partial_unknown' && (
                        <Button size="small" onClick={() => followUp(r, 'confirm')}>
                          {t('status.confirmMessage')}
                        </Button>
                      )}
                      {r.status !== 'sending' && (
                        <Button
                          size="small"
                          color="error"
                          disabled={busy}
                          onClick={() => remove(r)}
                        >
                          {t('actions.delete')}
                        </Button>
                      )}
                    </Stack>
                  </Stack>
                ))}
              </Box>
            </Stack>
          </Card>
        );
      })}
      {filtered.length > 10 && (
        <Pagination
          size="small"
          siblingCount={0}
          page={current}
          count={Math.ceil(filtered.length / 10)}
          onChange={(_, n) => setPage(n)}
        />
      )}
      <ConfirmDialog
        open={Boolean(confirm)}
        title={t(confirm?.action === 'merge' ? 'plans.merge' : 'plans.cancel')}
        message={t(confirm?.action === 'merge' ? 'plans.mergeHint' : 'plans.cancelHint', {
          total: confirm
            ? confirm.action === 'merge'
              ? confirm.rows.length
              : describe(confirm.rows).pending
            : 0,
        })}
        onCancel={() => !busy && setConfirm(null)}
        onConfirm={() => confirm && void change(confirm.action, confirm.rows)}
      />
    </Stack>
  );
}
