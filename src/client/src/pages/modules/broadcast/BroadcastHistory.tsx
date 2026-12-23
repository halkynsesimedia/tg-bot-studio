import React, { useState } from 'react';
import { useBroadcastHistory } from '../../../hooks/useBroadcastHistory';
import type { BroadcastRow } from '../../../../../server/modules/broadcast/broadcast.entity';
import {
  Alert,
  Box,
  Button,
  Card,
  CardContent,
  Chip,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Divider,
  LinearProgress,
  Stack,
  Typography,
} from '@mui/material';

import EmojiEventsIcon from '@mui/icons-material/EmojiEvents';

import { useTranslation } from 'react-i18next';

import { useResource } from '../../../services/query';

import { LoadingState } from '../../../components/ui/Feedback';
import { formatDateTime } from '../../../utils/format';

function Unconfirmed({ botId, row }: { botId: string; row: BroadcastRow }) {
  const { t } = useTranslation();
  const [after, setAfter] = useState<number | null>(null);
  const records = useResource<{ telegramId: number; at: string }[]>(
    after === null ? null : `/api/bots/${botId}/broadcasts/${row.id}/unconfirmed?after=${after}`,
  );
  return (
    <>
      <Button size="small" color="warning" onClick={() => setAfter(0)}>
        {t('broadcast.uncertain', { total: row.unconfirmedCount })}
      </Button>
      <Dialog open={after !== null} onClose={() => setAfter(null)}>
        <DialogTitle>{t('broadcast.uncertain', { total: row.unconfirmedCount })}</DialogTitle>
        <DialogContent>
          <Alert severity="warning">{t('broadcast.inspect')}</Alert>
          {records.error && <Alert severity="error">{records.error}</Alert>}
          {records.loading ? (
            <Typography>{t('common.loading')}</Typography>
          ) : (
            records.data?.map((r) => (
              <Typography key={r.telegramId}>
                {r.telegramId} · {formatDateTime(r.at)}
              </Typography>
            ))
          )}
        </DialogContent>
        <DialogActions>
          {!!after && <Button onClick={() => setAfter(0)}>{t('actions.refresh')}</Button>}
          {records.data?.length === 50 && (
            <Button onClick={() => setAfter(records.data!.at(-1)!.telegramId)}>
              {t('reliability.next')}
            </Button>
          )}
          <Button onClick={() => setAfter(null)}>{t('actions.close')}</Button>
        </DialogActions>
      </Dialog>
    </>
  );
}

