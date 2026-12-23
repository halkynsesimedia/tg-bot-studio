import { replyPath } from '../registry/featureNavigation';
import { RuntimeSettings } from './dashboard/RuntimeSettings';
import { BotMetrics } from './dashboard/BotMetrics';
import { useStudioForm, useFormField, z } from '../hooks/useStudioForm';
import { ScreenGuide } from '../components/ModuleGuide';
import React, { useEffect, useState, useRef, useMemo } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import {
  Alert,
  Box,
  Button,
  Card,
  CardActionArea,
  Chip,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Divider,
  Grid,
  IconButton,
  Link,
  ListItemIcon,
  ListItemText,
  Menu,
  MenuItem,
  Stack,
  Switch,
  TextField,
  Tooltip,
  Typography,
} from '@mui/material';
import HealthAndSafetyIcon from '@mui/icons-material/HealthAndSafety';
import AutoFixHighIcon from '@mui/icons-material/AutoFixHigh';
import ContentCopyIcon from '@mui/icons-material/ContentCopy';
import FileDownloadIcon from '@mui/icons-material/FileDownload';
import FileUploadIcon from '@mui/icons-material/FileUpload';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutlined';
import BookmarkAddIcon from '@mui/icons-material/BookmarkAdd';
import DashboardCustomizeIcon from '@mui/icons-material/DashboardCustomize';
import SmartToyIcon from '@mui/icons-material/SmartToy';
import OpenInNewIcon from '@mui/icons-material/OpenInNew';
import MoreVertIcon from '@mui/icons-material/MoreVert';
import AccessTimeIcon from '@mui/icons-material/AccessTime';
import ArrowBackIcon from '@mui/icons-material/ArrowBack';
import ArrowForwardIcon from '@mui/icons-material/ArrowForward';

import RocketLaunchOutlinedIcon from '@mui/icons-material/RocketLaunchOutlined';
import AccountTreeIcon from '@mui/icons-material/AccountTree';
import CampaignIcon from '@mui/icons-material/Campaign';
import GroupsIcon from '@mui/icons-material/Groups';
import SupportAgentIcon from '@mui/icons-material/SupportAgent';
import TuneIcon from '@mui/icons-material/Tune';
import SecurityIcon from '@mui/icons-material/Security';
import LogoutIcon from '@mui/icons-material/Logout';
import { useTranslation } from 'react-i18next';
import { BotPortrait } from '../components/BotPortrait';
import { command, read } from '../services/query';
import UploadStatus from '../components/UploadStatus';
import { useFileImport } from '../hooks/useFileImport';
import { useResource } from '../services/query';
import { useBots } from '../context/BotContext';
import { useSnackbar } from '../context/SnackbarContext';

import PageHeader from '../components/ui/PageHeader';
import { LoadingState } from '../components/ui/Feedback';
import BotDiagnosticsDialog from '../components/BotDiagnosticsDialog';
import BotPresetsDialog from '../components/BotPresetsDialog';
import ConfirmDialog from '../components/ui/ConfirmDialog';
import AnalyticsCard from '../components/AnalyticsCard';

import TemplateGalleryDialog, { SaveTemplateDialog } from '../components/TemplateGalleryDialog';

import { useLocalizedModules } from '../registry/localize';
import { moduleIcon } from '../components/ModuleIcons';
import { openSimulatorWith } from '../utils/simulatorBus';
import { localizedErrorMessage } from '../utils/errors';

const cloneNameSchema = z.object({ cloneName: z.string(), cloneToken: z.string() });
const timezoneSchema = z.object({ timezone: z.string() });

/** Curated IANA zones offered for bot-level scheduling. */
/**
 * Contextual bot dashboard: key audience and runtime metrics for the active
 * bot plus diagnostics, cloning, import/export, and starter presets.
 */
