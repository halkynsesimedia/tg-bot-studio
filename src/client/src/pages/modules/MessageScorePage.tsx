import { useResource } from '../../services/query';
import ModuleGuide from '../../components/ModuleGuide';
import { ScoreComposer } from './score/ScoreComposer';
import {
  PERIODS,
  FREQUENCIES,
  WEEKDAY_KEYS,
  DEFAULT_COMPOSER,
  type ComposerState,
  type LeaderRow,
  type ScheduleRow,
  type PreviewRow,
  type ScheduleDraft,
  BLANK_DRAFT,
  parseChatIds,
  normalizePeriod,
  normalizeFrequency,
  toLocalInput,
  periodLabel,
  weekdayLabel,
  recurrenceLabel,
} from './score/model';
import { useStudioForm, useFormField, z } from '../../hooks/useStudioForm';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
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
  Grid,
  IconButton,
  MenuItem,
  Paper,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  TextField,
  Tooltip,
  Typography,
} from '@mui/material';
import AddIcon from '@mui/icons-material/Add';
import DeleteIcon from '@mui/icons-material/Delete';
import EditIcon from '@mui/icons-material/Edit';
import PlayArrowIcon from '@mui/icons-material/PlayArrow';
import SendIcon from '@mui/icons-material/Send';
import ScheduleIcon from '@mui/icons-material/Schedule';
import { useTranslation } from 'react-i18next';

import { command } from '../../services/query';
import PageHeader from '../../components/ui/PageHeader';
import ConfirmDialog from '../../components/ui/ConfirmDialog';
import { useSnackbar } from '../../context/SnackbarContext';
import ModuleConfigPage from '../ModuleConfigPage';
import { ConnectionSelect } from '../../components/ConnectionSelect';
import { LoadingState } from '../../components/ui/Feedback';
import type { ModuleEntry } from '../../registry/modules';
import { formatDateTime } from '../../utils/format';
import { localizedErrorMessage } from '../../utils/errors';

const lbChatSchema = z.object({
  lbChat: z.string(),
  lbPeriod: z.string(),
  lbLimit: z.number().finite(),
});
const composerSchema = z.object({
  composer: z.record(z.string(), z.unknown()),
  draft: z.record(z.string(), z.unknown()).nullable(),
});

/** Leaderboard period options shared by browsing, preview, and schedules. */
/**
 * Message Score & Activity Leaderboard page: live leaderboard, rich message
 * composer with live preview, one-off sends, and recurring schedules.
 * @param {object} props - Component props.
 * @param {number} props.botId - Active bot id.
 * @param {ModuleEntry} props.module - Message score catalog entry.
 * @returns {React.ReactElement} The page.
 */
