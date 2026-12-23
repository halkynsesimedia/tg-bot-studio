import { MenuIndicator } from '../pages/notifications/summary';
import { NotificationLink } from '../pages/notifications/NotificationLink';
import { WorkspaceOutlet } from '../components/WorkspaceOutlet';
import { useStudioForm, useFormField, z } from '../hooks/useStudioForm';
import { useResource } from '../services/query';
import {
  sectionFor,
  featureOrder,
  featureSections,
  matchesFeature,
  featurePath,
} from '../registry/featureNavigation';
import React, { useEffect, useMemo, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import {
  Alert,
  BottomNavigation,
  BottomNavigationAction,
  Box,
  Button,
  Chip,
  CircularProgress,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Divider,
  Drawer,
  IconButton,
  InputAdornment,
  List,
  ListItemButton,
  ListItemText,
  ListSubheader,
  MenuItem,
  FormControlLabel,
  Switch,
  Stack,
  TextField,
  Toolbar,
  Typography,
} from '@mui/material';
import { alpha } from '@mui/material/styles';
import DashboardOutlinedIcon from '@mui/icons-material/DashboardOutlined';
import SmartToyOutlinedIcon from '@mui/icons-material/SmartToyOutlined';
import ExtensionOutlinedIcon from '@mui/icons-material/ExtensionOutlined';
import AppsOutlinedIcon from '@mui/icons-material/AppsOutlined';
import SearchOutlinedIcon from '@mui/icons-material/SearchOutlined';
import MenuOutlinedIcon from '@mui/icons-material/MenuOutlined';
import RefreshOutlinedIcon from '@mui/icons-material/RefreshOutlined';
import CloseOutlinedIcon from '@mui/icons-material/CloseOutlined';
import ShieldOutlinedIcon from '@mui/icons-material/ShieldOutlined';
import StarOutlineIcon from '@mui/icons-material/StarBorder';
import StarIcon from '@mui/icons-material/Star';
import TuneOutlinedIcon from '@mui/icons-material/TuneOutlined';
import { useTranslation } from 'react-i18next';
import { useBots } from '../context/BotContext';
import { resourceKey, studioClient, command } from '../services/query';
import { useRegistrationFeature, useLocalizedModules } from '../registry/localize';
import BotSimulatorDrawer from '../components/BotSimulatorDrawer';
import { getOperatorWebApp, telegramSelectionFeedback } from './operator-webapp';

const preferencesSchema = z.object({
  preferences: z.object({ compactMode: z.boolean(), favoriteModules: z.array(z.string()) }),
});
const searchSchema = z.object({ search: z.string() });

interface OperatorPreferences {
  compactMode: boolean;
  favoriteModules: string[];
}

const DEFAULT_PREFERENCES: OperatorPreferences = {
  compactMode: false,
  favoriteModules: [],
};

function canFavoriteModule(key: string): boolean {
  return /^[a-zA-Z0-9][a-zA-Z0-9_.:-]{0,95}$/.test(key);
}

interface LiveModule {
  key: string;
  name: string;
  description: string;
  category: string;
  isEnabled: boolean;
}

function backRoute(pathname: string): string {
  if (/^\/bots\/[^/]+\/m\//.test(pathname)) {
    return pathname.replace(/\/m\/[^/]+$/, '/modules');
  }
  if (/^\/bots\/[^/]+\/(modules|mini-apps|connections)\b/.test(pathname)) {
    return pathname.match(/^\/bots\/[^/]+/)?.[0] ?? '/';
  }
  return '/';
}

/**
 * Telegram-native navigation around the existing Studio route tree.
 * The source of truth remains BotsService and the module states endpoint:
 * no second configuration store, hard-coded module catalog or fake metrics.
 */
export default function TelegramOperatorLayout(): React.ReactElement {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const location = useLocation();
  const { bots, activeBot, loading: botsLoading, error: botsError, refresh } = useBots();
  const localizedModules = useLocalizedModules();
  const registration = useRegistrationFeature();
  const [expandedSection, setExpandedSection] = useState('');

  const [drawerOpen, setDrawerOpen] = useState(false);
  const searchFormState = useStudioForm(() => ({ search: '' }), searchSchema);
  const [search, setSearch] = useFormField(searchFormState, 'search');
  const settingsPath = '/api/operator/preferences';
  const settings = useResource<OperatorPreferences>(settingsPath);
  const preferencesForm = useStudioForm(
    () => ({ preferences: DEFAULT_PREFERENCES }),
    preferencesSchema,
  );
  const [preferences, setPreferences] = useFormField(preferencesForm, 'preferences');
  const [preferencesBusy, setPreferencesBusy] = useState(false);
  const preferencesAvailable = !!settings.data;
  const [saveError, setPreferencesError] = useState<string | null>(null);
  const preferencesError =
    saveError ?? (settings.error ? t('operator.personalSettingsCouldNotLoadUsing') : null);
  const [settingsOpen, setSettingsOpen] = useState(false);

  const botId = activeBot?.id;
  const {
    data: live,
    loading: modulesLoading,
    error: modulesError,
    reload: reloadModules,
  } = useResource<LiveModule[]>(botId ? `/api/bots/${encodeURIComponent(botId)}/modules` : null);
  const liveModules = useMemo(() => live ?? [], [live]);

  useEffect(() => {
    if (settings.data) setPreferences(settings.data);
  }, [settings.data, setPreferences]);
  const savePreferences = async (next: OperatorPreferences): Promise<void> => {
    if (!preferencesAvailable || preferencesBusy) return;
    setPreferencesBusy(true);
    setPreferencesError(null);
    try {
      const updated = await command<OperatorPreferences>('/api/operator/preferences', {
        method: 'PUT',
        body: JSON.stringify(next),
      });
      studioClient.setQueryData(resourceKey(settingsPath), updated);
      setPreferences(updated);
    } catch {
      setPreferencesError(t('operator.couldNotSavePersonalSettings'));
    } finally {
      setPreferencesBusy(false);
    }
  };

  const toggleFavorite = (key: string): void => {
    if (!canFavoriteModule(key) || preferencesBusy || !preferencesAvailable) return;
    const favoriteModules = preferences.favoriteModules.includes(key)
      ? preferences.favoriteModules.filter((item) => item !== key)
      : [...preferences.favoriteModules, key];
    if (favoriteModules.length > 20) {
      setPreferencesError(t('operator.upTo20FavoritesAreSupported'));
      return;
    }
    telegramSelectionFeedback();
    void savePreferences({ ...preferences, favoriteModules });
  };

  useEffect(() => {
    // Keep the signed launch marker in the WebView URL even when the
    // existing Studio pages navigate without carrying query parameters.
    // A WebView reload then reinitializes the Telegram SDK and re-verifies
    // its initData with the server instead of falling back to desktop UI.
    const url = new URL(window.location.href);
    if (url.searchParams.get('tg_admin') !== '1') {
      url.searchParams.set('tg_admin', '1');
      window.history.replaceState(window.history.state, '', url.pathname + url.search + url.hash);
    }
  }, [location.pathname, location.search]);

  useEffect(() => {
    // Keep status and module enablement in sync when the operator returns
    // from another Telegram screen or another administrator changes Studio.
    const refreshVisible = (): void => {
      if (document.visibilityState !== 'visible') return;
      refresh();
      reloadModules();
    };
    const timer = window.setInterval(refreshVisible, 60_000);
    document.addEventListener('visibilitychange', refreshVisible);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', refreshVisible);
    };
  }, [refresh, reloadModules]);
  useEffect(() => {
    const backButton = getOperatorWebApp()?.BackButton;
    if (!backButton) return;
    if (location.pathname === '/') backButton.hide();
    else backButton.show();

    const handleBack = (): void => {
      telegramSelectionFeedback();
      const params = new URLSearchParams(location.search);
      if (location.pathname.endsWith('/m/support') && params.has('person')) {
        params.delete('person');
        navigate({ pathname: location.pathname, search: params.toString() }, { replace: true });
      } else navigate(backRoute(location.pathname));
    };
    backButton.onClick(handleBack);
    return () => backButton.offClick(handleBack);
  }, [location.pathname, location.search, navigate]);

  const moduleMeta = useMemo(
    () => new Map(localizedModules.map((item) => [item.key, item])),
    [localizedModules],
  );
  const nameByKey = useMemo(
    () => new Map(localizedModules.map((item) => [item.key, item.name])),
    [localizedModules],
  );

  const grouped = useMemo(() => {
    const groups = new Map<string, LiveModule[]>();
    for (const module of liveModules) {
      if (!matchesFeature(moduleMeta.get(module.key) ?? module, search)) continue;
      const category = sectionFor(module.key);
      const bucket = groups.get(category) ?? [];
      bucket.push(module);
      groups.set(category, bucket);
    }
    return featureSections
      .filter((key) => groups.has(key))
      .map((key): [string, LiveModule[]] => [
        key,
        groups.get(key)!.sort((a, b) => featureOrder(a.key) - featureOrder(b.key)),
      ]);
  }, [liveModules, search, moduleMeta]);
  const showRegistration = !!botId && matchesFeature(registration, search);

  const favoriteModules = liveModules.filter((module) =>
    preferences.favoriteModules.includes(module.key),
  );

  const current = location.pathname;
  const activeNavigation =
    current === '/'
      ? 'home'
      : current.endsWith('/modules') || /\/m\//.test(current)
        ? 'modules'
        : current.endsWith('/mini-apps')
          ? 'apps'
          : current.startsWith('/bots/')
            ? 'bots'
            : 'more';

  const go = (path: string): void => {
    telegramSelectionFeedback();
    setDrawerOpen(false);
    setSearch('');
    navigate(path);
  };

  const refreshAll = (): void => {
    telegramSelectionFeedback();
    refresh();
    reloadModules();
  };

  const modulePath = (key: string): string =>
    botId ? `/bots/${encodeURIComponent(botId)}/m/${encodeURIComponent(key)}` : '/';

  const title =
    current === '/'
      ? t('operator.overview')
      : current.endsWith('/modules') || /\/m\//.test(current)
        ? t('operator.modules')
        : current.endsWith('/mini-apps')
          ? t('operator.miniApps')
          : current === '/notifications'
            ? t('notifications.title')
            : current === '/security'
              ? t('operator.security')
              : (activeBot?.name ?? t('app.title'));

  return (
    <Box
      className="telegram-operator-shell"
      sx={{
        display: 'flex',
        flexDirection: 'column',
        height: 'var(--tg-viewport-stable-height, 100dvh)',
        minHeight: 320,
        bgcolor: 'background.default',
        color: 'text.primary',
        overflow: 'hidden',
      }}
    >
      <Box
        component="header"
        sx={{ flexShrink: 0, bgcolor: 'background.paper', borderBottom: 1, borderColor: 'divider' }}
      >
        <Toolbar
          disableGutters
          sx={{ minHeight: '56px !important', px: 1.5, display: 'flex', gap: 1 }}
        >
          <Box
            aria-hidden="true"
            sx={{
              display: 'grid',
              placeItems: 'center',
              width: 36,
              height: 36,
              borderRadius: 2,
              bgcolor: (t) => alpha(t.palette.primary.main, 0.12),
              color: 'primary.main',
            }}
          >
            <SmartToyOutlinedIcon />
          </Box>
          <Box sx={{ flex: 1, minWidth: 0 }}>
            <Typography variant="subtitle2" noWrap sx={{ lineHeight: 1.35 }}>
              {title}
            </Typography>
            <Typography variant="caption" color="text.secondary" noWrap sx={{ display: 'block' }}>
              TG Bot Studio · {botsLoading ? '…' : bots.length} {t('operator.bots')}
            </Typography>
          </Box>
          <IconButton aria-label={t('operator.refreshData')} onClick={refreshAll} size="medium">
            <RefreshOutlinedIcon fontSize="small" />
          </IconButton>
          <IconButton
            aria-label={t('operator.personalizeInterface')}
            onClick={() => setSettingsOpen(true)}
          >
            <TuneOutlinedIcon fontSize="small" />
          </IconButton>
          <IconButton
            aria-label={t('operator.searchModulesAndOptions')}
            aria-expanded={drawerOpen}
            onClick={() => {
              telegramSelectionFeedback();
              setDrawerOpen(true);
              reloadModules();
            }}
          >
            <MenuIndicator>
              <MenuOutlinedIcon />
            </MenuIndicator>
          </IconButton>
        </Toolbar>
        {activeBot && (
          <Box sx={{ px: 2, pb: 1.25, display: 'flex', alignItems: 'center', gap: 1, minWidth: 0 }}>
            <Chip
              size="small"
              variant="outlined"
              color={activeBot.status === 'active' ? 'success' : 'default'}
              label={activeBot.status === 'active' ? t('operator.running') : activeBot.status}
              sx={{ height: 24, maxWidth: '50%' }}
            />
            <Typography
              variant="caption"
              color="text.secondary"
              noWrap
              sx={{ flex: 1, textAlign: 'end' }}
            >
              {activeBot.name}
            </Typography>
          </Box>
        )}
      </Box>

      <Box
        component="main"
        id="main-content"
        sx={{
          flex: 1,
          overflowY: 'auto',
          overscrollBehaviorY: 'contain',
          width: '100%',
          px: { xs: 1.5, sm: 2.5 },
          pt: preferences.compactMode ? 1 : 2,
          pb: preferences.compactMode ? 1.5 : 3,
          WebkitOverflowScrolling: 'touch',
        }}
      >
        {botsError && (
          <Alert severity="warning" sx={{ mb: 2 }}>
            {botsError}
          </Alert>
        )}
        <WorkspaceOutlet />
        <BotSimulatorDrawer />
      </Box>

      <Box
        component="nav"
        aria-label={t('operator.mainNavigation')}
        sx={{
          flexShrink: 0,
          bgcolor: 'background.paper',
          borderTop: 1,
          borderColor: 'divider',
          boxShadow: '0 -2px 16px rgba(0,0,0,.04)',
        }}
      >
        <BottomNavigation
          showLabels
          value={activeNavigation}
          sx={{
            height: 64,
            bgcolor: 'transparent',
            '& .MuiBottomNavigationAction-root': { minWidth: 58, maxWidth: 'none', px: 0.5 },
            '& .MuiBottomNavigationAction-label': { fontSize: '0.72rem', mt: 0.25 },
            '& .MuiBottomNavigationAction-label.Mui-selected': { fontSize: '0.72rem' },
          }}
        >
          <BottomNavigationAction
            value="home"
            label={t('operator.home')}
            icon={<DashboardOutlinedIcon />}
            onClick={() => go('/')}
          />
          <BottomNavigationAction
            value="bots"
            label={t('operator.bot')}
            icon={<SmartToyOutlinedIcon />}
            onClick={() => go(botId ? `/bots/${botId}` : '/')}
          />
          <BottomNavigationAction
            value="modules"
            label={t('operator.modules')}
            icon={<ExtensionOutlinedIcon />}
            onClick={() => go(botId ? `/bots/${botId}/modules` : '/')}
          />
          <BottomNavigationAction
            value="apps"
            label={t('operator.miniApps')}
            icon={<AppsOutlinedIcon />}
            onClick={() => go(botId ? `/bots/${botId}/mini-apps` : '/')}
          />
        </BottomNavigation>
      </Box>

      <Drawer
        anchor={'left'}
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        slotProps={{ paper: { sx: { width: 'min(90vw, 380px)', bgcolor: 'background.paper' } } }}
      >
        <Box sx={{ display: 'flex', alignItems: 'center', p: 2, gap: 1 }}>
          <Box sx={{ flex: 1 }}>
            <Typography variant="subtitle1" sx={{ fontWeight: 700 }}>
              {t('operator.quickAccess')}
            </Typography>
            <Typography variant="caption" color="text.secondary">
              {t('operator.liveFromTheStudioEngine')}
            </Typography>
          </Box>
          <IconButton onClick={() => setDrawerOpen(false)} aria-label={t('operator.close')}>
            <CloseOutlinedIcon />
          </IconButton>
        </Box>
        {bots.length > 1 && (
          <Box sx={{ px: 2, pb: 1.5 }}>
            <TextField
              select
              fullWidth
              size="small"
              label={t('operator.selectedBot')}
              value={botId ?? ''}
              onChange={(event) => {
                const id = event.target.value;
                if (!bots.some((bot) => bot.id === id)) return;

                setSearch('');
                go(`/bots/${encodeURIComponent(id)}`);
              }}
            >
              {bots.map((bot) => (
                <MenuItem key={bot.id} value={bot.id}>
                  {bot.name}
                </MenuItem>
              ))}
            </TextField>
          </Box>
        )}
        <Box sx={{ px: 2, pb: 1.5 }}>
          <TextField
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            fullWidth
            size="small"
            placeholder={t('operator.searchModules')}
            label={t('features.searchLabel')}
            slotProps={{
              input: {
                startAdornment: (
                  <InputAdornment position="start">
                    <SearchOutlinedIcon fontSize="small" />
                  </InputAdornment>
                ),
              },
            }}
          />
        </Box>
        <Divider />
        <Box sx={{ overflowY: 'auto', flex: 1 }}>
          {preferencesError && (
            <Alert severity="warning" sx={{ m: 2 }} role="status">
              {preferencesError}
            </Alert>
          )}
          {favoriteModules.length > 0 && !modulesLoading && !modulesError && !search.trim() && (
            <List dense disablePadding aria-label={t('operator.favoriteModules')}>
              <ListSubheader sx={{ bgcolor: 'background.paper', fontWeight: 700 }}>
                {t('operator.favorites')} · {favoriteModules.length}
              </ListSubheader>
              {favoriteModules.map((module) => (
                <ListItemButton key={module.key} onClick={() => go(modulePath(module.key))}>
                  <StarIcon color="warning" fontSize="small" sx={{ mr: 1 }} />
                  <ListItemText primary={nameByKey.get(module.key) ?? module.name} />
                </ListItemButton>
              ))}
              <Divider />
            </List>
          )}
          {showRegistration && (
            <Button sx={{ mx: 2, my: 1 }} onClick={() => go(featurePath(botId!, 'mini-apps'))}>
              {registration.name}
            </Button>
          )}
          {!botId ? (
            <Alert severity="info" sx={{ m: 2 }}>
              {t('operator.createOrSelectABotFirst')}
            </Alert>
          ) : modulesLoading ? (
            <Box sx={{ display: 'flex', justifyContent: 'center', p: 4 }}>
              <CircularProgress size={26} />
            </Box>
          ) : modulesError ? (
            <Alert
              severity="warning"
              sx={{ m: 2 }}
              action={<Button onClick={refreshAll}>{t('operator.retry')}</Button>}
            >
              {modulesError}
            </Alert>
          ) : grouped.length === 0 && !showRegistration ? (
            <Typography color="text.secondary" variant="body2" sx={{ px: 2, py: 3 }}>
              {t('operator.noMatchingModules')}
            </Typography>
          ) : (
            <List dense disablePadding>
              {grouped.map(([category, modules]) => (
                <React.Fragment key={category}>
                  {search.trim() ? (
                    <ListSubheader>{t('features.groups.' + category)}</ListSubheader>
                  ) : (
                    <ListItemButton
                      aria-expanded={category === expandedSection}
                      onClick={() =>
                        setExpandedSection(category === expandedSection ? '' : category)
                      }
                    >
                      <ListItemText primary={t('features.groups.' + category)} />
                      <span aria-hidden="true">{category === expandedSection ? '−' : '+'}</span>
                    </ListItemButton>
                  )}
                  {(search.trim() || category === expandedSection) &&
                    modules.map((module) => (
                      <Box
                        key={module.key}
                        sx={{ display: 'flex', alignItems: 'center', minWidth: 0 }}
                      >
                        <ListItemButton
                          onClick={() => go(modulePath(module.key))}
                          sx={{
                            py: preferences.compactMode ? 0.5 : 1.1,
                            gap: 1,
                            minWidth: 0,
                            flex: 1,
                          }}
                        >
                          <ListItemText
                            disableTypography
                            primary={
                              <Typography variant="body2" noWrap sx={{ fontWeight: 600 }}>
                                {nameByKey.get(module.key) ?? module.name}
                              </Typography>
                            }
                            secondary={
                              <Typography
                                variant="caption"
                                noWrap
                                color="text.secondary"
                                sx={{ display: 'block' }}
                              >
                                {moduleMeta.get(module.key)?.description ?? module.description}
                              </Typography>
                            }
                          />
                          <Chip
                            size="small"
                            color={module.isEnabled ? 'success' : 'default'}
                            variant="outlined"
                            label={module.isEnabled ? t('operator.on') : t('operator.off')}
                            sx={{ fontSize: '0.67rem', height: 22 }}
                          />
                        </ListItemButton>
                        {canFavoriteModule(module.key) && (
                          <IconButton
                            sx={{ mx: 0.5 }}
                            disabled={preferencesBusy || !preferencesAvailable}
                            aria-label={
                              (preferences.favoriteModules.includes(module.key)
                                ? t('operator.removeFavorite')
                                : t('operator.addFavorite')) +
                              ': ' +
                              (nameByKey.get(module.key) ?? module.name)
                            }
                            aria-pressed={preferences.favoriteModules.includes(module.key)}
                            onClick={() => toggleFavorite(module.key)}
                          >
                            {preferences.favoriteModules.includes(module.key) ? (
                              <StarIcon color="warning" fontSize="small" />
                            ) : (
                              <StarOutlineIcon fontSize="small" />
                            )}
                          </IconButton>
                        )}
                      </Box>
                    ))}
                </React.Fragment>
              ))}
            </List>
          )}
        </Box>
        <Divider />
        <List dense sx={{ px: 2, pb: 0 }}>
          <NotificationLink onNavigate={() => setDrawerOpen(false)} />
        </List>
        <Stack direction="row" spacing={1} sx={{ p: 2 }}>
          <Button
            fullWidth
            size="medium"
            variant="outlined"
            startIcon={<ShieldOutlinedIcon />}
            onClick={() => go('/security')}
          >
            {t('operator.security')}
          </Button>
          <Button fullWidth variant="contained" onClick={() => go('/')}>
            {t('operator.allBots')}
          </Button>
        </Stack>
      </Drawer>
      <Dialog
        open={settingsOpen}
        onClose={() => !preferencesBusy && setSettingsOpen(false)}
        fullWidth
        maxWidth="xs"
        aria-labelledby="operator-personalization-title"
      >
        <DialogTitle id="operator-personalization-title">
          {t('operator.optionalPersonalization')}
        </DialogTitle>
        <DialogContent>
          <Stack spacing={2}>
            <Typography variant="body2" color="text.secondary">
              {t('operator.onlyYourViewChangesCapabilitiesAnd')}
            </Typography>
            <FormControlLabel
              control={
                <Switch
                  checked={preferences.compactMode}
                  disabled={preferencesBusy || !preferencesAvailable}
                  onChange={(event) =>
                    void savePreferences({ ...preferences, compactMode: event.target.checked })
                  }
                />
              }
              label={t('operator.compactView')}
            />
            <Typography variant="caption" color="text.secondary">
              {t('operator.starAModuleInTheModule')}
            </Typography>
            {preferencesError && <Alert severity="warning">{preferencesError}</Alert>}
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setSettingsOpen(false)} disabled={preferencesBusy}>
            {t('operator.close')}
          </Button>
        </DialogActions>
      </Dialog>
    </Box>
  );
}