export default function BotDashboardPage(): React.ReactElement {
  const { t } = useTranslation();
  const { botId } = useParams<{ botId: string }>();
  const navigate = useNavigate();
  const localizedModules = useLocalizedModules();
  const { bots, activeBot, refresh, loading: botsLoading, error: botsError } = useBots();
  const { showSuccess, showError } = useSnackbar();

  const [diagnosticsOpen, setDiagnosticsOpen] = useState(false);
  const [presetsOpen, setPresetsOpen] = useState(false);
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false);
  const [cloudLogoutConfirmOpen, setCloudLogoutConfirmOpen] = useState(false);
  const [galleryOpen, setGalleryOpen] = useState(false);
  const [saveTemplateOpen, setSaveTemplateOpen] = useState(false);
  const [menuAnchorEl, setMenuAnchorEl] = useState<null | HTMLElement>(null);

  // Clone dialog state
  const [cloneOpen, setCloneOpen] = useState(false);
  const cloneNameFormState = useStudioForm(
    () => ({ cloneName: '', cloneToken: '' }),
    cloneNameSchema,
  );
  const [cloneName, setCloneName] = useFormField(cloneNameFormState, 'cloneName');
  const [cloneToken, setCloneToken] = useFormField(cloneNameFormState, 'cloneToken');
  const [cloneBusy, setCloneBusy] = useState(false);

  // Bot operational settings (IANA timezone for scheduled jobs)
  const timezoneFormState = useStudioForm(() => ({ timezone: 'UTC' as string }), timezoneSchema);
  const [timezone, setTimezone] = useFormField(timezoneFormState, 'timezone');

  // File import ref
  const configImport = useFileImport();
  const importFileRef = useRef<HTMLInputElement | null>(null);

  const bot = bots.find((entry) => entry.id === botId) ?? activeBot;

  const {
    data: securityPosture,
    error: securityError,
    reload: reloadSecurity,
  } = useResource<{
    isDefaultMasterKey: boolean;
    isDefaultJwtSecret: boolean;
  }>('/api/auth/security-status');

  const botIdNumber = bot?.id;
  const { data: botSettings } = useResource<{
    timezone: string;
    allowedGroupId?: string;
    localApi?: boolean;
  }>(botIdNumber ? `/api/bots/${botIdNumber}/settings` : null);

  const { data: moduleStates } = useResource<
    Array<{ key: string; name: string; isEnabled: boolean }>
  >(botIdNumber ? `/api/bots/${botIdNumber}/modules` : null);

  const { data: attention, loading: loadingAttention } = useResource<{
    telegramId: number;
    senderName: string | null;
    awaiting: boolean;
  }>(botIdNumber ? `/api/bots/${botIdNumber}/support/attention` : null);
  const { data: deliveries, loading: loadingDeliveries } = useResource<
    { id: string; status: string; failed_count: number; unconfirmedCount: number }[]
  >(botIdNumber ? `/api/bots/${botIdNumber}/broadcasts` : null);
  const supportRequest = !loadingAttention && attention;
  const failedDelivery =
    !loadingDeliveries &&
    deliveries?.find(
      (row) =>
        row.unconfirmedCount > 0 ||
        row.failed_count > 0 ||
        row.status === 'failed' ||
        row.status === 'interrupted',
    );
  const enabledModules = useMemo(
    () => (moduleStates ?? []).filter((m) => m.isEnabled),
    [moduleStates],
  );

  useEffect(() => {
    if (botSettings) setTimezone(botSettings.timezone || 'UTC');
  }, [setTimezone, botSettings]);

  /**
   * Persists the bot time zone used by scheduled jobs (leaderboards etc.).
   * @param {string} zone - IANA zone name.
   * @returns {void}
   */
  function handleTimezoneChange(zone: string): void {
    if (!currentBot) return;
    setTimezone(zone);
    command(`/api/bots/${currentBot.id}/settings`, {
      method: 'PATCH',
      body: JSON.stringify({ timezone: zone }),
    })
      .then(() => showSuccess(t('bots.timezoneSaved')))
      .catch((err: Error) => showError(localizedErrorMessage(err)));
  }

  if (!bot) {
    return (
      <Box>
        <PageHeader title={t('nav.botDashboard')} />
        {botsLoading ? (
          <LoadingState label={t('common.loading')} />
        ) : botsError ? (
          <Alert
            severity="error"
            action={
              <Button color="inherit" size="small" onClick={refresh}>
                {t('actions.refresh')}
              </Button>
            }
          >
            {botsError}
          </Alert>
        ) : (
          <Alert
            severity="info"
            action={<Button onClick={() => navigate('/')}>{t('nav.allBots')}</Button>}
          >
            {t('ux.botMissing')}
          </Alert>
        )}
      </Box>
    );
  }
  const currentBot = bot;
  const totalModules = moduleStates?.length;

  const isInsecureUrl =
    typeof window !== 'undefined' &&
    window.location.protocol === 'http:' &&
    window.location.hostname !== 'localhost' &&
    window.location.hostname !== '127.0.0.1';

  const securityAlerts = [
    isInsecureUrl
      ? { id: 'insecure', severity: 'warning' as const, message: t('bots.insecureHttp') }
      : null,
    securityPosture?.isDefaultMasterKey
      ? { id: 'key', severity: 'error' as const, message: t('bots.defaultKeyWarning') }
      : null,
    securityPosture?.isDefaultJwtSecret
      ? { id: 'jwt', severity: 'warning' as const, message: t('bots.defaultJwtWarning') }
      : null,
    securityError
      ? { id: 'err', severity: 'warning' as const, message: securityError, onRetry: reloadSecurity }
      : null,
  ].filter(Boolean) as Array<{
    id: string;
    severity: 'warning' | 'error';
    message: string;
    onRetry?: () => void;
  }>;

  function toggleActive(active: boolean): void {
    void command(`/api/bots/${currentBot.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ isActive: active }),
    })
      .then(() => {
        showSuccess(active ? t('bots.activated') : t('bots.paused'));
        refresh();
      })
      .catch((err: Error) => showError(localizedErrorMessage(err)));
  }

  function handleDeleteBot(): void {
    command(`/api/bots/${currentBot.id}`, { method: 'DELETE' })
      .then(() => {
        showSuccess(t('bots.deleted', { name: currentBot.name }));
        setDeleteConfirmOpen(false);
        refresh();
        navigate('/');
      })
      .catch((err: Error) => showError(localizedErrorMessage(err)));
  }

  function handleOpenClone(): void {
    setCloneName(`${currentBot.name} (Clone)`);
    setCloneToken('');
    setCloneOpen(true);
  }

  function handleCloneSubmit(): void {
    if (!cloneToken.trim()) return;
    setCloneBusy(true);
    command(`/api/bots/${currentBot.id}/clone`, {
      method: 'POST',
      body: JSON.stringify({ name: cloneName, token: cloneToken.trim() }),
    })
      .then((created: any) => {
        showSuccess(t('bots.cloned', { name: created.name }));
        setCloneOpen(false);
        refresh();
        if (created.id) navigate(`/bots/${created.id}`);
      })
      .catch((err: Error) => showError(localizedErrorMessage(err)))
      .finally(() => setCloneBusy(false));
  }

  function handleExportConfig(): void {
    read(`/api/bots/${currentBot.id}/export`)
      .then((data: any) => {
        const jsonStr = JSON.stringify(data, null, 2);
        const blob = new Blob([jsonStr], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `bot_${currentBot.id}_config.json`;
        a.click();
        URL.revokeObjectURL(url);
        showSuccess(t('bots.exported'));
      })
      .catch((err: Error) => showError(localizedErrorMessage(err)));
  }

  function handleImportFile(event: React.ChangeEvent<HTMLInputElement>): void {
    const file = event.target.files?.[0];
    if (!file) return;
    void configImport
      .importFile<{ importedModules: number }>(file, `/api/bots/${currentBot.id}/import`)
      .then((result) => {
        if (!result) return;
        showSuccess(t('bots.imported', { count: result.importedModules }));
        refresh();
      })
      .catch((error: Error) => showError(localizedErrorMessage(error)));
    event.target.value = '';
  }

  const firstRule = localStorage.getItem('studio-first-rule-' + currentBot.id);
  const resumeReply =
    firstRule && !localStorage.getItem('studio-first-reply-tested-' + currentBot.id);

  const quickShortcuts = [
    {
      key: 'flows',
      title: localizedModules.find((m) => m.key === 'flows')?.name ?? 'Flow Builder',
      description:
        localizedModules.find((m) => m.key === 'flows')?.description ??
        'Interactive conversations & journey automations',
      icon: AccountTreeIcon,
      path: `/bots/${currentBot.id}/m/flows`,
    },
    {
      key: 'broadcast',
      title: localizedModules.find((m) => m.key === 'broadcast')?.name ?? 'Broadcast',
      description:
        localizedModules.find((m) => m.key === 'broadcast')?.description ??
        'Targeted audience announcements and campaigns',
      icon: CampaignIcon,
      path: `/bots/${currentBot.id}/m/broadcast`,
    },
    {
      key: 'crm',
      title: localizedModules.find((m) => m.key === 'crm')?.name ?? 'Users & CRM',
      description:
        localizedModules.find((m) => m.key === 'crm')?.description ??
        'Subscriber directory, tags, activity & notes',
      icon: GroupsIcon,
      path: `/bots/${currentBot.id}/m/crm`,
    },
    {
      key: 'mini-apps',
      title: t('nav.miniApps'),
      description: t('modules.mini-apps.description'),
      icon: RocketLaunchOutlinedIcon,
      path: `/bots/${currentBot.id}/mini-apps`,
    },
    {
      key: 'support',
      title: localizedModules.find((m) => m.key === 'support')?.name ?? 'Support Desk',
      description:
        localizedModules.find((m) => m.key === 'support')?.description ??
        'Customer helpdesk, agent tickets and live inbox',
      icon: SupportAgentIcon,
      path: `/bots/${currentBot.id}/m/support`,
    },
    {
      key: 'modules',
      title: t('nav.modules'),
      description: t('bots.modulesHint'),
      icon: TuneIcon,
      path: `/bots/${currentBot.id}/modules`,
    },
  ];

  return (
    <Box sx={{ pb: 6 }}>
      {/* Breadcrumb Navigation */}
      <Stack direction="row" spacing={1} sx={{ alignItems: 'center', mb: 0.75 }}>
        <Link
          component="button"
          type="button"
          variant="body2"
          onClick={() => navigate('/')}
          sx={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: 0.5,
            color: 'text.secondary',
            textDecoration: 'none',
            fontWeight: 500,
            '&:hover': { color: 'text.primary' },
          }}
        >
          <ArrowBackIcon sx={{ fontSize: 16 }} />
          {t('nav.overview')}
        </Link>
        <Typography variant="body2" sx={{ color: 'text.disabled' }}>
          /
        </Typography>
        <Typography variant="body2" sx={{ color: 'text.primary', fontWeight: 600 }}>
          {bot.name}
        </Typography>
      </Stack>

      <ScreenGuide topic="dashboard" name={t('nav.botDashboard')} />
      {/* Unified Security Alerts */}
      {securityAlerts.length > 0 && (
        <Stack spacing={1} sx={{ mb: 3 }}>
          {securityAlerts.map((alert) => (
            <Alert
              key={alert.id}
              severity={alert.severity}
              icon={alert.severity === 'error' ? undefined : <SecurityIcon fontSize="inherit" />}
              sx={{ borderRadius: 2 }}
              action={
                alert.onRetry ? (
                  <Button color="inherit" size="small" onClick={alert.onRetry}>
                    {t('actions.refresh')}
                  </Button>
                ) : (
                  <Button color="inherit" size="small" onClick={() => navigate('/security')}>
                    {t('nav.security')}
                  </Button>
                )
              }
            >
              {alert.message}
            </Alert>
          ))}
        </Stack>
      )}

      {/* Bot Identity Hero Card */}
      <Card
        sx={{
          p: { xs: 2.5, md: 3 },
          mb: 3,
        }}
      >
        <Stack
          direction={{ xs: 'column', lg: 'row' }}
          spacing={3}
          sx={{
            justifyContent: 'space-between',
            alignItems: { xs: 'stretch', lg: 'center' },
          }}
        >
          {/* Bot Profile */}
          <Stack direction="row" spacing={2.5} sx={{ alignItems: 'center', minWidth: 0 }}>
            <Box sx={{ position: 'relative', flexShrink: 0 }}>
              <BotPortrait
                botId={currentBot.id}
                sx={{
                  width: { xs: 56, sm: 64 },
                  height: { xs: 56, sm: 64 },
                  borderRadius: 1.5,
                  bgcolor: 'action.selected',
                  color: 'primary.main',
                }}
              >
                <SmartToyIcon sx={{ fontSize: { xs: 32, sm: 38 } }} />
              </BotPortrait>
              <Box
                sx={{
                  position: 'absolute',
                  bottom: -2,
                  right: -2,
                  width: 14,
                  height: 14,
                  borderRadius: '50%',
                  bgcolor: bot.is_active === 1 ? 'success.main' : 'text.disabled',
                  border: '2.5px solid',
                  borderColor: 'background.paper',
                }}
              />
            </Box>

            <Box sx={{ minWidth: 0 }}>
              <Stack direction="row" sx={{ alignItems: 'center', flexWrap: 'wrap', gap: 1 }}>
                <Typography variant="h5" component="h1">
                  {bot.name}
                </Typography>

                <Chip
                  size="small"
                  icon={
                    <Box
                      sx={{
                        width: 6,
                        height: 6,
                        borderRadius: '50%',
                        bgcolor: bot.is_active === 1 ? 'success.main' : 'text.disabled',
                      }}
                    />
                  }
                  label={bot.is_active === 1 ? t('status.active') : t('status.paused')}
                  color={bot.is_active === 1 ? 'success' : 'default'}
                />

                <Tooltip title={bot.is_active === 1 ? t('features.pause') : t('features.resume')}>
                  <Switch
                    size="small"
                    checked={bot.is_active === 1}
                    onChange={(e) => toggleActive(e.target.checked)}
                    slotProps={{
                      input: { 'aria-label': `${t('status.active')} ${bot.name}` },
                    }}
                  />
                </Tooltip>
              </Stack>

              <Stack
                direction="row"
                sx={{
                  alignItems: 'center',
                  mt: 1,
                  flexWrap: 'wrap',
                  gap: 1,
                }}
              >
                {bot.username ? (
                  <Link
                    href={`https://t.me/${bot.username}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    sx={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 0.5,
                      fontWeight: 600,
                      fontSize: '0.85rem',
                      color: 'primary.main',
                      textDecoration: 'none',
                      '&:hover': { textDecoration: 'underline' },
                    }}
                  >
                    @{bot.username}
                    <OpenInNewIcon sx={{ fontSize: 13 }} />
                  </Link>
                ) : (
                  <Typography variant="caption" sx={{ color: 'text.secondary', fontWeight: 600 }}>
                    ID: #{bot.id}
                  </Typography>
                )}

                <Chip
                  size="small"
                  variant="outlined"
                  label={`ID #${bot.id}`}
                  sx={{ height: 22, fontSize: '0.7rem', fontWeight: 500 }}
                />

                <Chip
                  size="small"
                  variant="outlined"
                  icon={<AccessTimeIcon />}
                  label={timezone}
                  sx={{ height: 22, fontSize: '0.7rem', fontWeight: 500 }}
                />
              </Stack>
            </Box>
          </Stack>

          {/* Action Toolbar */}
          <Stack
            direction="row"
            sx={{
              alignItems: 'center',
              flexWrap: 'wrap',
              gap: 1,
              justifyContent: { xs: 'flex-start', lg: 'flex-end' },
              maxWidth: { lg: '48%' },
              pt: { xs: 1, md: 0 },
            }}
          >
            <Button
              variant="outlined"
              size="medium"
              startIcon={<HealthAndSafetyIcon />}
              onClick={() => setDiagnosticsOpen(true)}
            >
              {t('nav.diagnostics')}
            </Button>

            <Button
              variant="contained"
              size="medium"
              startIcon={<AutoFixHighIcon />}
              onClick={() => setPresetsOpen(true)}
            >
              {t('actions.applyPreset')}
            </Button>

            <Tooltip title={t('simulator.title')}>
              <Button
                variant="outlined"
                size="medium"
                startIcon={<SmartToyIcon />}
                onClick={() => openSimulatorWith('/start')}
              >
                {t('simulator.title')}
              </Button>
            </Tooltip>

            <IconButton
              aria-label={t('bots.moreActions')}
              aria-controls="bot-actions-menu"
              aria-haspopup="true"
              onClick={(e) => setMenuAnchorEl(e.currentTarget)}
              sx={{
                border: '1px solid',
                borderColor: 'divider',
                p: 1,
              }}
            >
              <MoreVertIcon fontSize="small" />
            </IconButton>

            {/* Overflow Dropdown Menu */}
            <Menu
              id="bot-actions-menu"
              anchorEl={menuAnchorEl}
              open={Boolean(menuAnchorEl)}
              onClose={() => setMenuAnchorEl(null)}
              anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }}
              transformOrigin={{ vertical: 'top', horizontal: 'right' }}
              slotProps={{ paper: { sx: { minWidth: 230 } } }}
            >
              <MenuItem
                onClick={() => {
                  setMenuAnchorEl(null);
                  setGalleryOpen(true);
                }}
              >
                <ListItemIcon>
                  <DashboardCustomizeIcon fontSize="small" />
                </ListItemIcon>
                <ListItemText>{t('templates.gallery')}</ListItemText>
              </MenuItem>

              <MenuItem
                onClick={() => {
                  setMenuAnchorEl(null);
                  setSaveTemplateOpen(true);
                }}
              >
                <ListItemIcon>
                  <BookmarkAddIcon fontSize="small" />
                </ListItemIcon>
                <ListItemText>{t('templates.save')}</ListItemText>
              </MenuItem>

              <MenuItem
                onClick={() => {
                  setMenuAnchorEl(null);
                  handleOpenClone();
                }}
              >
                <ListItemIcon>
                  <ContentCopyIcon fontSize="small" />
                </ListItemIcon>
                <ListItemText>{t('bots.clone')}</ListItemText>
              </MenuItem>

              <MenuItem
                onClick={() => {
                  setMenuAnchorEl(null);
                  handleExportConfig();
                }}
              >
                <ListItemIcon>
                  <FileDownloadIcon fontSize="small" />
                </ListItemIcon>
                <ListItemText>{t('actions.export')} (JSON)</ListItemText>
              </MenuItem>

              <MenuItem
                onClick={() => {
                  setMenuAnchorEl(null);
                  importFileRef.current?.click();
                }}
              >
                <ListItemIcon>
                  <FileUploadIcon fontSize="small" />
                </ListItemIcon>
                <ListItemText>{t('actions.create', 'İçe Aktar')} (JSON)</ListItemText>
              </MenuItem>

              {botSettings?.localApi && (
                <MenuItem
                  onClick={() => {
                    setMenuAnchorEl(null);
                    setCloudLogoutConfirmOpen(true);
                  }}
                >
                  <ListItemIcon>
                    <LogoutIcon fontSize="small" />
                  </ListItemIcon>
                  <ListItemText>{t('bots.cloudLogoutAction')}</ListItemText>
                </MenuItem>
              )}

              <Divider />

              <MenuItem
                onClick={() => {
                  setMenuAnchorEl(null);
                  setDeleteConfirmOpen(true);
                }}
                sx={{ color: 'error.main' }}
              >
                <ListItemIcon sx={{ color: 'error.main' }}>
                  <DeleteOutlineIcon fontSize="small" />
                </ListItemIcon>
                <ListItemText>{t('actions.delete')}</ListItemText>
              </MenuItem>
            </Menu>

            <input
              type="file"
              ref={importFileRef}
              onChange={handleImportFile}
              disabled={Boolean(configImport.progress)}
              accept=".json"
              style={{ display: 'none' }}
            />
          </Stack>
        </Stack>
      </Card>
      {bot.is_active !== 1 && (
        <Alert
          severity="info"
          sx={{ mb: 2 }}
          action={<Button onClick={() => toggleActive(true)}>{t('features.resume')}</Button>}
        >
          {t('features.pausedReason')}
        </Alert>
      )}
      <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1} sx={{ mb: 2 }}>
        <Button
          variant="contained"
          onClick={() =>
            navigate(
              resumeReply
                ? replyPath(currentBot.id, firstRule)
                : `/bots/${currentBot.id}/m/autoresponder`,
            )
          }
        >
          {t(resumeReply ? 'guide.retest' : 'modules.autoresponder.name')}
        </Button>
        <Button variant="outlined" onClick={() => navigate(`/bots/${currentBot.id}/m/broadcast`)}>
          {t('guide.broadcast')}
        </Button>
        <Button variant="outlined" onClick={() => navigate(`/bots/${currentBot.id}/m/connections`)}>
          {t('guide.group')}
        </Button>
      </Stack>

      {supportRequest && (
        <Button
          sx={{ mb: 1 }}
          onClick={() =>
            navigate(`/bots/${currentBot.id}/m/support?person=${supportRequest.telegramId}`)
          }
        >
          {t(supportRequest.awaiting ? 'features.supportAlert' : 'features.latestSupport')}
          {supportRequest.senderName ? ' · ' + supportRequest.senderName : ''}
        </Button>
      )}
      {failedDelivery && (
        <Button
          sx={{ mb: 1 }}
          onClick={() =>
            navigate(`/bots/${currentBot.id}/m/broadcast#delivery-${failedDelivery.id}`)
          }
        >
          {t('features.deliveryAlert')}
        </Button>
      )}
      {configImport.progress && (
        <Card variant="outlined" sx={{ mb: 2, p: 2 }}>
          <UploadStatus
            progress={configImport.progress}
            processing={configImport.processing}
            onCancel={configImport.processing ? undefined : configImport.cancel}
          />
        </Card>
      )}

      <BotMetrics bot={bot} totalModules={totalModules} />
      {/* Main Workspace (Left 8 cols, Right 4 cols) */}
      <Grid container spacing={3}>
        {/* Left Column: Analytics & Quick Feature Hub */}
        <Grid size={{ xs: 12, md: 8 }}>
          <Box sx={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
            {/* Analytics Card */}
            {(bot.subscribers > 0 || bot.dailyVolume > 0) && (
              <AnalyticsCard botId={currentBot.id} />
            )}

            {/* Quick Access & Feature Hub */}
            <Card sx={{ p: 3 }}>
              <Stack spacing={3}>
                <Stack
                  direction={{ xs: 'column', sm: 'row' }}
                  spacing={1}
                  sx={{
                    justifyContent: 'space-between',
                    alignItems: { xs: 'flex-start', sm: 'center' },
                  }}
                >
                  <Box>
                    <Typography variant="h6" sx={{ fontWeight: 700, letterSpacing: '-0.01em' }}>
                      {t('bots.quickAccess')}
                    </Typography>
                    <Typography variant="body2" sx={{ color: 'text.secondary', mt: 0.25 }}>
                      {t('bots.modulesHint')}
                    </Typography>
                  </Box>

                  <Button
                    size="small"
                    endIcon={<ArrowForwardIcon />}
                    onClick={() => navigate(`/bots/${bot.id}/modules`)}
                    sx={{ fontWeight: 600, flexShrink: 0 }}
                  >
                    {t('bots.viewAllModules')} ({totalModules ?? '…'})
                  </Button>
                </Stack>

                {/* Quick Shortcuts Grid */}
                <Grid container spacing={2}>
                  {quickShortcuts.map((shortcut) => {
                    const IconComponent = shortcut.icon;
                    return (
                      <Grid size={{ xs: 12, sm: 6 }} key={shortcut.key}>
                        <Card
                          variant="outlined"
                          sx={{
                            transition: 'border-color 150ms',
                            '&:hover': { borderColor: 'primary.main' },
                          }}
                        >
                          <CardActionArea onClick={() => navigate(shortcut.path)} sx={{ p: 2 }}>
                            <Stack direction="row" spacing={1.75} sx={{ alignItems: 'flex-start' }}>
                              <Box
                                sx={{
                                  p: 1.25,
                                  borderRadius: 2,
                                  bgcolor: 'action.selected',
                                  color: 'primary.main',
                                  display: 'flex',
                                  alignItems: 'center',
                                  justifyContent: 'center',
                                  flexShrink: 0,
                                }}
                              >
                                <IconComponent fontSize="small" />
                              </Box>
                              <Box sx={{ minWidth: 0 }}>
                                <Typography
                                  variant="subtitle2"
                                  sx={{ fontWeight: 700, lineHeight: 1.3 }}
                                >
                                  {shortcut.title}
                                </Typography>
                                <Typography
                                  variant="caption"
                                  sx={{
                                    color: 'text.secondary',
                                    mt: 0.5,
                                    display: '-webkit-box',
                                    WebkitLineClamp: 2,
                                    WebkitBoxOrient: 'vertical',
                                    overflow: 'hidden',
                                    lineHeight: 1.35,
                                  }}
                                >
                                  {shortcut.description}
                                </Typography>
                              </Box>
                            </Stack>
                          </CardActionArea>
                        </Card>
                      </Grid>
                    );
                  })}
                </Grid>

                <Divider />

                {/* Active Modules Ribbon */}
                <Box>
                  <Stack
                    direction="row"
                    sx={{
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      flexWrap: 'wrap',
                      gap: 0.5,
                      mb: 1.5,
                    }}
                  >
                    <Typography variant="subtitle2" sx={{ fontWeight: 700 }}>
                      {t('bots.enabledModulesTitle')} ({enabledModules.length})
                    </Typography>
                    <Typography variant="caption" sx={{ color: 'text.secondary' }}>
                      {t('modules.enabled', {
                        count: bot.activeModules,
                        total: totalModules ?? '…',
                      })}
                    </Typography>
                  </Stack>

                  {enabledModules.length === 0 ? (
                    <Alert severity="info" variant="outlined" sx={{ borderRadius: 2 }}>
                      {t('bots.noActiveModules')}
                    </Alert>
                  ) : (
                    <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1 }}>
                      {enabledModules.map((m) => {
                        const Icon = moduleIcon(m.key);
                        const localized = localizedModules.find((lm) => lm.key === m.key);
                        const displayName = localized?.name ?? m.name ?? m.key;
                        return (
                          <Chip
                            key={m.key}
                            icon={<Icon />}
                            label={displayName}
                            onClick={() => navigate(`/bots/${bot.id}/m/${m.key}`)}
                            clickable
                            variant="outlined"
                            size="small"
                            sx={{
                              minHeight: 30,
                              height: 'auto',
                              fontSize: '0.8rem',
                              fontWeight: 500,
                              bgcolor: 'action.hover',
                              '& > .MuiChip-label': {
                                whiteSpace: 'normal',
                                overflowWrap: 'anywhere',
                                py: 0.5,
                              },
                              '&:hover, &.Mui-focusVisible': {
                                color: 'primary.main',
                                borderColor: 'primary.main',
                                bgcolor: 'action.selected',
                              },
                            }}
                          />
                        );
                      })}
                    </Box>
                  )}
                </Box>
              </Stack>
            </Card>
          </Box>
        </Grid>

        <RuntimeSettings
          bot={bot}
          timezone={timezone}
          handleTimezoneChange={handleTimezoneChange}
        />
      </Grid>

      {/* Clone Bot Dialog */}
      <Dialog open={cloneOpen} onClose={() => setCloneOpen(false)} maxWidth="sm" fullWidth>
        <DialogTitle>{t('bots.cloneTitle', { name: currentBot.name })}</DialogTitle>
        <DialogContent>
          <Stack spacing={2} sx={{ pt: 1 }}>
            <Typography variant="body2" sx={{ color: 'text.secondary' }}>
              {t('bots.cloneDesc')}
            </Typography>
            <TextField
              label={t('bots.cloneName')}
              value={cloneName}
              onChange={(e) => setCloneName(e.target.value)}
              fullWidth
              size="small"
            />
            <TextField
              label={t('bots.cloneToken')}
              value={cloneToken}
              onChange={(e) => setCloneToken(e.target.value)}
              placeholder="123456789:ABCdefGHIjklMNOpqrsTUVwxyz"
              fullWidth
              size="small"
              required
            />
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setCloneOpen(false)}>{t('actions.cancel')}</Button>
          <Button
            variant="contained"
            disabled={!cloneToken.trim() || cloneBusy}
            onClick={handleCloneSubmit}
          >
            {cloneBusy ? t('bots.cloning') : t('bots.clone')}
          </Button>
        </DialogActions>
      </Dialog>

      {/* Delete Bot Confirmation Dialog */}
      <ConfirmDialog
        open={deleteConfirmOpen}
        title={t('bots.deleteTitle', { name: currentBot.name })}
        message={t('bots.deleteMessage', { name: currentBot.name })}
        onConfirm={handleDeleteBot}
        onCancel={() => setDeleteConfirmOpen(false)}
      />

      {/* Cloud Bot API logOut Confirmation Dialog (Local Bot API migration) */}
      <ConfirmDialog
        open={cloudLogoutConfirmOpen}
        title={t('bots.cloudLogoutTitle', { name: currentBot.name })}
        message={t('bots.cloudLogoutMessage', { name: currentBot.name })}
        onConfirm={async () => {
          setCloudLogoutConfirmOpen(false);
          try {
            const res = await command<{ ok: boolean; description?: string }>(
              `/api/bots/${currentBot.id}/cloud-logout`,
              { method: 'POST' },
            );
            if (res.ok) {
              showSuccess(t('bots.cloudLogoutSuccess', { name: currentBot.name }));
              refresh();
            } else {
              showError(res.description || t('bots.cloudLogoutFailed'));
            }
          } catch (err) {
            showError(localizedErrorMessage(err as Error));
          }
        }}
        onCancel={() => setCloudLogoutConfirmOpen(false)}
      />

      <BotDiagnosticsDialog
        botId={bot.id}
        open={diagnosticsOpen}
        onClose={() => setDiagnosticsOpen(false)}
      />

      <BotPresetsDialog
        botId={bot.id}
        open={presetsOpen}
        onClose={() => setPresetsOpen(false)}
        onSuccess={refresh}
      />

      <TemplateGalleryDialog
        botId={bot.id}
        open={galleryOpen}
        onClose={() => setGalleryOpen(false)}
        onApplied={refresh}
      />

      <SaveTemplateDialog
        botId={bot.id}
        botName={bot.name}
        open={saveTemplateOpen}
        onClose={() => setSaveTemplateOpen(false)}
      />
    </Box>
  );
}
