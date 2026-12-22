import React, { useEffect, useState } from 'react';
import { useBroadcastHistory } from '../../hooks/useBroadcastHistory';
import type { BroadcastRow } from '../../../../server/modules/broadcast/broadcast.entity';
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
  MenuItem,
  Stack,
  Switch,
  TextField,
  Typography,
} from '@mui/material';
import SendIcon from '@mui/icons-material/Send';
import EmojiEventsIcon from '@mui/icons-material/EmojiEvents';
import ImageOutlinedIcon from '@mui/icons-material/ImageOutlined';
import ScienceIcon from '@mui/icons-material/Science';
import { useTranslation } from 'react-i18next';
import { apiFetch } from '../../services/api';
import { useBots } from '../../context/BotContext';
import { useApi } from '../../hooks/useApi';
import { useUnsavedGuard } from '../../hooks/useUnsavedGuard';
import PageHeader from '../../components/PageHeader';
import { LoadingState } from '../../components/Feedback';
import { useModuleDocs } from '../../context/ModuleDocsContext';
import { formatDateTime } from '../../utils/format';
import VisualButtonBuilder from '../../components/VisualButtonBuilder';
import AiTranslateDialog from '../../components/AiTranslateDialog';
import MediaPicker from '../../components/MediaPicker';
import TelegramRichTextField from '../../components/TelegramRichTextField';
import type { ModuleEntry } from '../../registry/modules';
import { localizedErrorMessage } from '../../utils/errors';

