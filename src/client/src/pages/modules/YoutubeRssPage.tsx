import React, { useEffect, useMemo, useState } from 'react';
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
  FormControlLabel,
  IconButton,
  Link,
  MenuItem,
  Stack,
  Switch,
  Tab,
  Tabs,
  TextField,
  Tooltip,
  Typography,
} from '@mui/material';
import AddIcon from '@mui/icons-material/Add';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutlined';
import EditOutlinedIcon from '@mui/icons-material/EditOutlined';
import RefreshIcon from '@mui/icons-material/Refresh';
import SendIcon from '@mui/icons-material/Send';
import ScheduleSendIcon from '@mui/icons-material/ScheduleSend';
import BlockIcon from '@mui/icons-material/Block';
import OpenInNewIcon from '@mui/icons-material/OpenInNew';
import ScienceOutlinedIcon from '@mui/icons-material/ScienceOutlined';
import AccessTimeIcon from '@mui/icons-material/AccessTime';
import CloudDownloadOutlinedIcon from '@mui/icons-material/CloudDownloadOutlined';
import CheckCircleOutlineIcon from '@mui/icons-material/CheckCircleOutlined';
import ImageOutlinedIcon from '@mui/icons-material/ImageOutlined';
import { useTranslation } from 'react-i18next';
import { apiFetch } from '../../services/api';
import PageHeader from '../../components/ui/PageHeader';
import ConfirmDialog from '../../components/ui/ConfirmDialog';
import ModuleGuide from '../../components/ModuleGuide';
import TelegramRichTextField from '../../components/TelegramRichTextField';
import VisualButtonBuilder from '../../components/VisualButtonBuilder';
import { ConnectionMultiSelect, ConnectionSelect } from '../../components/ConnectionSelect';
import { useSnackbar } from '../../context/SnackbarContext';
import type { ModuleEntry } from '../../registry/modules';
import { localizedErrorMessage } from '../../utils/errors';
import { formatDateTime } from '../../utils/format';

interface YoutubeFeed {
  id: string;
  botId: string;
  channelId: string;
  channelHandle: string | null;
  channelTitle: string;
  targetChatIds: string[];
  notifyChatId: string;
  template: string;
  buttonsJson: string;
  includeThumbnail: boolean;
  publishMode: 'thumbnail' | 'video';
  videoQuality: '360' | '480' | '720' | '1080';
  skipShorts: boolean;
  checkIntervalMinutes: number;
  activeFrom: string | null;
  activeTo: string | null;
  timezone: string;
  isActive: boolean;
  lastCheckedAt: string | null;
  lastVideoId: string | null;
  lastError: string | null;
}

interface YoutubeDraft {
  id: string;
  botId: string;
  feedId: string;
  videoId: string;
  title: string;
  videoUrl: string;
  thumbnailUrl: string | null;
  channelTitle: string;
  publishedAt: string | null;
  draftText: string;
  buttonsJson: string;
  targetChatIds: string[];
  includeThumbnail: boolean;
  publishMode: 'thumbnail' | 'video';
  videoQuality: '360' | '480' | '720' | '1080';
  preparedVideo?: {
    quality: '360' | '480' | '720' | '1080';
    sizeBytes: number;
    source: 'cobalt' | 'yt-dlp';
    preparedAt: string;
  } | null;
  status: string;
  createdAt: string | null;
  publishedAtTelegram: string | null;
}

interface FeedFormState {
  channelInput: string;
  channelTitle: string;
  notifyChatId: string;
  targetChatIds: string[];
  template: string;
  buttonsJson: string;
  includeThumbnail: boolean;
  publishMode: 'thumbnail' | 'video';
  videoQuality: '360' | '480' | '720' | '1080';
  skipShorts: boolean;
  checkIntervalMinutes: number;
  activeFrom: string;
  activeTo: string;
  timezone: string;
  isActive: boolean;
  createLatestDraft: boolean;
}

const DEFAULT_TEMPLATE =
  '🎬 <b>Yeni Video Yayında!</b>\n\n<b>{{title}}</b>\n📺 {{channel}}\n\n👉 {{url}}';

const TEMPLATE_TOKENS = ['{{title}}', '{{url}}', '{{channel}}', '{{publishedAt}}', '{{description}}'];
const INTERVAL_PRESETS = [10, 15, 30, 60, 180];

function defaultTimezone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'Europe/Istanbul';
  } catch {
    return 'Europe/Istanbul';
  }
}

function countButtons(raw: string | null | undefined): number {
  if (!raw) return 0;
  try {
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.length : 0;
  } catch {
    return 0;
  }
}

function emptyFeedForm(): FeedFormState {
  return {
    channelInput: '',
    channelTitle: '',
    notifyChatId: '',
    targetChatIds: [],
    template: DEFAULT_TEMPLATE,
    buttonsJson: '',
    includeThumbnail: true,
    publishMode: 'thumbnail',
    videoQuality: '720',
    skipShorts: false,
    checkIntervalMinutes: 30,
    activeFrom: '',
    activeTo: '',
    timezone: defaultTimezone(),
    isActive: true,
    createLatestDraft: false,
  };
}