export function BroadcastHistory({
  history,
  botId,
  changeBroadcast,
  chooseWinner,
}: {
  history: ReturnType<typeof useBroadcastHistory>;
  botId: string;
  changeBroadcast: (id: string, action: 'cancel' | 'resume') => Promise<void>;
  chooseWinner: (id: string) => void;
}) {
  const { t } = useTranslation();
  const { rows, error: historyError, loading: historyLoading, reload } = history;
  const plainRows = (rows ?? []).filter((row) => !row.experiment_id);
  const experiments = new Map<string, BroadcastRow[]>();
  for (const row of rows ?? []) {
    if (!row.experiment_id) continue;
    const list = experiments.get(row.experiment_id) ?? [];
    list.push(row);
    experiments.set(row.experiment_id, list);
  }

  /**
   * Renders one history row.
   */
  function renderRow(row: BroadcastRow, label?: string): React.ReactElement {
    const progress =
      row.total_recipients > 0
        ? Math.min(
            100,
            ((row.success_count + row.failed_count + row.unconfirmedCount) / row.total_recipients) *
              100,
          )
        : 0;
    return (
      <Card id={'delivery-' + row.id} key={row.id} variant="outlined" sx={{ scrollMarginTop: 80 }}>
        <CardContent sx={{ py: 2 }}>
          <Typography variant="body2" noWrap>
            {row.contentKind && row.contentKind !== 'text' && (
              <Chip
                size="small"
                sx={{ mr: 1 }}
                label={t('announce.' + row.contentKind, {
                  defaultValue: t('support.kind.' + row.contentKind),
                })}
              />
            )}
            {row.message_text}
          </Typography>
          <Stack spacing={1}>
            <Stack
              direction="row"
              spacing={1}
              sx={{
                alignItems: 'center',
                justifyContent: 'space-between',
              }}
            >
              <Stack
                direction="row"
                spacing={1}
                sx={{
                  alignItems: 'center',
                  flexWrap: 'wrap',
                  gap: 0.5,
                }}
              >
                {label && <Chip size="small" color="info" label={label} />}
                <Chip
                  size="small"
                  label={t(
                    (
                      {
                        all: 'broadcast.audienceAll',
                        recent: 'broadcast.audienceRecent',
                        language: 'broadcast.audienceLanguage',
                      } as Record<string, string>
                    )[row.target_type] ?? 'broadcast.targetAudience',
                  )}
                />
                {row.phase && (
                  <Chip
                    size="small"
                    variant="outlined"
                    label={t('features.' + row.phase, { defaultValue: row.phase })}
                  />
                )}
                <Chip
                  size="small"
                  variant="outlined"
                  color={
                    row.status === 'done'
                      ? 'success'
                      : row.status === 'failed' || row.status === 'cancelled'
                        ? 'error'
                        : row.status === 'interrupted'
                          ? 'warning'
                          : 'primary'
                  }
                  label={
                    row.status === 'scheduled'
                      ? t('announce.scheduled')
                      : t('features.' + row.status, { defaultValue: row.status })
                  }
                />
                <Typography
                  variant="caption"
                  sx={{
                    color: 'text.secondary',
                  }}
                >
                  {formatDateTime(row.scheduledAt || row.created_at)}
                </Typography>
              </Stack>
              <Stack
                direction="row"
                spacing={1}
                sx={{
                  alignItems: 'center',
                }}
              >
                <Typography variant="caption">
                  {t('broadcast.counters', {
                    sent: row.success_count,
                    failed: row.failed_count,
                    total: row.total_recipients,
                  })}
                  {(row.status === 'queued' ||
                    row.status === 'running' ||
                    row.status === 'interrupted') &&
                    ' · ' +
                      t('features.remaining', {
                        count: Math.max(
                          0,
                          row.total_recipients -
                            row.success_count -
                            row.failed_count -
                            row.unconfirmedCount,
                        ),
                      })}
                  {row.clicks > 0 ? ` · ${t('broadcast.clicks', { count: row.clicks })}` : ''}
                </Typography>
                {row.unconfirmedCount > 0 && <Unconfirmed botId={botId} row={row} />}
                {row.canResume && (
                  <Button size="small" onClick={() => void changeBroadcast(row.id, 'resume')}>
                    {t('broadcast.resume')}
                  </Button>
                )}
                {(row.status === 'scheduled' ||
                  row.status === 'running' ||
                  row.status === 'queued' ||
                  row.status === 'interrupted') && (
                  <Button
                    size="small"
                    color="error"
                    variant="outlined"
                    onClick={() => void changeBroadcast(row.id, 'cancel')}
                    sx={{ py: 0, px: 1, minHeight: 24, fontSize: '0.75rem' }}
                  >
                    {t('actions.cancel')}
                  </Button>
                )}
              </Stack>
            </Stack>
            {row.status === 'interrupted' && !row.canResume && (
              <Alert severity="warning">{t('broadcast.unsafe')}</Alert>
            )}
            {row.status === 'running' && <LinearProgress variant="determinate" value={progress} />}
          </Stack>
        </CardContent>
      </Card>
    );
  }

  return (
    <Card>
      <CardContent>
        <Typography variant="subtitle2" sx={{ mb: 1 }} component="h3">
          {t('broadcast.history')}
        </Typography>
        <Stack direction="row" spacing={1} sx={{ mb: 1, flexWrap: 'wrap' }}>
          <Button onClick={reload}>
            {history.changed ? t('broadcast.changed') : t('actions.refresh')}
          </Button>
          <Button
            disabled={historyLoading || !history.previous}
            onClick={history.previous ?? undefined}
          >
            {t('reliability.previous')}
          </Button>
          <Button disabled={historyLoading || !history.next} onClick={history.next ?? undefined}>
            {t('reliability.next')}
          </Button>
        </Stack>
        {historyError && (
          <Alert
            severity="error"
            sx={{ mb: 2 }}
            action={
              <Button color="inherit" size="small" onClick={reload}>
                {t('actions.refresh')}
              </Button>
            }
          >
            {historyError}
          </Alert>
        )}
        <Stack spacing={2}>
          {historyLoading && rows === null ? (
            <LoadingState label={t('common.loading')} />
          ) : (
            <>
              {plainRows.map((row) => renderRow(row))}
              {[...experiments.entries()].map(([experimentId, experimentRows]) => {
                const testRows = experimentRows.filter((row) => row.phase === 'test');
                const allDone =
                  !experimentRows.some((row) => row.phase === 'final') &&
                  testRows.every(
                    (row) =>
                      row.status === 'done' &&
                      row.variantCount === testRows.length &&
                      !!row.reviewId,
                  );
                return (
                  <Box key={experimentId}>
                    <Stack spacing={1}>
                      {experimentRows.map((row) => renderRow(row, row.variant_label ?? undefined))}
                    </Stack>
                    {testRows.length >= 2 && allDone && (
                      <>
                        <Divider sx={{ my: 1 }} />
                        <Button
                          size="small"
                          variant="contained"
                          color="secondary"
                          startIcon={<EmojiEventsIcon />}
                          onClick={() => chooseWinner(experimentId)}
                        >
                          {t('broadcast.chooseWinner')}
                        </Button>
                      </>
                    )}
                  </Box>
                );
              })}
              {rows !== null && rows.length === 0 && (
                <Typography
                  sx={{
                    color: 'text.secondary',
                  }}
                >
                  {t('common.empty')}
                </Typography>
              )}
            </>
          )}
        </Stack>
      </CardContent>
    </Card>
  );
}
