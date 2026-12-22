import ModuleGuide from '../../components/ModuleGuide';
import { BroadcastHistory } from './broadcast/BroadcastHistory';
import { useStudioForm, useFormField, z } from '../../hooks/useStudioForm';
import React, { useEffect, useState, useCallback } from 'react';
import { useBroadcastHistory } from '../../hooks/useBroadcastHistory';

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
  MenuItem,
  Stack,
  Switch,
  TextField,
  Typography,
} from '@mui/material';
import SendIcon from '@mui/icons-material/Send';

import { Composer } from './broadcast/Composer';
import { Review } from './broadcast/Review';
import { blank, variantSchema, hasContent, prepare } from './broadcast/draft';
import { discardUploads } from './composer/Attachments';
import { formatDateTime } from '../../utils/format';
import ScienceIcon from '@mui/icons-material/Science';
import { useTranslation } from 'react-i18next';
import { command } from '../../services/query';
import { useBots } from '../../context/BotContext';

import { useUnsavedGuard } from '../../hooks/useUnsavedGuard';
import PageHeader from '../../components/ui/PageHeader';

import type { ModuleEntry } from '../../registry/modules';
import { localizedErrorMessage } from '../../utils/errors';

const targetTypeSchema = z.object({
  targetType: z.string(),
  language: z.string(),
  recentDays: z.number().finite(),
  abMode: z.boolean(),
  variants: z.array(variantSchema),
  testSplitPercent: z.number().finite(),
  scheduled: z.string(),
});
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
  const targetTypeFormState = useStudioForm(
    () => ({
      targetType: 'all',
      language: 'en',
      recentDays: 7,
      abMode: false,
      variants: [blank(), blank()],
      scheduled: '',
      testSplitPercent: 20,
    }),
    targetTypeSchema,
  );
  const [targetType, setTargetType] = useFormField(targetTypeFormState, 'targetType');
  const [language, setLanguage] = useFormField(targetTypeFormState, 'language');
  const [recentDays, setRecentDays] = useFormField(targetTypeFormState, 'recentDays');
  const [abMode, setAbMode] = useFormField(targetTypeFormState, 'abMode');
  const [variants, setVariants] = useFormField(targetTypeFormState, 'variants');
  const [testSplitPercent, setTestSplitPercent] = useFormField(
    targetTypeFormState,
    'testSplitPercent',
  );
  const [scheduled, setScheduled] = useFormField(targetTypeFormState, 'scheduled');
  const [error, setError] = useState<string | null>(null);
  const [uploadCount, setUploadCount] = useState(0);
  const uploading = useCallback((busy: boolean) => setUploadCount((n) => n + (busy ? 1 : -1)), []);
  const active = abMode ? variants : variants.slice(0, 1);
  const invalid = active.some((v) => !!prepare(v).error);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!scheduled) return;
    const timer = window.setInterval(() => setNow(Date.now()), 10000);
    return () => window.clearInterval(timer);
  }, [scheduled]);
  const invalidDate = !!scheduled && !(Date.parse(scheduled) > now);
  const reset = () => {
    if (!abMode) for (const v of variants.slice(1)) discardUploads(v.files);
    setVariants([blank(), blank()]);
    setScheduled('');
  };
  const history = useBroadcastHistory(botId);
  const { rows, reload } = history;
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
      const receipt = await command<{ queued: boolean }>(
        '/api/bots/' + botId + '/broadcasts/reviews/' + uncertain + '/resolve',
        { method: 'POST' },
      );
      if (receipt.queued) {
        reset();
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
      const result = await command<{ count: number; reviewId: string }>(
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
  const hasDraft = variants.some(hasContent) || !!scheduled;
  const unsavedGuard = useUnsavedGuard(hasDraft);

  async function changeBroadcast(id: string, action: 'cancel' | 'resume') {
    try {
      await command(`/api/bots/${botId}/broadcasts/${id}/${action}`, { method: 'POST' });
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
    command(`/api/bots/${botId}/broadcasts/experiments/${experimentId}/choose-winner`, {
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

    if (invalid || uploadCount || busy || !audience) return;
    if (scheduled) {
      if (!(Date.parse(scheduled) > Date.now())) {
        setReviewOpen(false);
        setError(t('announce.future'));
        return;
      }
      payload.scheduledAt = new Date(scheduled).toISOString();
    }
    const contents = active.map((v) => prepare(v).data!);
    if (abMode) {
      payload.variants = contents;
      payload.testSplitPercent = testSplitPercent;
    } else Object.assign(payload, contents[0]);
    setBusy(true);
    sessionStorage.setItem(receiptKey, reviewId);
    command(`/api/bots/${botId}/broadcasts`, { method: 'POST', body: JSON.stringify(payload) })
      .then(() => {
        setReviewOpen(false);
        sessionStorage.removeItem(receiptKey);
        setUncertain('');
        reset();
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
  return (
    <Box>
      <PageHeader
        title={module.name}
        subtitle={module.description}
        guide={module && <ModuleGuide entry={module} key={module.key} />}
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
            {scheduled && (
              <Alert severity="info">
                {t('announce.sendTime')} · {formatDateTime(new Date(scheduled).toISOString())}
              </Alert>
            )}
            {abMode && (
              <Typography variant="body2">
                {t('broadcast.abExplainer', { split: testSplitPercent })}
              </Typography>
            )}
            {active.map((v, i) => (
              <Review
                key={i}
                variant={v}
                label={abMode ? String.fromCharCode(65 + i) : undefined}
              />
            ))}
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
              : scheduled
                ? t('announce.confirm')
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
            <Stack
              direction="row"
              sx={{
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 1,
                flexWrap: 'wrap',
              }}
            >
              <Typography variant="subtitle1" sx={{ fontWeight: 700 }}>
                {t('announce.content')}
              </Typography>
              <Stack direction="row" sx={{ alignItems: 'center', gap: 0.75 }}>
                <ScienceIcon fontSize="small" color={abMode ? 'primary' : 'disabled'} />
                <Typography variant="body2">{t('broadcast.abMode')}</Typography>
                <Switch
                  checked={abMode}
                  disabled={!!uploadCount}
                  onChange={(e) => setAbMode(e.target.checked)}
                  slotProps={{ input: { 'aria-label': t('broadcast.abMode') } }}
                />
              </Stack>
            </Stack>
            {abMode && (
              <>
                <Alert severity="info">
                  {t('broadcast.abExplainer', { split: testSplitPercent })}
                </Alert>
                <TextField
                  select
                  size="small"
                  label={t('broadcast.testSplit')}
                  value={testSplitPercent}
                  onChange={(e) => setTestSplitPercent(Number(e.target.value))}
                  sx={{ maxWidth: 240 }}
                >
                  {[5, 10, 20, 30, 50].map((n) => (
                    <MenuItem value={n} key={n}>
                      {n}%
                    </MenuItem>
                  ))}
                </TextField>
              </>
            )}
            {active.map((v, i) => (
              <Box
                key={i}
                sx={
                  abMode
                    ? { p: 1.5, border: 1, borderColor: 'divider', borderRadius: 2 }
                    : undefined
                }
              >
                {abMode && (
                  <Stack
                    direction="row"
                    sx={{ alignItems: 'center', justifyContent: 'space-between', mb: 1.5 }}
                  >
                    <Chip size="small" label={String.fromCharCode(65 + i)} color="info" />
                    {variants.length > 2 && (
                      <Button
                        color="error"
                        disabled={!!uploadCount}
                        onClick={() => {
                          discardUploads(v.files);
                          setVariants((all) => all.filter((_, idx) => idx !== i));
                        }}
                      >
                        {t('actions.delete')}
                      </Button>
                    )}
                  </Stack>
                )}
                <Composer
                  botId={botId}
                  uploading={uploading}
                  value={v}
                  update={(patch) =>
                    setVariants((all) =>
                      all.map((item, idx) => (idx === i ? { ...item, ...patch } : item)),
                    )
                  }
                />
              </Box>
            ))}
            {abMode && variants.length < 3 && (
              <Button size="small" onClick={() => setVariants((all) => [...all, blank()])}>
                + {t('broadcast.addVariant')}
              </Button>
            )}
            <Typography
              variant="subtitle1"
              sx={{ fontWeight: 700, borderTop: 1, borderColor: 'divider', pt: 2 }}
            >
              {t('announce.audience')}
            </Typography>
            <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5}>
              <TextField
                fullWidth
                select
                size="small"
                label={t('broadcast.targetAudience')}
                value={targetType}
                onChange={(e) => setTargetType(e.target.value)}
              >
                <MenuItem value="all">{t('broadcast.audienceAll')}</MenuItem>
                <MenuItem value="language">{t('broadcast.audienceLanguage')}</MenuItem>
                <MenuItem value="recent">{t('broadcast.audienceRecent')}</MenuItem>
              </TextField>
              <TextField
                fullWidth
                type="datetime-local"
                size="small"
                label={t('announce.schedule')}
                value={scheduled}
                onChange={(e) => {
                  setNow(Date.now());
                  setScheduled(e.target.value);
                }}
                error={invalidDate}
                helperText={
                  invalidDate
                    ? t('announce.future')
                    : t('announce.local', {
                        zone: Intl.DateTimeFormat().resolvedOptions().timeZone,
                      })
                }
                slotProps={{ inputLabel: { shrink: true } }}
              />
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
                  !!uncertain ||
                  invalidDays ||
                  busy ||
                  !!uploadCount ||
                  invalid ||
                  invalidDate ||
                  (targetType === 'language' && !language.trim())
                }
              >
                {t('guide.review')}
              </Button>
            </Box>
          </Stack>
        </CardContent>
      </Card>

      <BroadcastHistory
        history={history}
        botId={botId}
        changeBroadcast={changeBroadcast}
        chooseWinner={chooseWinner}
      />
      {unsavedGuard}
    </Box>
  );
}