function Unconfirmed({ botId, row }: { botId: string; row: BroadcastRow }) {
  const { t } = useTranslation();
  const [after, setAfter] = useState<number | null>(null);
  const records = useApi<{ telegramId: number; at: string }[]>(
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

function previewButtons(value: string): string[] {
  try {
    const buttons: unknown = JSON.parse(value);
    return Array.isArray(buttons)
      ? buttons
          .flat()
          .map((button) => String(button?.text ?? ''))
          .filter(Boolean)
      : [];
  } catch {
    return [];
  }
}

/** One A/B variant in the composer. */
interface ComposerVariant {
  messageText: string;
  mediaUrl: string;
}

/**
 * Enterprise Broadcast Engine page: composer with audience filters, A/B
 * variant experiments, media library picker, AI translation, and the live
 * history table with click-through counters.
 * @param {object} props - Component props.
 * @param {number} props.botId - Active bot id.
 * @param {ModuleEntry} props.module - Broadcast catalog entry.
 * @returns {React.ReactElement} The page.
 */
export default function BroadcastPage(props: { botId: string; module: ModuleEntry }) {
  return <BroadcastEditor key={props.botId} {...props} />;
}

function BroadcastEditor({
  botId,
  module,
}: {
  botId: string;
  module: ModuleEntry;
}): React.ReactElement {
  const { t } = useTranslation();
  const { openDocs } = useModuleDocs();
  const [targetType, setTargetType] = useState('all');
  const [language, setLanguage] = useState('en');
  const [recentDays, setRecentDays] = useState(7);
  const [abMode, setAbMode] = useState(false);
  const [messageText, setMessageText] = useState('');
  const [mediaUrl, setMediaUrl] = useState('');
  const [variants, setVariants] = useState<ComposerVariant[]>([
    { messageText: '', mediaUrl: '' },
    { messageText: '', mediaUrl: '' },
  ]);
  const [testSplitPercent, setTestSplitPercent] = useState(20);
  const [buttons, setButtons] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [mediaPickerFor, setMediaPickerFor] = useState<'main' | number | null>(null);
  const [translateOpen, setTranslateOpen] = useState(false);

  const history = useBroadcastHistory(botId);
  const { rows, error: historyError, loading: historyLoading, reload } = history;
  const deliveryHash = window.location.hash.slice(1);
  const historyReady = rows !== null;
  useEffect(() => {
    if (historyReady && deliveryHash.startsWith('delivery-'))
      document.getElementById(deliveryHash)?.scrollIntoView();
  }, [historyReady, deliveryHash]);
  const { bots } = useBots();
  const [audience, setAudience] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [reviewOpen, setReviewOpen] = useState(false);
  const receiptKey = 'studio-broadcast-review-' + botId;
  const [reviewId, setReviewId] = useState('');
  const [uncertain, setUncertain] = useState(() => sessionStorage.getItem(receiptKey) ?? '');
  const invalidDays =
    targetType === 'recent' &&
    (!Number.isInteger(recentDays) || recentDays < 1 || recentDays > 365);
  async function checkReceipt() {
    try {
      const receipt = await apiFetch<{ queued: boolean }>(
        '/api/bots/' + botId + '/broadcasts/reviews/' + uncertain + '/resolve',
        { method: 'POST' },
      );
      if (receipt.queued) {
        setMessageText('');
        setMediaUrl('');
        setButtons('');
        setVariants([
          { messageText: '', mediaUrl: '' },
          { messageText: '', mediaUrl: '' },
        ]);
        reload();
      }
      sessionStorage.removeItem(receiptKey);
      setUncertain('');
      setError(null);
    } catch (err) {
      setError(localizedErrorMessage(err));
    }
  }
  const targetLabel =
    targetType === 'language'
      ? t('broadcast.audienceLanguage') + ' · ' + language
      : targetType === 'recent'
        ? t('broadcast.activeWithinDays') + ' · ' + recentDays
        : t('broadcast.audienceAll');

  async function review() {
    setAudience(null);
    setBusy(true);
    setError(null);
    setReviewOpen(true);
    try {
      const result = await apiFetch<{ count: number; reviewId: string }>(
        `/api/bots/${botId}/broadcasts/audience`,
        {
          method: 'POST',
          body: JSON.stringify({ targetType, language, recentDays }),
        },
      );
      setReviewId(result.reviewId);
      setAudience(result.count);
    } catch (err) {
      setReviewOpen(false);
      setError(localizedErrorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  // Unsaved-changes guard for the composer draft (route + tab close).
  const hasDraft =
    buttons.trim() !== '' ||
    (abMode
      ? variants.some((variant) => variant.messageText.trim() || variant.mediaUrl.trim())
      : Boolean(messageText.trim() || mediaUrl.trim()));
  const unsavedGuard = useUnsavedGuard(hasDraft);

  async function changeBroadcast(id: string, action: 'cancel' | 'resume') {
    try {
      await apiFetch(`/api/bots/${botId}/broadcasts/${id}/${action}`, { method: 'POST' });
      setError(null);
      history.refresh(id);
    } catch (err) {
      setError(localizedErrorMessage(err));
    }
  }

  /**
   * Picks the winner of an A/B experiment (auto-ranked by click-through).
   */
  function chooseWinner(experimentId: string): void {
    apiFetch(`/api/bots/${botId}/broadcasts/experiments/${experimentId}/choose-winner`, {
      method: 'POST',
      body: JSON.stringify({}),
    })
      .then(() => {
        setError(null);
        reload();
      })
      .catch((err: Error) => setError(localizedErrorMessage(err)));
  }

  /**
   * Queues a broadcast or an A/B experiment.
   * @returns {void}
   */
  function queue(): void {
    setError(null);
    const payload: Record<string, unknown> = { targetType, reviewId };
    if (targetType === 'language') payload.language = language;
    if (targetType === 'recent') payload.recentDays = recentDays;

    let parsedButtons: unknown;
    if (buttons.trim()) {
      try {
        parsedButtons = JSON.parse(buttons);
      } catch {
        setError(t('broadcast.invalidButtonsJson'));
        return;
      }
    }

    if (abMode) {
      const filled = variants.map((variant) => variant.messageText.trim()).filter(Boolean).length;
      if (filled < 2) {
        setError(t('broadcast.abNeedTwo'));
        return;
      }
      payload.variants = variants
        .filter((variant) => variant.messageText.trim())
        .map((variant) => ({
          messageText: variant.messageText,
          mediaUrl: variant.mediaUrl || undefined,
          buttons: parsedButtons,
        }));
      payload.testSplitPercent = testSplitPercent;
    } else {
      payload.messageText = messageText;
      payload.mediaUrl = mediaUrl;
      if (parsedButtons) payload.buttons = parsedButtons;
      if (!messageText.trim()) return;
    }

    setBusy(true);
    sessionStorage.setItem(receiptKey, reviewId);
    apiFetch(`/api/bots/${botId}/broadcasts`, { method: 'POST', body: JSON.stringify(payload) })
      .then(() => {
        setReviewOpen(false);
        sessionStorage.removeItem(receiptKey);
        setUncertain('');
        setMessageText('');
        setMediaUrl('');
        setVariants([
          { messageText: '', mediaUrl: '' },
          { messageText: '', mediaUrl: '' },
        ]);
        setButtons('');
        reload();
      })
      .catch((err: Error) => {
        setReviewOpen(false);
        setUncertain(reviewId);
        setError(localizedErrorMessage(err));
      })
      .finally(() => setBusy(false));
  }

  /**
   * Groups history rows into plain broadcasts and A/B experiment groups.
   */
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
                  label={t('features.' + row.status, { defaultValue: row.status })}
                />
                <Typography
                  variant="caption"
                  sx={{
                    color: 'text.secondary',
                  }}
                >
                  {formatDateTime(row.created_at)}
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
                {(row.status === 'running' ||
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
    <Box>
      <PageHeader
        title={module.name}
        subtitle={module.description}
        guide={module}
        onDocs={() => openDocs(module)}
      />
      {uncertain && (
        <Alert
          severity="warning"
          action={<Button onClick={checkReceipt}>{t('ux.checkDelivery')}</Button>}
        >
          {t('ux.uncertain')}
        </Alert>
      )}
      {error && (
        <Alert severity="error" sx={{ mb: 2 }}>
          {error}
        </Alert>
      )}

      <Dialog
        open={reviewOpen}
        onClose={busy ? undefined : () => setReviewOpen(false)}
        fullWidth
        maxWidth="sm"
      >
        <DialogTitle>{t('guide.review')}</DialogTitle>
        <DialogContent>
          <Stack spacing={1.5}>
            <Typography>
              {bots.find((bot) => bot.id === botId)?.name} · {targetLabel}
            </Typography>
            {audience === null ? (
              <Typography>{t('common.loading')}</Typography>
            ) : (
              <Typography>{t('guide.recipients', { count: audience })}</Typography>
            )}
            {(abMode
              ? variants.filter((v) => v.messageText.trim())
              : [{ messageText, mediaUrl }]
            ).map((variant, i) => (
              <Box
                key={i}
                sx={{
                  p: 2,
                  bgcolor: 'action.hover',
                  borderRadius: 2,
                  whiteSpace: 'pre-wrap',
                  overflowWrap: 'anywhere',
                }}
              >
                {abMode && (
                  <Typography variant="overline">
                    {t('broadcast.abMode')} · {String.fromCharCode(65 + i)}
                  </Typography>
                )}
                <Typography>{variant.messageText}</Typography>
                {variant.mediaUrl && <Typography variant="caption">{variant.mediaUrl}</Typography>}
              </Box>
            ))}
            {buttons.trim() && (
              <Stack direction="row" sx={{ gap: 1, flexWrap: 'wrap' }}>
                {previewButtons(buttons).map((label, i) => (
                  <Chip key={i} label={label} />
                ))}
              </Stack>
            )}
            {audience === 0 && <Alert severity="info">{t('guide.noRecipients')}</Alert>}
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button disabled={busy} onClick={() => setReviewOpen(false)}>
            {t('actions.cancel')}
          </Button>
          <Button variant="contained" disabled={busy || !audience} onClick={queue}>
            {audience === null
              ? t('ux.counting')
              : abMode
                ? t('broadcast.queueAb')
                : t('guide.sendCount', { count: audience })}
          </Button>
        </DialogActions>
      </Dialog>
      <Card
        component="fieldset"
        disabled={Boolean(uncertain) || busy}
        sx={{ mb: 3, minWidth: 0, marginInline: 0, padding: 0 }}
      >
        <CardContent>
          <Stack spacing={2}>
            {abMode ? (
              <>
                <Alert severity="info">
                  {t('broadcast.abExplainer', { split: testSplitPercent })}
                </Alert>
                <TextField
                  select
                  label={t('broadcast.testSplit')}
                  value={String(testSplitPercent)}
                  onChange={(event) => setTestSplitPercent(Number(event.target.value))}
                  size="small"
                  sx={{ maxWidth: 220 }}
                >
                  {[5, 10, 20, 30, 50].map((value) => (
                    <MenuItem key={value} value={String(value)}>
                      {value}%
                    </MenuItem>
                  ))}
                </TextField>
                {variants.map((variant, index) => (
                  <Stack
                    key={index}
                    spacing={1}
                    sx={{ border: '1px solid', borderColor: 'divider', borderRadius: 1, p: 1.5 }}
                  >
                    <Stack
                      direction="row"
                      sx={{
                        justifyContent: 'space-between',
                        alignItems: 'center',
                      }}
                    >
                      <Chip size="small" color="info" label={String.fromCharCode(65 + index)} />
                      <Stack direction="row" spacing={0.5}>
                        <Button
                          size="small"
                          startIcon={<ImageOutlinedIcon />}
                          onClick={() => setMediaPickerFor(index)}
                        >
                          {t('mediaLibrary.select')}
                        </Button>
                        {variants.length > 2 && (
                          <Button
                            size="small"
                            color="error"
                            onClick={() =>
                              setVariants((current) => current.filter((_, i) => i !== index))
                            }
                          >
                            {t('actions.delete')}
                          </Button>
                        )}
                      </Stack>
                    </Stack>
                    <TelegramRichTextField
                      label={t('broadcast.messageText')}
                      minRows={3}
                      value={variant.messageText}
                      onChange={(nextValue) =>
                        setVariants((current) =>
                          current.map((item, i) =>
                            i === index ? { ...item, messageText: nextValue } : item,
                          ),
                        )
                      }
                    />
                    <TextField
                      label={t('broadcast.photoUrl')}
                      value={variant.mediaUrl}
                      onChange={(event) =>
                        setVariants((current) =>
                          current.map((item, i) =>
                            i === index ? { ...item, mediaUrl: event.target.value } : item,
                          ),
                        )
                      }
                      size="small"
                    />
                  </Stack>
                ))}
                {variants.length < 3 && (
                  <Button
                    size="small"
                    onClick={() =>
                      setVariants((current) => [...current, { messageText: '', mediaUrl: '' }])
                    }
                  >
                    + {t('broadcast.addVariant')}
                  </Button>
                )}
              </>
            ) : (
              <>
                <Stack
                  direction="row"
                  spacing={1}
                  sx={{
                    alignItems: 'flex-start',
                  }}
                >
                  <TelegramRichTextField
                    label={t('broadcast.messageText')}
                    minRows={4}
                    value={messageText}
                    onChange={setMessageText}
                    fullWidth
                  />
                  <Button
                    size="small"
                    sx={{ mt: 1 }}
                    onClick={() => setTranslateOpen(true)}
                    disabled={!messageText.trim()}
                  >
                    {t('translate.openButton')}
                  </Button>
                </Stack>
                <Stack
                  direction="row"
                  spacing={1}
                  sx={{
                    alignItems: 'center',
                  }}
                >
                  <TextField
                    label={t('broadcast.photoUrl')}
                    value={mediaUrl}
                    onChange={(event) => setMediaUrl(event.target.value)}
                    size="small"
                    fullWidth
                  />
                  <Button
                    size="small"
                    startIcon={<ImageOutlinedIcon />}
                    onClick={() => setMediaPickerFor('main')}
                    sx={{ mt: 0.5 }}
                  >
                    {t('mediaLibrary.select')}
                  </Button>
                </Stack>
              </>
            )}

            <details>
              <summary>{t('guide.moreOptions')}</summary>
              <Stack spacing={1.5} sx={{ mt: 1 }}>
                <Stack
                  direction="row"
                  spacing={1}
                  sx={{
                    alignItems: 'center',
                  }}
                >
                  <ScienceIcon fontSize="small" color={abMode ? 'primary' : 'disabled'} />
                  <Typography variant="body2">{t('broadcast.abMode')}</Typography>
                  <Switch
                    checked={abMode}
                    onChange={(event) => setAbMode(event.target.checked)}
                    slotProps={{
                      input: { 'aria-label': t('broadcast.abMode') },
                    }}
                  />
                </Stack>{' '}
                <VisualButtonBuilder
                  value={buttons}
                  onChange={setButtons}
                  label={t('broadcast.inlineButtons')}
                  helperText={t('broadcast.buttonsExample')}
                />
              </Stack>
            </details>
            <Stack
              direction="row"
              sx={{
                justifyContent: 'space-between',
                alignItems: 'center',
                flexWrap: 'wrap',
                gap: 1,
              }}
            >
              <TextField
                select
                label={t('broadcast.targetAudience')}
                value={targetType}
                onChange={(event) => setTargetType(event.target.value)}
                size="small"
                sx={{ maxWidth: 300 }}
              >
                <MenuItem value="all">{t('broadcast.audienceAll')}</MenuItem>
                <MenuItem value="language">{t('broadcast.audienceLanguage')}</MenuItem>
                <MenuItem value="recent">{t('broadcast.audienceRecent')}</MenuItem>
              </TextField>
            </Stack>
            {targetType === 'language' && (
              <TextField
                label={t('broadcast.languageCode')}
                value={language}
                onChange={(event) => setLanguage(event.target.value)}
                size="small"
                sx={{ maxWidth: 200 }}
              />
            )}
            {targetType === 'recent' && (
              <TextField
                label={t('broadcast.activeWithinDays')}
                type="number"
                value={recentDays}
                error={invalidDays}
                helperText={invalidDays ? t('ux.days') : undefined}
                onChange={(event) => setRecentDays(Number(event.target.value))}
                size="small"
                sx={{ maxWidth: 200 }}
              />
            )}

            <Box>
              <Button
                variant="contained"
                startIcon={<SendIcon />}
                onClick={review}
                disabled={
                  Boolean(uncertain) ||
                  invalidDays ||
                  busy ||
                  (abMode
                    ? variants.filter((v) => v.messageText.trim()).length < 2
                    : !messageText.trim())
                }
              >
                {t('guide.review')}
              </Button>
            </Box>
          </Stack>
        </CardContent>
      </Card>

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
                        {experimentRows.map((row) =>
                          renderRow(row, row.variant_label ?? undefined),
                        )}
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

      {unsavedGuard}

      <MediaPicker
        botId={botId}
        open={mediaPickerFor !== null}
        onClose={() => setMediaPickerFor(null)}
        onSelect={(value) => {
          if (mediaPickerFor === 'main') setMediaUrl(value);
          else if (typeof mediaPickerFor === 'number') {
            setVariants((current) =>
              current.map((item, i) =>
                i === mediaPickerFor ? { ...item, mediaUrl: value } : item,
              ),
            );
          }
        }}
      />
      <AiTranslateDialog
        botId={botId}
        open={translateOpen}
        text={messageText}
        onClose={() => setTranslateOpen(false)}
        onApply={(text) => setMessageText(text)}
      />
    </Box>
  );
}