function defaultScheduleDateTime(): string {
  const dt = new Date(Date.now() + 30 * 60_000);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${dt.getFullYear()}-${pad(dt.getMonth() + 1)}-${pad(dt.getDate())}T${pad(dt.getHours())}:${pad(dt.getMinutes())}`;
}

function statusChipColor(status: string): 'warning' | 'success' | 'info' | 'default' {
  switch (status) {
    case 'pending':
      return 'warning';
    case 'published':
      return 'success';
    case 'scheduled':
      return 'info';
    default:
      return 'default';
  }
}

export default function YoutubeRssPage({
  botId,
  module,
}: {
  botId: string;
  module: ModuleEntry;
}): React.ReactElement {
  const { t } = useTranslation();
  const { showSuccess, showError } = useSnackbar();

  const [tab, setTab] = useState(0);
  const [feeds, setFeeds] = useState<YoutubeFeed[]>([]);
  const [drafts, setDrafts] = useState<YoutubeDraft[]>([]);
  const [draftFilter, setDraftFilter] = useState<string>('pending');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Feed dialog state
  const [feedDialogOpen, setFeedDialogOpen] = useState(false);
  const [editingFeedId, setEditingFeedId] = useState<string | null>(null);
  const [feedForm, setFeedForm] = useState<FeedFormState>(emptyFeedForm);
  const [savingFeed, setSavingFeed] = useState(false);
  const [checkingFeedId, setCheckingFeedId] = useState<string | null>(null);
  const [deleteFeedId, setDeleteFeedId] = useState<string | null>(null);

  // Draft dialogs state
  const [editingDraft, setEditingDraft] = useState<YoutubeDraft | null>(null);
  const [draftTextEdit, setDraftTextEdit] = useState('');
  const [draftButtonsEdit, setDraftButtonsEdit] = useState('');
  const [draftTargetsEdit, setDraftTargetsEdit] = useState<string[]>([]);
  const [draftThumbEdit, setDraftThumbEdit] = useState(true);
  const [savingDraft, setSavingDraft] = useState(false);

  const [schedulingDraft, setSchedulingDraft] = useState<YoutubeDraft | null>(null);
  const [scheduleAt, setScheduleAt] = useState(defaultScheduleDateTime);
  const [busyDraftId, setBusyDraftId] = useState<string | null>(null);
  const [deleteDraftId, setDeleteDraftId] = useState<string | null>(null);
  const [draftDeliveryChoice, setDraftDeliveryChoice] = useState<Record<string, string>>({});
  const [draftThumbnailChoice, setDraftThumbnailChoice] = useState<Record<string, boolean>>({});

  async function reloadAll(): Promise<void> {
    setLoading(true);
    setError(null);
    try {
      const [feedRows, draftRows] = await Promise.all([
        apiFetch<YoutubeFeed[]>(`/api/bots/${botId}/youtube-rss/feeds`),
        apiFetch<YoutubeDraft[]>(`/api/bots/${botId}/youtube-rss/drafts?status=all`),
      ]);
      setFeeds(feedRows);
      setDrafts(draftRows);
    } catch (err) {
      setError(localizedErrorMessage(err as Error));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void reloadAll();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [botId]);

  const pendingCount = useMemo(
    () => drafts.filter((d) => d.status === 'pending').length,
    [drafts],
  );

  const visibleDrafts = useMemo(
    () => (draftFilter === 'all' ? drafts : drafts.filter((d) => d.status === draftFilter)),
    [drafts, draftFilter],
  );

  function openCreateFeed(): void {
    setEditingFeedId(null);
    setFeedForm(emptyFeedForm());
    setFeedDialogOpen(true);
  }

  function openEditFeed(feed: YoutubeFeed): void {
    setEditingFeedId(feed.id);
    setFeedForm({
      channelInput: feed.channelHandle || feed.channelId,
      channelTitle: feed.channelTitle,
      notifyChatId: feed.notifyChatId,
      targetChatIds: feed.targetChatIds,
      template: feed.template,
      buttonsJson: countButtons(feed.buttonsJson) > 0 ? feed.buttonsJson : '',
      includeThumbnail: feed.includeThumbnail,
      publishMode: feed.publishMode ?? 'thumbnail',
      videoQuality: feed.videoQuality ?? '720',
      skipShorts: feed.skipShorts,
      checkIntervalMinutes: feed.checkIntervalMinutes,
      activeFrom: feed.activeFrom ?? '',
      activeTo: feed.activeTo ?? '',
      timezone: feed.timezone || defaultTimezone(),
      isActive: feed.isActive,
      createLatestDraft: false,
    });
    setFeedDialogOpen(true);
  }

  async function saveFeed(): Promise<void> {
    setSavingFeed(true);
    try {
      if (editingFeedId) {
        await apiFetch(`/api/bots/${botId}/youtube-rss/feeds/${editingFeedId}`, {
          method: 'PATCH',
          body: JSON.stringify({
            channelTitle: feedForm.channelTitle,
            notifyChatId: feedForm.notifyChatId,
            targetChatIds: feedForm.targetChatIds,
            template: feedForm.template,
            buttonsJson: feedForm.buttonsJson || '[]',
            includeThumbnail: feedForm.includeThumbnail,
            publishMode: feedForm.publishMode,
            videoQuality: feedForm.videoQuality,
            skipShorts: feedForm.skipShorts,
            checkIntervalMinutes: feedForm.checkIntervalMinutes,
            activeFrom: feedForm.activeFrom || null,
            activeTo: feedForm.activeTo || null,
            timezone: feedForm.timezone,
            isActive: feedForm.isActive,
          }),
        });
        showSuccess(t('youtubeRss.feedUpdated'));
      } else {
        await apiFetch(`/api/bots/${botId}/youtube-rss/feeds`, {
          method: 'POST',
          body: JSON.stringify({
            channelInput: feedForm.channelInput,
            channelTitle: feedForm.channelTitle,
            notifyChatId: feedForm.notifyChatId,
            targetChatIds: feedForm.targetChatIds,
            template: feedForm.template,
            buttonsJson: feedForm.buttonsJson || '[]',
            includeThumbnail: feedForm.includeThumbnail,
            publishMode: feedForm.publishMode,
            videoQuality: feedForm.videoQuality,
            skipShorts: feedForm.skipShorts,
            checkIntervalMinutes: feedForm.checkIntervalMinutes,
            activeFrom: feedForm.activeFrom || null,
            activeTo: feedForm.activeTo || null,
            timezone: feedForm.timezone,
            isActive: feedForm.isActive,
            createLatestDraft: feedForm.createLatestDraft,
          }),
        });
        showSuccess(t('youtubeRss.feedCreated'));
      }
      setFeedDialogOpen(false);
      await reloadAll();
    } catch (err) {
      showError(localizedErrorMessage(err as Error));
    } finally {
      setSavingFeed(false);
    }
  }

  async function toggleFeedActive(feed: YoutubeFeed): Promise<void> {
    try {
      await apiFetch(`/api/bots/${botId}/youtube-rss/feeds/${feed.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ isActive: !feed.isActive }),
      });
      await reloadAll();
    } catch (err) {
      showError(localizedErrorMessage(err as Error));
    }
  }

  async function handleCheckFeed(feedId: string, forceLatestDraft = false): Promise<void> {
    setCheckingFeedId(feedId);
    try {
      const res = await apiFetch<{ newDraftsCount: number }>(
        `/api/bots/${botId}/youtube-rss/feeds/${feedId}/check`,
        {
          method: 'POST',
          body: JSON.stringify({ forceLatestDraft }),
        },
      );
      if (res.newDraftsCount > 0) {
        showSuccess(t('youtubeRss.foundNewVideos', { count: res.newDraftsCount }));
        setTab(0);
        setDraftFilter('pending');
      } else {
        showSuccess(t('youtubeRss.noNewVideos'));
      }
      await reloadAll();
    } catch (err) {
      showError(localizedErrorMessage(err as Error));
    } finally {
      setCheckingFeedId(null);
    }
  }

  async function confirmDeleteFeed(): Promise<void> {
    if (!deleteFeedId) return;
    try {
      await apiFetch(`/api/bots/${botId}/youtube-rss/feeds/${deleteFeedId}`, { method: 'DELETE' });
      setDeleteFeedId(null);
      showSuccess(t('youtubeRss.feedDeleted'));
      await reloadAll();
    } catch (err) {
      showError(localizedErrorMessage(err as Error));
    }
  }

  function openEditDraft(draft: YoutubeDraft): void {
    setEditingDraft(draft);
    setDraftTextEdit(draft.draftText);
    setDraftButtonsEdit(countButtons(draft.buttonsJson) > 0 ? draft.buttonsJson : '');
    setDraftTargetsEdit(draft.targetChatIds);
    setDraftThumbEdit(draft.includeThumbnail);
  }

  async function saveDraftEdit(): Promise<void> {
    if (!editingDraft) return;
    setSavingDraft(true);
    try {
      await apiFetch(`/api/bots/${botId}/youtube-rss/drafts/${editingDraft.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          draftText: draftTextEdit,
          buttonsJson: draftButtonsEdit || '[]',
          targetChatIds: draftTargetsEdit,
          includeThumbnail: draftThumbEdit,
        }),
      });
      setEditingDraft(null);
      showSuccess(t('youtubeRss.draftSaved'));
      await reloadAll();
    } catch (err) {
      showError(localizedErrorMessage(err as Error));
    } finally {
      setSavingDraft(false);
    }
  }

  function formatMb(bytes: number): string {
    const mb = bytes / (1024 * 1024);
    return mb >= 10 ? `${mb.toFixed(1)} MB` : `${mb.toFixed(2)} MB`;
  }

  async function handlePrepareDraftVideo(draft: YoutubeDraft, videoQuality: string): Promise<void> {
    setBusyDraftId(draft.id);
    try {
      const updated = await apiFetch<YoutubeDraft>(
        `/api/bots/${botId}/youtube-rss/drafts/${draft.id}/prepare-video`,
        {
          method: 'POST',
          body: JSON.stringify({ videoQuality }),
        },
      );
      if (updated.preparedVideo) {
        setDraftDeliveryChoice((prev) => ({
          ...prev,
          [draft.id]: `video:${updated.preparedVideo!.quality}`,
        }));
        showSuccess(
          t('youtubeRss.videoPreparedToast', {
            q: `${updated.preparedVideo.quality}p`,
            size: formatMb(updated.preparedVideo.sizeBytes),
          }),
        );
      }
      await reloadAll();
    } catch (err) {
      showError(localizedErrorMessage(err as Error));
    } finally {
      setBusyDraftId(null);
    }
  }

  async function handleClearPreparedVideo(draft: YoutubeDraft): Promise<void> {
    setBusyDraftId(draft.id);
    try {
      await apiFetch(`/api/bots/${botId}/youtube-rss/drafts/${draft.id}/prepared-video`, {
        method: 'DELETE',
      });
      showSuccess(t('youtubeRss.videoClearedToast'));
      await reloadAll();
    } catch (err) {
      showError(localizedErrorMessage(err as Error));
    } finally {
      setBusyDraftId(null);
    }
  }

  async function handlePublishDraft(draft: YoutubeDraft): Promise<void> {
    setBusyDraftId(draft.id);
    try {
      const choice =
        draftDeliveryChoice[draft.id] ??
        (draft.publishMode === 'video' ? `video:${draft.videoQuality}` : 'thumbnail');
      const isVideo = choice.startsWith('video:');
      const publishMode = isVideo ? 'video' : 'thumbnail';
      const videoQuality = isVideo ? choice.split(':')[1] || '720' : draft.videoQuality;
      const includeThumbnail = draftThumbnailChoice[draft.id] ?? draft.includeThumbnail;
      await apiFetch(`/api/bots/${botId}/youtube-rss/drafts/${draft.id}/publish`, {
        method: 'POST',
        body: JSON.stringify({ publishMode, videoQuality, includeThumbnail }),
      });
      showSuccess(t('youtubeRss.draftPublished'));
      await reloadAll();
    } catch (err) {
      showError(localizedErrorMessage(err as Error));
    } finally {
      setBusyDraftId(null);
    }
  }

  async function handleConfirmSchedule(): Promise<void> {
    if (!schedulingDraft) return;
    setBusyDraftId(schedulingDraft.id);
    try {
      await apiFetch(`/api/bots/${botId}/youtube-rss/drafts/${schedulingDraft.id}/schedule`, {
        method: 'POST',
        body: JSON.stringify({ scheduledAt: scheduleAt }),
      });
      setSchedulingDraft(null);
      showSuccess(t('youtubeRss.draftScheduled'));
      await reloadAll();
    } catch (err) {
      showError(localizedErrorMessage(err as Error));
    } finally {
      setBusyDraftId(null);
    }
  }

  async function handleDismissDraft(draftId: string): Promise<void> {
    setBusyDraftId(draftId);
    try {
      await apiFetch(`/api/bots/${botId}/youtube-rss/drafts/${draftId}/dismiss`, {
        method: 'POST',
      });
      showSuccess(t('youtubeRss.draftDismissed'));
      await reloadAll();
    } catch (err) {
      showError(localizedErrorMessage(err as Error));
    } finally {
      setBusyDraftId(null);
    }
  }

  async function confirmDeleteDraft(): Promise<void> {
    if (!deleteDraftId) return;
    try {
      await apiFetch(`/api/bots/${botId}/youtube-rss/drafts/${deleteDraftId}`, {
        method: 'DELETE',
      });
      setDeleteDraftId(null);
      showSuccess(t('modules.recordRemoved'));
      await reloadAll();
    } catch (err) {
      showError(localizedErrorMessage(err as Error));
    }
  }

  return (
    <Box>
      <PageHeader
        title={module.name}
        subtitle={module.description}
        guide={<ModuleGuide entry={module} key={module.key} />}
        actions={
          <Button
            size="small"
            variant="contained"
            startIcon={<AddIcon />}
            onClick={openCreateFeed}
          >
            {t('youtubeRss.addChannel')}
          </Button>
        }
      />

      {error && (
        <Alert severity="error" sx={{ mb: 2 }}>
          {error}
        </Alert>
      )}

      <Tabs
        value={tab}
        onChange={(_, v: number) => setTab(v)}
        sx={{ mb: 2, borderBottom: 1, borderColor: 'divider' }}
      >
        <Tab
          label={
            <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
              <span>{t('youtubeRss.tabDrafts')}</span>
              {pendingCount > 0 && <Chip size="small" color="warning" label={pendingCount} />}
            </Stack>
          }
        />
        <Tab
          label={
            <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
              <span>{t('youtubeRss.tabChannels')}</span>
              <Chip size="small" variant="outlined" label={feeds.length} />
            </Stack>
          }
        />
      </Tabs>

      {loading ? (
        <Box sx={{ display: 'flex', justifyContent: 'center', py: 6 }}>
          <CircularProgress size={28} />
        </Box>
      ) : tab === 0 ? (
        <Stack spacing={2}>
          <Stack direction="row" spacing={1} useFlexGap sx={{ flexWrap: 'wrap' }}>
            {(['pending', 'published', 'scheduled', 'dismissed', 'all'] as const).map((st) => (
              <Chip
                key={st}
                label={t(`youtubeRss.status.${st}`)}
                color={draftFilter === st ? 'primary' : 'default'}
                variant={draftFilter === st ? 'filled' : 'outlined'}
                onClick={() => setDraftFilter(st)}
              />
            ))}
          </Stack>

          {visibleDrafts.length === 0 ? (
            <Card>
              <CardContent>
                <Typography variant="body2" color="text.secondary">
                  {t('youtubeRss.emptyDrafts')}
                </Typography>
              </CardContent>
            </Card>
          ) : (
            visibleDrafts.map((draft) => {
              const busy = busyDraftId === draft.id;
              return (
                <Card key={draft.id}>
                  <CardContent>
                    <Stack
                      direction={{ xs: 'column', sm: 'row' }}
                      spacing={2}
                      sx={{ alignItems: 'flex-start' }}
                    >
                      {draft.thumbnailUrl && (
                        <Box
                          component="img"
                          src={draft.thumbnailUrl}
                          alt={draft.title}
                          sx={{
                            width: { xs: '100%', sm: 200 },
                            aspectRatio: '16 / 9',
                            objectFit: 'cover',
                            borderRadius: 1,
                            flexShrink: 0,
                          }}
                        />
                      )}
                      <Box sx={{ flex: 1, minWidth: 0 }}>
                        <Stack
                          direction="row"
                          spacing={1}
                          useFlexGap
                          sx={{ alignItems: 'center', flexWrap: 'wrap', mb: 0.5 }}
                        >
                          <Chip
                            size="small"
                            color={statusChipColor(draft.status)}
                            label={t(`youtubeRss.status.${draft.status}`)}
                          />
                          <Chip size="small" variant="outlined" label={draft.channelTitle} />
                          {countButtons(draft.buttonsJson) > 0 && (
                            <Chip
                              size="small"
                              variant="outlined"
                              color="primary"
                              label={t('youtubeRss.buttonsCount', {
                                count: countButtons(draft.buttonsJson),
                              })}
                            />
                          )}
                          {draft.publishedAt && (
                            <Typography variant="caption" color="text.secondary">
                              {formatDateTime(draft.publishedAt)}
                            </Typography>
                          )}
                        </Stack>

                        <Link
                          href={draft.videoUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          underline="hover"
                          sx={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: 0.5,
                            fontWeight: 600,
                            mb: 1,
                          }}
                        >
                          {draft.title}
                          <OpenInNewIcon sx={{ fontSize: 15 }} />
                        </Link>

                        <Box
                          sx={{
                            p: 1.25,
                            mb: 1.25,
                            borderRadius: 1,
                            bgcolor: 'action.hover',
                            fontFamily: 'inherit',
                            whiteSpace: 'pre-wrap',
                            wordBreak: 'break-word',
                            fontSize: '0.875rem',
                          }}
                        >
                          {draft.draftText}
                        </Box>

                        <Stack
                          direction="row"
                          spacing={1}
                          useFlexGap
                          sx={{ alignItems: 'center', flexWrap: 'wrap' }}
                        >
                          {draft.status === 'pending' && (() => {
                            const choice =
                              draftDeliveryChoice[draft.id] ??
                              (draft.publishMode === 'video'
                                ? `video:${draft.videoQuality}`
                                : 'thumbnail');
                            const isVideoMode = choice.startsWith('video:');
                            const selectedQuality = isVideoMode
                              ? choice.split(':')[1] || '720'
                              : draft.videoQuality;
                            const prepared = draft.preparedVideo ?? null;
                            const isPreparedForSelected = Boolean(
                              isVideoMode && prepared && prepared.quality === selectedQuality,
                            );
                            const hasOtherPrepared = Boolean(
                              isVideoMode && prepared && prepared.quality !== selectedQuality,
                            );
                            const includeCover =
                              draftThumbnailChoice[draft.id] ?? draft.includeThumbnail;

                            return (
                              <>
                                <TextField
                                  select
                                  size="small"
                                  disabled={busy}
                                  value={choice}
                                  onChange={(e) =>
                                    setDraftDeliveryChoice((prev) => ({
                                      ...prev,
                                      [draft.id]: e.target.value,
                                    }))
                                  }
                                  sx={{ minWidth: 155 }}
                                >
                                  <MenuItem value="thumbnail">{t('youtubeRss.modeThumbnail')}</MenuItem>
                                  <MenuItem value="video:360">{t('youtubeRss.modeVideoQuality', { q: '360p' })}</MenuItem>
                                  <MenuItem value="video:480">{t('youtubeRss.modeVideoQuality', { q: '480p' })}</MenuItem>
                                  <MenuItem value="video:720">{t('youtubeRss.modeVideoQuality', { q: '720p' })}</MenuItem>
                                  <MenuItem value="video:1080">{t('youtubeRss.modeVideoQuality', { q: '1080p' })}</MenuItem>
                                </TextField>

                                {draft.thumbnailUrl && (
                                  <Tooltip title={t('youtubeRss.coverToggleTooltip')}>
                                    <Chip
                                      size="small"
                                      icon={<ImageOutlinedIcon />}
                                      label={
                                        includeCover
                                          ? t('youtubeRss.coverOn')
                                          : t('youtubeRss.coverOff')
                                      }
                                      color={includeCover ? 'primary' : 'default'}
                                      variant={includeCover ? 'filled' : 'outlined'}
                                      disabled={busy}
                                      onClick={() =>
                                        setDraftThumbnailChoice((prev) => ({
                                          ...prev,
                                          [draft.id]: !includeCover,
                                        }))
                                      }
                                    />
                                  </Tooltip>
                                )}

                                {isVideoMode ? (
                                  <>
                                    {isPreparedForSelected && prepared ? (
                                      <Tooltip title={t('youtubeRss.clearPreparedTooltip')}>
                                        <Chip
                                          size="small"
                                          color="success"
                                          variant="outlined"
                                          icon={<CheckCircleOutlineIcon />}
                                          label={t('youtubeRss.videoReady', {
                                            q: `${prepared.quality}p`,
                                            size: formatMb(prepared.sizeBytes),
                                          })}
                                          onDelete={busy ? undefined : () => void handleClearPreparedVideo(draft)}
                                        />
                                      </Tooltip>
                                    ) : (
                                      <Button
                                        size="small"
                                        variant="contained"
                                        startIcon={
                                          busy ? (
                                            <CircularProgress size={14} color="inherit" />
                                          ) : (
                                            <CloudDownloadOutlinedIcon />
                                          )
                                        }
                                        disabled={busy}
                                        onClick={() =>
                                          void handlePrepareDraftVideo(draft, selectedQuality)
                                        }
                                      >
                                        {busy
                                          ? t('youtubeRss.preparingVideo')
                                          : hasOtherPrepared
                                            ? t('youtubeRss.reprepareVideo', {
                                                q: `${selectedQuality}p`,
                                              })
                                            : t('youtubeRss.prepareVideo', {
                                                q: `${selectedQuality}p`,
                                              })}
                                      </Button>
                                    )}

                                    <Tooltip
                                      title={
                                        !isPreparedForSelected
                                          ? t('youtubeRss.prepareFirstTooltip')
                                          : ''
                                      }
                                    >
                                      <span>
                                        <Button
                                          size="small"
                                          variant={isPreparedForSelected ? 'contained' : 'outlined'}
                                          color={isPreparedForSelected ? 'success' : 'primary'}
                                          startIcon={
                                            busy && isPreparedForSelected ? (
                                              <CircularProgress size={14} color="inherit" />
                                            ) : (
                                              <SendIcon />
                                            )
                                          }
                                          disabled={
                                            busy ||
                                            !isPreparedForSelected ||
                                            draft.targetChatIds.length === 0
                                          }
                                          onClick={() => void handlePublishDraft(draft)}
                                        >
                                          {t('youtubeRss.publishStep2')}
                                        </Button>
                                      </span>
                                    </Tooltip>
                                  </>
                                ) : (
                                  <Button
                                    size="small"
                                    variant="contained"
                                    startIcon={
                                      busy ? <CircularProgress size={14} /> : <SendIcon />
                                    }
                                    disabled={busy || draft.targetChatIds.length === 0}
                                    onClick={() => void handlePublishDraft(draft)}
                                  >
                                    {t('youtubeRss.publishNow')}
                                  </Button>
                                )}

                                <Button
                                  size="small"
                                  variant="outlined"
                                  startIcon={<ScheduleSendIcon />}
                                  disabled={busy || draft.targetChatIds.length === 0}
                                  onClick={() => {
                                    setScheduleAt(defaultScheduleDateTime());
                                    setSchedulingDraft(draft);
                                  }}
                                >
                                  {t('youtubeRss.schedule')}
                                </Button>
                              </>
                            );
                          })()}
                          <Button
                            size="small"
                            variant="outlined"
                            startIcon={<EditOutlinedIcon />}
                            disabled={busy}
                            onClick={() => openEditDraft(draft)}
                          >
                            {t('actions.edit')}
                          </Button>
                          {draft.status === 'pending' && (
                            <Button
                              size="small"
                              color="inherit"
                              startIcon={<BlockIcon />}
                              disabled={busy}
                              onClick={() => void handleDismissDraft(draft.id)}
                            >
                              {t('youtubeRss.dismiss')}
                            </Button>
                          )}
                          <IconButton
                            size="small"
                            color="error"
                            onClick={() => setDeleteDraftId(draft.id)}
                            aria-label={t('actions.delete')}
                          >
                            <DeleteOutlineIcon fontSize="small" />
                          </IconButton>
                        </Stack>
                      </Box>
                    </Stack>
                  </CardContent>
                </Card>
              );
            })
          )}
        </Stack>
      ) : (
        <Stack spacing={2}>
          {feeds.length === 0 ? (
            <Card>
              <CardContent>
                <Typography variant="body2" color="text.secondary">
                  {t('youtubeRss.emptyChannels')}
                </Typography>
              </CardContent>
            </Card>
          ) : (
            feeds.map((feed) => {
              const isChecking = checkingFeedId === feed.id;
              const windowLabel =
                feed.activeFrom && feed.activeTo
                  ? `${feed.activeFrom}–${feed.activeTo} (${feed.timezone})`
                  : t('youtubeRss.allDay');
              return (
                <Card key={feed.id}>
                  <CardContent>
                    <Stack
                      direction={{ xs: 'column', sm: 'row' }}
                      spacing={1.5}
                      sx={{ justifyContent: 'space-between', alignItems: { sm: 'center' } }}
                    >
                      <Box sx={{ minWidth: 0 }}>
                        <Stack
                          direction="row"
                          spacing={1}
                          useFlexGap
                          sx={{ alignItems: 'center', flexWrap: 'wrap' }}
                        >
                          <Typography variant="subtitle1" sx={{ fontWeight: 600 }}>
                            {feed.channelTitle}
                          </Typography>
                          <Chip
                            size="small"
                            icon={<AccessTimeIcon />}
                            label={`${feed.checkIntervalMinutes}m · ${windowLabel}`}
                          />
                          {feed.publishMode === 'video' && (
                            <Chip
                              size="small"
                              color="primary"
                              variant="outlined"
                              label={t('youtubeRss.modeVideoQuality', { q: `${feed.videoQuality}p` })}
                            />
                          )}
                          {feed.includeThumbnail && (
                            <Chip
                              size="small"
                              icon={<ImageOutlinedIcon />}
                              variant="outlined"
                              label={t('youtubeRss.coverOn')}
                            />
                          )}
                          {countButtons(feed.buttonsJson) > 0 && (
                            <Chip
                              size="small"
                              variant="outlined"
                              label={t('youtubeRss.buttonsCount', {
                                count: countButtons(feed.buttonsJson),
                              })}
                            />
                          )}
                          {feed.skipShorts && (
                            <Chip
                              size="small"
                              variant="outlined"
                              label={t('youtubeRss.skipShortsChip')}
                            />
                          )}
                        </Stack>

                        <Typography
                          variant="caption"
                          color="text.secondary"
                          sx={{ display: 'block', mt: 0.5 }}
                        >
                          {feed.channelId}
                          {feed.notifyChatId
                            ? ` · ${t('youtubeRss.notifyLabel')}: ${feed.notifyChatId}`
                            : ''}
                          {feed.targetChatIds.length > 0
                            ? ` · ${t('youtubeRss.targetsCount', { count: feed.targetChatIds.length })}`
                            : ''}
                          {feed.lastCheckedAt
                            ? ` · ${t('youtubeRss.lastChecked')}: ${formatDateTime(feed.lastCheckedAt)}`
                            : ''}
                        </Typography>

                        {feed.lastError && (
                          <Alert severity="warning" sx={{ mt: 1 }}>
                            {feed.lastError}
                          </Alert>
                        )}
                      </Box>

                      <Stack direction="row" spacing={0.5} sx={{ alignItems: 'center', flexShrink: 0 }}>
                        <Switch
                          size="small"
                          checked={feed.isActive}
                          onChange={() => void toggleFeedActive(feed)}
                        />
                        <Tooltip title={t('youtubeRss.checkNow')}>
                          <span>
                            <IconButton
                              size="small"
                              disabled={isChecking}
                              onClick={() => void handleCheckFeed(feed.id, false)}
                            >
                              {isChecking ? (
                                <CircularProgress size={16} />
                              ) : (
                                <RefreshIcon fontSize="small" />
                              )}
                            </IconButton>
                          </span>
                        </Tooltip>
                        <Tooltip title={t('youtubeRss.testLatestDraft')}>
                          <span>
                            <IconButton
                              size="small"
                              disabled={isChecking}
                              onClick={() => void handleCheckFeed(feed.id, true)}
                            >
                              <ScienceOutlinedIcon fontSize="small" />
                            </IconButton>
                          </span>
                        </Tooltip>
                        <IconButton size="small" onClick={() => openEditFeed(feed)}>
                          <EditOutlinedIcon fontSize="small" />
                        </IconButton>
                        <IconButton
                          size="small"
                          color="error"
                          onClick={() => setDeleteFeedId(feed.id)}
                        >
                          <DeleteOutlineIcon fontSize="small" />
                        </IconButton>
                      </Stack>
                    </Stack>
                  </CardContent>
                </Card>
              );
            })
          )}
        </Stack>
      )}

      {/* Add / Edit Channel Dialog */}
      <Dialog
        open={feedDialogOpen}
        onClose={() => setFeedDialogOpen(false)}
        maxWidth="sm"
        fullWidth
      >
        <DialogTitle>
          {editingFeedId ? t('youtubeRss.editChannel') : t('youtubeRss.addChannel')}
        </DialogTitle>
        <DialogContent dividers>
          <Stack spacing={2}>
            <TextField
              size="small"
              label={t('youtubeRss.channelInputLabel')}
              placeholder="https://www.youtube.com/@kanal veya UC..."
              value={feedForm.channelInput}
              disabled={Boolean(editingFeedId)}
              onChange={(e) => setFeedForm((f) => ({ ...f, channelInput: e.target.value }))}
              helperText={t('youtubeRss.channelInputHelp')}
              fullWidth
            />

            <TextField
              size="small"
              label={t('youtubeRss.channelTitleLabel')}
              value={feedForm.channelTitle}
              onChange={(e) => setFeedForm((f) => ({ ...f, channelTitle: e.target.value }))}
              helperText={t('youtubeRss.channelTitleHelp')}
              fullWidth
            />

            <ConnectionSelect
              botId={botId}
              label={t('youtubeRss.notifyChatLabel')}
              value={feedForm.notifyChatId}
              onChange={(val) => setFeedForm((f) => ({ ...f, notifyChatId: val }))}
              helperText={t('youtubeRss.notifyChatHelp')}
            />

            <ConnectionMultiSelect
              botId={botId}
              label={t('youtubeRss.targetChatsLabel')}
              value={feedForm.targetChatIds}
              onChange={(vals) => setFeedForm((f) => ({ ...f, targetChatIds: vals }))}
              helperText={t('youtubeRss.targetChatsHelp')}
            />

            <Box>
              <TextField
                size="small"
                type="number"
                label={t('youtubeRss.intervalLabel')}
                value={feedForm.checkIntervalMinutes}
                slotProps={{ htmlInput: { min: 5, max: 1440 } }}
                onChange={(e) =>
                  setFeedForm((f) => ({
                    ...f,
                    checkIntervalMinutes: Number(e.target.value) || 30,
                  }))
                }
                fullWidth
              />
              <Stack direction="row" spacing={0.75} useFlexGap sx={{ mt: 1, flexWrap: 'wrap' }}>
                {INTERVAL_PRESETS.map((mins) => (
                  <Chip
                    key={mins}
                    size="small"
                    label={`${mins}m`}
                    variant={feedForm.checkIntervalMinutes === mins ? 'filled' : 'outlined'}
                    color={feedForm.checkIntervalMinutes === mins ? 'primary' : 'default'}
                    onClick={() => setFeedForm((f) => ({ ...f, checkIntervalMinutes: mins }))}
                  />
                ))}
              </Stack>
            </Box>

            <Box>
              <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5}>
                <TextField
                  size="small"
                  type="time"
                  label={t('youtubeRss.activeFromLabel')}
                  value={feedForm.activeFrom}
                  slotProps={{ inputLabel: { shrink: true } }}
                  onChange={(e) => setFeedForm((f) => ({ ...f, activeFrom: e.target.value }))}
                  fullWidth
                />
                <TextField
                  size="small"
                  type="time"
                  label={t('youtubeRss.activeToLabel')}
                  value={feedForm.activeTo}
                  slotProps={{ inputLabel: { shrink: true } }}
                  onChange={(e) => setFeedForm((f) => ({ ...f, activeTo: e.target.value }))}
                  fullWidth
                />
                <TextField
                  size="small"
                  label={t('youtubeRss.timezoneLabel')}
                  value={feedForm.timezone}
                  onChange={(e) => setFeedForm((f) => ({ ...f, timezone: e.target.value }))}
                  fullWidth
                />
              </Stack>
              <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 0.75 }}>
                {t('youtubeRss.activeWindowHelp')}
              </Typography>
            </Box>

            <Box>
              <TelegramRichTextField
                minRows={4}
                label={t('youtubeRss.templateLabel')}
                value={feedForm.template}
                onChange={(nextValue) => setFeedForm((f) => ({ ...f, template: nextValue }))}
                fullWidth
              />
              <Stack direction="row" spacing={0.75} useFlexGap sx={{ mt: 1, flexWrap: 'wrap' }}>
                {TEMPLATE_TOKENS.map((tok) => (
                  <Chip
                    key={tok}
                    size="small"
                    variant="outlined"
                    label={tok}
                    onClick={() =>
                      setFeedForm((f) => ({
                        ...f,
                        template: `${f.template}${f.template.endsWith(' ') || !f.template ? '' : ' '}${tok}`,
                      }))
                    }
                  />
                ))}
              </Stack>
            </Box>

            <VisualButtonBuilder
              allowWebApp={false}
              value={feedForm.buttonsJson}
              onChange={(buttonsJson) => setFeedForm((f) => ({ ...f, buttonsJson }))}
              label={t('youtubeRss.ctaButtonsLabel')}
              helperText={t('youtubeRss.ctaButtonsFeedHelp')}
            />

            <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5}>
              <TextField
                select
                size="small"
                label={t('youtubeRss.publishModeLabel')}
                value={feedForm.publishMode}
                onChange={(e) =>
                  setFeedForm((f) => ({
                    ...f,
                    publishMode: e.target.value as 'thumbnail' | 'video',
                  }))
                }
                fullWidth
              >
                <MenuItem value="thumbnail">{t('youtubeRss.modeThumbnail')}</MenuItem>
                <MenuItem value="video">{t('youtubeRss.modeVideo')}</MenuItem>
              </TextField>
              {feedForm.publishMode === 'video' && (
                <TextField
                  select
                  size="small"
                  label={t('youtubeRss.videoQualityLabel')}
                  value={feedForm.videoQuality}
                  onChange={(e) =>
                    setFeedForm((f) => ({
                      ...f,
                      videoQuality: e.target.value as '360' | '480' | '720' | '1080',
                    }))
                  }
                  fullWidth
                >
                  <MenuItem value="360">360p</MenuItem>
                  <MenuItem value="480">480p</MenuItem>
                  <MenuItem value="720">720p</MenuItem>
                  <MenuItem value="1080">1080p</MenuItem>
                </TextField>
              )}
            </Stack>

            <Box
              sx={{
                display: 'grid',
                gridTemplateColumns: { xs: '1fr', sm: '1fr 1fr' },
                gap: 0.5,
              }}
            >
              <FormControlLabel
                sx={{ m: 0 }}
                control={
                  <Switch
                    size="small"
                    checked={feedForm.includeThumbnail}
                    onChange={(e) =>
                      setFeedForm((f) => ({ ...f, includeThumbnail: e.target.checked }))
                    }
                  />
                }
                label={t('youtubeRss.includeThumbnail')}
              />
              <Typography
                variant="caption"
                color="text.secondary"
                sx={{ gridColumn: { sm: '1 / -1' }, mt: -0.25, mb: 0.5 }}
              >
                {t('youtubeRss.includeThumbnailHelp')}
              </Typography>
              <FormControlLabel
                sx={{ m: 0 }}
                control={
                  <Switch
                    size="small"
                    checked={feedForm.skipShorts}
                    onChange={(e) => setFeedForm((f) => ({ ...f, skipShorts: e.target.checked }))}
                  />
                }
                label={t('youtubeRss.skipShorts')}
              />
              <FormControlLabel
                sx={{ m: 0 }}
                control={
                  <Switch
                    size="small"
                    checked={feedForm.isActive}
                    onChange={(e) => setFeedForm((f) => ({ ...f, isActive: e.target.checked }))}
                  />
                }
                label={t('youtubeRss.isActive')}
              />
              {!editingFeedId && (
                <FormControlLabel
                  sx={{ m: 0, gridColumn: { sm: '1 / -1' } }}
                  control={
                    <Switch
                      size="small"
                      checked={feedForm.createLatestDraft}
                      onChange={(e) =>
                        setFeedForm((f) => ({ ...f, createLatestDraft: e.target.checked }))
                      }
                    />
                  }
                  label={t('youtubeRss.createLatestDraft')}
                />
              )}
            </Box>
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setFeedDialogOpen(false)}>{t('actions.cancel')}</Button>
          <Button
            variant="contained"
            disabled={savingFeed || (!editingFeedId && !feedForm.channelInput.trim())}
            onClick={() => void saveFeed()}
          >
            {savingFeed ? <CircularProgress size={18} /> : t('actions.save')}
          </Button>
        </DialogActions>
      </Dialog>

      {/* Edit Draft Dialog */}
      <Dialog
        open={Boolean(editingDraft)}
        onClose={() => setEditingDraft(null)}
        maxWidth="sm"
        fullWidth
      >
        <DialogTitle>{t('youtubeRss.editDraft')}</DialogTitle>
        <DialogContent dividers>
          <Stack spacing={2}>
            <TelegramRichTextField
              minRows={5}
              label={t('youtubeRss.draftTextLabel')}
              value={draftTextEdit}
              onChange={setDraftTextEdit}
              fullWidth
            />
            <VisualButtonBuilder
              allowWebApp={false}
              value={draftButtonsEdit}
              onChange={setDraftButtonsEdit}
              label={t('youtubeRss.ctaButtonsLabel')}
              helperText={t('youtubeRss.ctaButtonsDraftHelp')}
            />
            <ConnectionMultiSelect
              botId={botId}
              label={t('youtubeRss.targetChatsLabel')}
              value={draftTargetsEdit}
              onChange={setDraftTargetsEdit}
            />
            <FormControlLabel
              sx={{ m: 0 }}
              control={
                <Switch
                  size="small"
                  checked={draftThumbEdit}
                  onChange={(e) => setDraftThumbEdit(e.target.checked)}
                />
              }
              label={t('youtubeRss.includeThumbnail')}
            />
            <Typography variant="caption" color="text.secondary" sx={{ mt: -1 }}>
              {t('youtubeRss.includeThumbnailHelp')}
            </Typography>
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setEditingDraft(null)}>{t('actions.cancel')}</Button>
          <Button variant="contained" disabled={savingDraft} onClick={() => void saveDraftEdit()}>
            {t('actions.save')}
          </Button>
        </DialogActions>
      </Dialog>

      {/* Schedule Draft Dialog */}
      <Dialog
        open={Boolean(schedulingDraft)}
        onClose={() => setSchedulingDraft(null)}
        maxWidth="xs"
        fullWidth
      >
        <DialogTitle>{t('youtubeRss.scheduleDialogTitle')}</DialogTitle>
        <DialogContent dividers>
          <TextField
            size="small"
            type="datetime-local"
            label={t('youtubeRss.scheduleAtLabel')}
            value={scheduleAt}
            slotProps={{ inputLabel: { shrink: true } }}
            onChange={(e) => setScheduleAt(e.target.value)}
            fullWidth
          />
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setSchedulingDraft(null)}>{t('actions.cancel')}</Button>
          <Button
            variant="contained"
            disabled={!scheduleAt}
            onClick={() => void handleConfirmSchedule()}
          >
            {t('youtubeRss.schedule')}
          </Button>
        </DialogActions>
      </Dialog>

      <ConfirmDialog
        open={deleteFeedId !== null}
        title={t('youtubeRss.deleteChannelTitle')}
        message={t('youtubeRss.deleteChannelConfirm')}
        onCancel={() => setDeleteFeedId(null)}
        onConfirm={() => void confirmDeleteFeed()}
      />

      <ConfirmDialog
        open={deleteDraftId !== null}
        title={t('youtubeRss.deleteDraftTitle')}
        message={t('youtubeRss.deleteDraftConfirm')}
        onCancel={() => setDeleteDraftId(null)}
        onConfirm={() => void confirmDeleteDraft()}
      />
    </Box>
  );
}