export default function MessageScorePage({
  botId,
  module,
}: {
  botId: string;
  module: ModuleEntry;
}): React.ReactElement {
  const { t } = useTranslation();
  const { showSuccess, showError } = useSnackbar();
  const lbChatFormState = useStudioForm(
    () => ({ lbChat: '', lbPeriod: 'weekly' as (typeof PERIODS)[number], lbLimit: 10 }),
    lbChatSchema,
  );
  const [lbChat, setLbChat] = useFormField(lbChatFormState, 'lbChat');
  const [lbPeriod, setLbPeriod] = useFormField(lbChatFormState, 'lbPeriod');
  const [lbLimit, setLbLimit] = useFormField(lbChatFormState, 'lbLimit');
  const composerFormState = useStudioForm(
    () => ({ composer: DEFAULT_COMPOSER as ComposerState, draft: null as ScheduleDraft | null }),
    composerSchema,
  );
  const [composer, setComposer] = useFormField(composerFormState, 'composer');
  const [sending, setSending] = useState(false);
  const [retry, setRetry] = useState<ComposerState | null>(null);
  const [previews, setPreviews] = useState<PreviewRow[]>([]);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [draft, setDraft] = useFormField(composerFormState, 'draft');
  const [editingScheduleId, setEditingScheduleId] = useState<string | null>(null);
  const [scheduleToDelete, setScheduleToDelete] = useState<ScheduleRow | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const previewTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const base = `/api/bots/${botId}/message-score`;
  const scheduleQuery = useResource<ScheduleRow[]>(base + '/schedules');
  const { reload: loadSchedules, loading: schedulesLoading } = scheduleQuery;
  const schedules = scheduleQuery.data ?? [];
  const params = new URLSearchParams({ period: lbPeriod, limit: String(lbLimit) });
  if (lbChat) params.set('chatId', lbChat);
  const ranking = useResource<LeaderRow[]>(base + '/leaderboard?' + params.toString());
  const leaders = ranking.data ?? [];
  const previewRevision = useRef(0);
  const cancelPreview = useCallback(() => {
    previewRevision.current++;
  }, []);
  /**
   * Requests a fresh server-rendered preview for the current composer.
   * @returns {void}
   */
  const refreshPreview = useCallback((): void => {
    const revision = ++previewRevision.current;
    if (composer.chatIds.length === 0) {
      setPreviews([]);
      setPreviewError(null);
      return;
    }
    command<PreviewRow[]>(`/api/bots/${botId}/message-score/preview`, {
      method: 'POST',
      body: JSON.stringify(composer),
    })
      .then((rows) => {
        if (revision !== previewRevision.current) return;
        setPreviews(rows);
        setPreviewError(null);
      })
      .catch((err: Error) => {
        if (revision !== previewRevision.current) return;
        setPreviews([]);
        setPreviewError(err.message);
      });
  }, [botId, composer]);

  // Debounced live preview while the format editor changes.
  useEffect(() => {
    if (previewTimer.current) clearTimeout(previewTimer.current);
    previewTimer.current = setTimeout(refreshPreview, 600);
    return () => {
      cancelPreview();
      if (previewTimer.current) clearTimeout(previewTimer.current);
    };
  }, [refreshPreview, cancelPreview]);

  /**
   * Updates one composer field.
   * @param {keyof ComposerState} key - Composer key.
   * @param {unknown} value - New value.
   * @returns {void}
   */
  function setComposerField(key: keyof ComposerState, value: unknown): void {
    setComposer((current) => ({ ...current, [key]: value }));
  }

  /**
   * Sends the composed leaderboard to all selected chats immediately.
   * @returns {void}
   */
  function sendNow(request: ComposerState): void {
    if (sending) return;
    setSending(true);
    setRetry(null);
    setError(null);
    setStatus(null);
    command<Array<{ chatId: string; ok: boolean; retryable?: boolean; error?: string }>>(
      `/api/bots/${botId}/message-score/send`,
      { method: 'POST', body: JSON.stringify(request) },
    )
      .then((results) => {
        const ok = results.filter((result) => result.ok).length;
        const failed = results.filter((result) => !result.ok);
        setStatus(t('messageScore.sent', { sent: ok, total: results.length }));
        const ids = failed.filter((row) => row.retryable).map((row) => row.chatId);
        if (ids.length) setRetry({ ...request, chatIds: ids });
        if (failed.length > 0) {
          setError(failed.map((result) => `${result.chatId}: ${result.error}`).join(' · '));
        }
      })
      .catch((err: Error) => setError(localizedErrorMessage(err)))
      .finally(() => setSending(false));
  }

  /**
   * Opens the schedule dialog for a new posting.
   * @returns {void}
   */
  function openCreateSchedule(): void {
    setEditingScheduleId(null);
    setDraft({ ...BLANK_DRAFT, name: t('messageScore.defaultScheduleName') });
  }

  /**
   * Opens the schedule dialog seeded from an existing row; the composer
   * carries targets and formatting so edits apply to both.
   * @param {ScheduleRow} row - Schedule being edited.
   * @returns {void}
   */
  function openEditSchedule(row: ScheduleRow): void {
    setEditingScheduleId(row.id);
    setComposer({
      chatIds: parseChatIds(row.chat_ids_json),
      period: normalizePeriod(row.period),
      topLimit: row.top_limit,
      headerText: row.header_text ?? DEFAULT_COMPOSER.headerText,
      rowTemplate: row.row_template ?? DEFAULT_COMPOSER.rowTemplate,
      footerText: row.footer_text ?? DEFAULT_COMPOSER.footerText,
      parseMode: row.parse_mode ?? 'HTML',
      medals: Boolean(row.medals),
      disableNotification: Boolean(row.disable_notification),
    });
    setDraft({
      name: row.name,
      frequency: normalizeFrequency(row.frequency),
      timeOfDay: row.time_of_day ?? '18:00',
      dayOfWeek: row.day_of_week ?? 1,
      runAt: row.frequency === 'once' ? toLocalInput(row.run_at) : '',
    });
  }

  /**
   * Creates or updates the schedule from the composer plus dialog fields.
   * @returns {void}
   */
  function saveSchedule(): void {
    if (!draft) return;
    setError(null);
    setStatus(null);
    const payload = { ...composer, ...draft };
    const url = editingScheduleId
      ? `/api/bots/${botId}/message-score/schedules/${editingScheduleId}`
      : `/api/bots/${botId}/message-score/schedules`;
    command(url, { method: editingScheduleId ? 'PATCH' : 'POST', body: JSON.stringify(payload) })
      .then(() => {
        setDraft(null);
        setEditingScheduleId(null);
        const msg = editingScheduleId
          ? t('messageScore.scheduleUpdated')
          : t('messageScore.scheduleCreated');
        setStatus(msg);
        showSuccess(msg);
        loadSchedules();
      })
      .catch((err: Error) => {
        setError(localizedErrorMessage(err));
        showError(localizedErrorMessage(err));
      });
  }

  /**
   * Dispatches a schedule immediately.
   * @param {ScheduleRow} row - Schedule to run.
   * @returns {void}
   */
  function runSchedule(row: ScheduleRow, retryFailed = false): void {
    setError(null);
    setStatus(null);
    command(
      `/api/bots/${botId}/message-score/schedules/${row.id}/${retryFailed ? 'retry' : 'run'}`,
      { method: 'POST', body: JSON.stringify({ revision: row.revision }) },
    )
      .then(() => {
        const msg = t('messageScore.scheduleDispatched', { name: row.name });
        setStatus(msg);
        showSuccess(msg);
        loadSchedules();
      })
      .catch((err: Error) => {
        setError(localizedErrorMessage(err));
        showError(localizedErrorMessage(err));
      });
  }

  /**
   * Confirms and deletes a schedule.
   * @returns {void}
   */
  function handleDeleteSchedule(): void {
    if (!scheduleToDelete) return;
    const target = scheduleToDelete;
    command(`/api/bots/${botId}/message-score/schedules/${target.id}`, { method: 'DELETE' })
      .then(() => {
        showSuccess(t('messageScore.scheduleDeleted', { name: target.name }));
        setScheduleToDelete(null);
        loadSchedules();
      })
      .catch((err: Error) => {
        setError(localizedErrorMessage(err));
        showError(localizedErrorMessage(err));
      });
  }

  const targetsSummary = useMemo(
    () =>
      (chatIds: string[]): string =>
        chatIds.length <= 2
          ? chatIds.join(', ')
          : `${chatIds.slice(0, 2).join(', ')} +${chatIds.length - 2}`,
    [],
  );

  const composerFields = <ScoreComposer composer={composer} setComposerField={setComposerField} />;
  return (
    <Box>
      <PageHeader
        title={module.name}
        subtitle={module.description}
        guide={module && <ModuleGuide entry={module} key={module.key} />}
      />

      {[ranking, scheduleQuery].map(
        (query, index) =>
          query.error && (
            <Alert
              key={index}
              severity="error"
              action={<Button onClick={query.reload}>{t('actions.refresh')}</Button>}
            >
              {query.error}
            </Alert>
          ),
      )}
      {status && (
        <Alert severity="success" sx={{ mb: 2 }} onClose={() => setStatus(null)}>
          {status}
        </Alert>
      )}
      {error && (
        <Alert severity="error" sx={{ mb: 2 }} onClose={() => setError(null)}>
          {error}
        </Alert>
      )}

      <Stack spacing={3}>
        <ModuleConfigPage botId={botId} module={module} embedded={true} />

        <Card>
          <CardContent>
            <Typography variant="subtitle2" sx={{ mb: 2 }} component="h3">
              {t('messageScore.liveLeaderboard')}
            </Typography>
            <Grid container spacing={2} sx={{ mb: 2 }}>
              <Grid size={{ xs: 12, md: 6 }}>
                <ConnectionSelect
                  label={t('messageScore.chatFilterLabel')}
                  value={lbChat}
                  onChange={setLbChat}
                  types={['group', 'supergroup']}
                  helperText={t('messageScore.chatFilterHelp')}
                />
              </Grid>
              <Grid size={{ xs: 6, md: 3 }}>
                <TextField
                  select
                  label={t('messageScore.period')}
                  size="small"
                  fullWidth
                  value={lbPeriod}
                  onChange={(event) => setLbPeriod(normalizePeriod(event.target.value))}
                >
                  {PERIODS.map((period) => (
                    <MenuItem key={period} value={period}>
                      {periodLabel(period, t)}
                    </MenuItem>
                  ))}
                </TextField>
              </Grid>
              <Grid size={{ xs: 6, md: 3 }}>
                <TextField
                  select
                  label={t('messageScore.rows')}
                  size="small"
                  fullWidth
                  value={String(lbLimit)}
                  onChange={(event) => setLbLimit(Number(event.target.value))}
                >
                  {[5, 10, 15, 20, 30].map((limit) => (
                    <MenuItem key={limit} value={String(limit)}>
                      {t('messageScore.topN', { count: limit })}
                    </MenuItem>
                  ))}
                </TextField>
              </Grid>
            </Grid>
            <TableContainer sx={{ overflowX: 'auto' }}>
              <Table size="small" aria-label={t('messageScore.leaderboardAria')}>
                <TableHead>
                  <TableRow>
                    <TableCell>#</TableCell>
                    <TableCell>{t('messageScore.member')}</TableCell>
                    <TableCell align="right">{t('messageScore.messages')}</TableCell>
                    <TableCell align="right">{t('messageScore.replies')}</TableCell>
                    <TableCell align="right">{t('messageScore.media')}</TableCell>
                    <TableCell align="right">{t('messageScore.score')}</TableCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {leaders.map((leader, index) => (
                    <TableRow key={leader.telegram_id}>
                      <TableCell>{index + 1}</TableCell>
                      <TableCell>
                        {leader.username
                          ? `@${leader.username}`
                          : (leader.first_name ?? String(leader.telegram_id))}
                      </TableCell>
                      <TableCell align="right">{leader.messages}</TableCell>
                      <TableCell align="right">{leader.replies}</TableCell>
                      <TableCell align="right">{leader.media}</TableCell>
                      <TableCell align="right">
                        <Typography
                          variant="body2"
                          sx={{
                            fontWeight: 700,
                          }}
                        >
                          {leader.score}
                        </Typography>
                      </TableCell>
                    </TableRow>
                  ))}
                  {leaders.length === 0 && (
                    <TableRow>
                      <TableCell colSpan={6}>
                        <Typography
                          align="center"
                          sx={{
                            color: 'text.secondary',
                            py: 2,
                          }}
                        >
                          {t('messageScore.noActivity')}
                        </Typography>
                      </TableCell>
                    </TableRow>
                  )}
                </TableBody>
              </Table>
            </TableContainer>
          </CardContent>
        </Card>

        <Card>
          <CardContent>
            <Typography variant="subtitle2" sx={{ mb: 2 }} component="h3">
              {t('messageScore.postToGroups')}
            </Typography>
            <Stack spacing={2.5}>
              {!draft && composerFields}
              <Divider />
              {previewError && <Alert severity="warning">{previewError}</Alert>}
              {composer.chatIds.length === 0 ? (
                <Typography
                  variant="body2"
                  sx={{
                    color: 'text.secondary',
                  }}
                >
                  {t('messageScore.previewHint')}
                </Typography>
              ) : (
                previews.map((preview) => (
                  <Box key={preview.chatId}>
                    <Typography
                      variant="caption"
                      sx={{
                        color: 'text.secondary',
                        mb: 0.5,
                        display: 'block',
                      }}
                    >
                      {preview.title} · {preview.chatId}
                    </Typography>
                    <Paper variant="outlined" sx={{ p: 1.5, bgcolor: 'action.hover' }}>
                      <Typography
                        component="pre"
                        sx={{
                          m: 0,
                          whiteSpace: 'pre-wrap',
                          wordBreak: 'break-word',
                          fontFamily: 'monospace',
                          fontSize: 13,
                        }}
                      >
                        {preview.text}
                      </Typography>
                    </Paper>
                  </Box>
                ))
              )}
              {retry && (
                <Button disabled={sending} onClick={() => sendNow(retry)}>
                  {t('plans.retry')} ({retry.chatIds.length})
                </Button>
              )}
              <Stack direction="row" spacing={1}>
                <Button
                  variant="contained"
                  startIcon={<SendIcon />}
                  onClick={() => sendNow(composer)}
                  disabled={
                    sending || composer.chatIds.length === 0 || composer.chatIds.length > 50
                  }
                >
                  {t('messageScore.sendNow')}
                </Button>
                <Button
                  variant="outlined"
                  startIcon={<ScheduleIcon />}
                  onClick={openCreateSchedule}
                  disabled={
                    sending || composer.chatIds.length === 0 || composer.chatIds.length > 50
                  }
                >
                  {t('messageScore.saveAsSchedule')}
                </Button>
              </Stack>
            </Stack>
          </CardContent>
        </Card>

        <Card>
          <CardContent>
            <Stack
              direction="row"
              sx={{
                justifyContent: 'space-between',
                alignItems: 'center',
                mb: 2,
              }}
            >
              <Typography variant="subtitle2" component="h3">
                {t('messageScore.schedules')}
              </Typography>
              <Button size="small" startIcon={<AddIcon />} onClick={openCreateSchedule}>
                {t('messageScore.newSchedule')}
              </Button>
            </Stack>
            {schedulesLoading ? (
              <LoadingState label={t('common.loading')} />
            ) : (
              <TableContainer sx={{ overflowX: 'auto' }}>
                <Table size="small" aria-label={t('messageScore.schedulesAria')}>
                  <TableHead>
                    <TableRow>
                      <TableCell>{t('common.name')}</TableCell>
                      <TableCell>{t('messageScore.targets')}</TableCell>
                      <TableCell>{t('messageScore.period')}</TableCell>
                      <TableCell>{t('messageScore.recurrence')}</TableCell>
                      <TableCell>{t('messageScore.nextRun')}</TableCell>
                      <TableCell>{t('messageScore.lastResult')}</TableCell>
                      <TableCell align="right">{t('common.actions')}</TableCell>
                    </TableRow>
                  </TableHead>
                  <TableBody>
                    {schedules.map((row) => {
                      const chatIds = parseChatIds(row.chat_ids_json);
                      return (
                        <TableRow key={row.id}>
                          <TableCell>
                            <Stack
                              direction="row"
                              spacing={1}
                              sx={{
                                alignItems: 'center',
                              }}
                            >
                              <Typography
                                variant="body2"
                                sx={{
                                  fontWeight: 600,
                                }}
                              >
                                {row.name}
                              </Typography>
                              <Chip
                                size="small"
                                color={row.status === 'active' ? 'success' : 'default'}
                                label={
                                  row.status === 'active'
                                    ? t('status.active')
                                    : row.status === 'done'
                                      ? t('status.done')
                                      : row.status
                                }
                              />
                            </Stack>
                          </TableCell>
                          <TableCell>
                            <Typography variant="body2" noWrap sx={{ maxWidth: 220 }}>
                              {targetsSummary(chatIds)}
                            </Typography>
                          </TableCell>
                          <TableCell>{periodLabel(normalizePeriod(row.period), t)}</TableCell>
                          <TableCell>{recurrenceLabel(row, t)}</TableCell>
                          <TableCell>
                            {row.status === 'active' ? formatDateTime(row.run_at) : '—'}
                          </TableCell>
                          <TableCell>
                            <Typography
                              variant="caption"
                              noWrap
                              sx={{
                                color: 'text.secondary',
                                maxWidth: 220,
                                whiteSpace: 'normal',
                                display: 'block',
                              }}
                            >
                              {row.delivery?.length
                                ? (['done', 'failed', 'unconfirmed'] as const)
                                    .map((status) => {
                                      const n = row.delivery.filter(
                                        (r) => r.status === status,
                                      ).length;
                                      return n
                                        ? n +
                                            ' ' +
                                            t(
                                              'plans.' +
                                                (status === 'unconfirmed' ? 'unknown' : status),
                                            )
                                        : null;
                                    })
                                    .filter(Boolean)
                                    .join(' · ')
                                : (row.last_result ?? t('messageScore.notRunYet'))}
                            </Typography>
                            {!!row.delivery?.length && (
                              <details>
                                <summary>{t('plans.details')}</summary>
                                {row.delivery.map((item) => (
                                  <Typography
                                    key={item.chatId}
                                    variant="caption"
                                    sx={{ display: 'block' }}
                                  >
                                    {item.chatId} · {t('status.' + item.status)}
                                  </Typography>
                                ))}
                              </details>
                            )}
                            {row.delivery?.some((r) => r.status === 'failed') && (
                              <Button size="small" onClick={() => runSchedule(row, true)}>
                                {t('plans.retry')}
                              </Button>
                            )}
                          </TableCell>
                          <TableCell align="right">
                            <Tooltip title={t('messageScore.runNow')}>
                              <IconButton
                                size="small"
                                onClick={() => runSchedule(row)}
                                aria-label={t('messageScore.runScheduleAria', { name: row.name })}
                              >
                                <PlayArrowIcon fontSize="small" />
                              </IconButton>
                            </Tooltip>
                            <Tooltip title={t('actions.edit')}>
                              <IconButton
                                size="small"
                                onClick={() => openEditSchedule(row)}
                                aria-label={`${t('actions.edit')} ${row.name}`}
                              >
                                <EditIcon fontSize="small" />
                              </IconButton>
                            </Tooltip>
                            <Tooltip title={t('actions.delete')}>
                              <IconButton
                                size="small"
                                onClick={() => setScheduleToDelete(row)}
                                aria-label={`${t('actions.delete')} ${row.name}`}
                              >
                                <DeleteIcon fontSize="small" />
                              </IconButton>
                            </Tooltip>
                          </TableCell>
                        </TableRow>
                      );
                    })}
                    {schedules.length === 0 && (
                      <TableRow>
                        <TableCell colSpan={7}>
                          <Typography
                            align="center"
                            sx={{
                              color: 'text.secondary',
                              py: 2,
                            }}
                          >
                            {t('messageScore.noSchedules')}
                          </Typography>
                        </TableCell>
                      </TableRow>
                    )}
                  </TableBody>
                </Table>
              </TableContainer>
            )}
          </CardContent>
        </Card>
      </Stack>

      <Dialog
        open={Boolean(draft)}
        onClose={() => setDraft(null)}
        maxWidth="sm"
        fullWidth
        aria-labelledby="score-schedule-dialog-title"
      >
        <DialogTitle id="score-schedule-dialog-title">
          {editingScheduleId ? t('messageScore.editSchedule') : t('messageScore.newSchedule')}
        </DialogTitle>
        <DialogContent>
          <Stack spacing={2} sx={{ pt: 1 }}>
            {draft && composerFields}
            <TextField
              label={t('common.name')}
              size="small"
              fullWidth
              value={draft?.name ?? ''}
              onChange={(event) =>
                setDraft((current) =>
                  current ? { ...current, name: event.target.value } : current,
                )
              }
            />
            <TextField
              select
              label={t('messageScore.repeat')}
              size="small"
              fullWidth
              value={draft?.frequency ?? 'daily'}
              onChange={(event) =>
                setDraft((current) =>
                  current
                    ? { ...current, frequency: normalizeFrequency(event.target.value) }
                    : current,
                )
              }
            >
              {FREQUENCIES.map((frequency) => (
                <MenuItem key={frequency} value={frequency}>
                  {frequency === 'once'
                    ? t('messageScore.freqOnce')
                    : frequency === 'hourly'
                      ? t('messageScore.freqHourly')
                      : frequency === 'daily'
                        ? t('messageScore.freqDaily')
                        : t('messageScore.freqWeekly')}
                </MenuItem>
              ))}
            </TextField>
            {draft?.frequency === 'once' && (
              <TextField
                label={t('messageScore.dispatchAt')}
                size="small"
                fullWidth
                type="datetime-local"
                value={draft.runAt}
                onChange={(event) =>
                  setDraft((current) =>
                    current ? { ...current, runAt: event.target.value } : current,
                  )
                }
                helperText={t('messageScore.dispatchAtHelp')}
              />
            )}
            {(draft?.frequency === 'daily' || draft?.frequency === 'weekly') && (
              <TextField
                label={t('messageScore.timeOfDay')}
                size="small"
                fullWidth
                type="time"
                value={draft?.timeOfDay ?? '18:00'}
                onChange={(event) =>
                  setDraft((current) =>
                    current ? { ...current, timeOfDay: event.target.value } : current,
                  )
                }
              />
            )}
            {draft?.frequency === 'weekly' && (
              <TextField
                select
                label={t('messageScore.dayOfWeek')}
                size="small"
                fullWidth
                value={String(draft.dayOfWeek)}
                onChange={(event) =>
                  setDraft((current) =>
                    current ? { ...current, dayOfWeek: Number(event.target.value) } : current,
                  )
                }
              >
                {WEEKDAY_KEYS.map((day, index) => (
                  <MenuItem key={day} value={String(index)}>
                    {weekdayLabel(index, t)}
                  </MenuItem>
                ))}
              </TextField>
            )}
            <Typography
              variant="caption"
              sx={{
                color: 'text.secondary',
              }}
            >
              {t('messageScore.targetsFromComposer', { count: composer.chatIds.length })}
            </Typography>
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setDraft(null)}>{t('actions.cancel')}</Button>
          <Button
            variant="contained"
            onClick={saveSchedule}
            disabled={
              !draft?.name.trim() || !composer.chatIds.length || composer.chatIds.length > 50
            }
          >
            {t('actions.save')}
          </Button>
        </DialogActions>
      </Dialog>

      <ConfirmDialog
        open={Boolean(scheduleToDelete)}
        title={t('actions.delete')}
        message={t('messageScore.deleteScheduleConfirm', { name: scheduleToDelete?.name ?? '' })}
        onConfirm={handleDeleteSchedule}
        onCancel={() => setScheduleToDelete(null)}
      />
    </Box>
  );
}
