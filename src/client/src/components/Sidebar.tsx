import { SidebarFooter } from './sidebar/SidebarFooter';
import { useStudioForm, useFormField, z } from '../hooks/useStudioForm';
import React, { useEffect, useRef } from 'react';
import { Link as RouterLink, useLocation, useNavigate } from 'react-router-dom';
import {
  Box,
  Button,
  IconButton,
  InputBase,
  List,
  MenuItem,
  Select,
  Stack,
  Tooltip,
  Typography,
} from '@mui/material';
import { alpha, useTheme } from '@mui/material/styles';
import { useTranslation } from 'react-i18next';

import AppsIcon from '@mui/icons-material/Apps';
import SpaceDashboardOutlinedIcon from '@mui/icons-material/SpaceDashboardOutlined';
import ExtensionOutlinedIcon from '@mui/icons-material/ExtensionOutlined';

import SearchIcon from '@mui/icons-material/Search';
import SmartToyIcon from '@mui/icons-material/SmartToy';
import CloseIcon from '@mui/icons-material/Close';
import AutoAwesomeMosaicOutlinedIcon from '@mui/icons-material/AutoAwesomeMosaicOutlined';
import { useBots } from '../context/BotContext';

import { featurePath, groupFeatures, matchesFeature } from '../registry/featureNavigation';
import { useRegistrationFeature, useLocalizedModules } from '../registry/localize';
import { openSimulator } from '../utils/simulatorBus';
import {
  BrandMark,
  IS_MAC,
  SIDEBAR_COLLAPSED_WIDTH,
  SIDEBAR_WIDTH,
  RailTooltip,
} from './sidebar/shared';
import { BotSwitcherCard } from './sidebar/BotSwitcherCard';
import { NavItem, SectionLabel, ModuleNavSections } from './sidebar/ModuleNav';
import ForumOutlinedIcon from '@mui/icons-material/ForumOutlined';
import AddIcon from '@mui/icons-material/Add';
import { useChatWorkspace } from '../context/ChatWorkspaceContext';
import { useConnections } from '../context/ConnectionsContext';
import ChatAvatar from './ChatAvatar';
import { useWorkspacePins } from './sidebar/workspacePins';
import { moduleIcon } from './ModuleIcons';

const querySchema = z.object({ query: z.string() });

/**
 * Sidebar props.
 * @interface SidebarProps
 * @property {boolean} [collapsed] - Render as a compact icon rail.
 * @property {() => void} [onToggleCollapsed] - Shows the collapse toggle when provided.
 * @property {() => void} [onNavigate] - Called after any navigation (e.g. closes the mobile drawer).
 * @property {boolean} [enableShortcut] - Registers the global Ctrl/⌘+K search shortcut.
 */
export interface SidebarProps {
  collapsed?: boolean;
  onToggleCollapsed?: () => void;
  onNavigate?: () => void;
  enableShortcut?: boolean;
}

/**
 * Primary application sidebar: brand header, bot switcher card, module
 * search, workspace links, category-grouped module navigation, and a
 * footer with account links and the rail collapse toggle.
 * @param {SidebarProps} props - Component props.
 * @returns {React.ReactElement} The sidebar.
 */
const EDITORIAL_MODULE_KEYS = new Set([
  'scheduler',
  'youtube-rss',
  'media-library',
  'broadcast',
  'connections',
]);

export default function Sidebar({
  collapsed = false,
  onToggleCollapsed,
  onNavigate,
  enableShortcut = false,
}: SidebarProps): React.ReactElement {
  const { t } = useTranslation();
  const theme = useTheme();
  const location = useLocation();
  const navigate = useNavigate();
  const { activeBot } = useBots();

  const localizedModules = useLocalizedModules();
  const miniApps = useRegistrationFeature();
  const [editorMode, setEditorMode] = React.useState<boolean>(() => {
    try {
      return localStorage.getItem('studio_editor_mode') === '1';
    } catch {
      return false;
    }
  });

  function toggleEditorMode(): void {
    setEditorMode((prev) => {
      const next = !prev;
      try {
        localStorage.setItem('studio_editor_mode', next ? '1' : '0');
      } catch {
        // Ignore storage errors
      }
      return next;
    });
  }

  const featureGroups = React.useMemo(() => {
    const base = [
      ...localizedModules,
      miniApps,
      { key: 'mini-app-list', name: t('nav.miniApps'), description: '' },
    ];
    const filtered = editorMode ? base.filter((m) => EDITORIAL_MODULE_KEYS.has(m.key)) : base;
    return groupFeatures(filtered);
  }, [localizedModules, miniApps, t, editorMode]);
  const queryFormState = useStudioForm(() => ({ query: '' }), querySchema);
  const [query, setQuery] = useFormField(queryFormState, 'query');
  const searchRef = useRef<HTMLInputElement>(null);
  const focusAfterExpand = useRef(false);

  const pathname = location.pathname;
  const parts = pathname.split('/').filter(Boolean);
  const activeModuleKey =
    parts[2] === 'mini-apps'
      ? new URLSearchParams(location.search).get('create') === 'form'
        ? 'mini-apps'
        : 'mini-app-list'
      : parts[0] === 'bots' && parts[2] === 'm'
        ? (parts[3] ?? null)
        : null;
  const botBase = activeBot ? `/bots/${activeBot.id}` : null;
  const workspace = useChatWorkspace();
  const { connections } = useConnections();
  const chats = connections.filter(
    (entry) => String(entry.botId ?? entry.bot_id) === activeBot?.id,
  );
  const chatBase =
    workspace.connection && botBase ? `${botBase}/chats/${workspace.connection.id}` : null;
  const activeChatModules = localizedModules.filter((entry) =>
    workspace.modules?.some((module) => module.key === entry.key && module.active),
  );
  const chatModules = activeChatModules.filter((entry) => matchesFeature(entry, query));
  const catalog = chatBase ? activeChatModules : featureGroups.flatMap(([, entries]) => entries);
  const byKey = new Map(catalog.map((entry) => [entry.key, entry]));
  const pins = useWorkspacePins(
    activeBot?.id,
    chatBase ? workspace.connection?.id : undefined,
    new Set(byKey.keys()),
  );
  const searching = Boolean(!collapsed && query.trim());
  const showSearch = Boolean(activeBot) && !collapsed;

  const returnFocus = useRef<HTMLElement | null>(null);
  // Global Ctrl/⌘+K focuses module search (expanding the rail first if needed).
  useEffect(() => {
    if (!enableShortcut || !activeBot) return;
    const handler = (event: KeyboardEvent): void => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        if (
          document.activeElement instanceof HTMLElement &&
          document.activeElement !== searchRef.current
        )
          returnFocus.current = document.activeElement;
        if (collapsed && onToggleCollapsed) {
          focusAfterExpand.current = true;
          onToggleCollapsed();
        } else {
          searchRef.current?.focus();
          searchRef.current?.select();
        }
      }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [enableShortcut, activeBot, collapsed, onToggleCollapsed]);

  useEffect(() => {
    if (!collapsed && focusAfterExpand.current) {
      focusAfterExpand.current = false;
      searchRef.current?.focus();
    }
  }, [collapsed]);

  /**
   * Keyboard handling for the search input: Escape clears, Enter opens
   * the first matching module.
   * @param {React.KeyboardEvent<HTMLInputElement>} event - Key event.
   * @returns {void}
   */
  function handleSearchKey(event: React.KeyboardEvent<HTMLInputElement>): void {
    if (event.key === 'Escape') {
      event.stopPropagation();
      setQuery('');
      if (returnFocus.current?.isConnected) returnFocus.current.focus();
      returnFocus.current = null;
      return;
    }
    if (event.key === 'Enter' && botBase) {
      if (!query.trim()) return;
      const candidates = chatBase ? chatModules : featureGroups.flatMap(([, entries]) => entries);
      const match = candidates.find((entry) => matchesFeature(entry, query));
      if (match && activeBot) {
        navigate(chatBase ? `${chatBase}/${match.key}` : featurePath(activeBot.id, match.key));
        setQuery('');
        onNavigate?.();
      }
    }
  }

  return (
    <Box
      component="nav"
      aria-label={t('nav.primary')}
      sx={{
        height: '100%',
        display: 'flex',
        flexDirection: 'column',
        overflow: 'hidden',
        bgcolor: 'background.paper',
      }}
    >
      {/* Brand */}
      <Box
        component={RouterLink}
        to="/"
        onClick={onNavigate}
        aria-label={t('app.title')}
        sx={{
          height: 64,
          flexShrink: 0,
          display: 'flex',
          alignItems: 'center',
          justifyContent: collapsed ? 'center' : 'flex-start',
          gap: 1.5,
          px: collapsed ? 0 : 2.5,
          color: 'text.primary',
          textDecoration: 'none',
        }}
      >
        <BrandMark />
        {!collapsed && (
          <Box sx={{ minWidth: 0 }}>
            <Typography
              noWrap
              sx={{
                fontWeight: 700,
                fontSize: '0.9375rem',
                letterSpacing: '-0.01em',
                lineHeight: 1.25,
              }}
            >
              {t('app.title')}
            </Typography>
            <Typography
              variant="caption"
              noWrap
              sx={{
                color: 'text.secondary',
                display: 'block',
                lineHeight: 1.3,
              }}
            >
              {t('app.subtitle')}
            </Typography>
          </Box>
        )}
      </Box>

      {/* Bot switcher */}
      <Box sx={{ px: collapsed ? 1.5 : 2, pb: 1.5, flexShrink: 0 }}>
        <BotSwitcherCard collapsed={collapsed} onNavigate={onNavigate} />
      </Box>

      {botBase && !collapsed && chats.length > 0 && (
        <Box sx={{ px: 2, pb: 1.5 }}>
          <Select
            fullWidth
            displayEmpty
            size="small"
            value={workspace.connection?.id ?? ''}
            inputProps={{ 'aria-label': t('nav.chooseChat') }}
            onChange={(event) => {
              setQuery('');
              navigate(
                event.target.value
                  ? `${botBase}/chats/${event.target.value}`
                  : `${botBase}/m/connections`,
              );
              onNavigate?.();
            }}
          >
            <MenuItem value="">{t('nav.chooseChat')}</MenuItem>
            {chats.map((chat) => (
              <MenuItem key={chat.id} value={chat.id}>
                <Stack direction="row" spacing={1} sx={{ alignItems: 'center', minWidth: 0 }}>
                  <ChatAvatar botId={activeBot!.id} id={chat.id} title={chat.title} size={24} />
                  <Typography variant="body2" noWrap>
                    {chat.title}
                  </Typography>
                </Stack>
              </MenuItem>
            ))}
          </Select>
        </Box>
      )}
      {/* Module search */}
      {showSearch && (
        <Box sx={{ px: 2, pb: 1, flexShrink: 0 }}>
          <Box
            sx={{
              display: 'flex',
              alignItems: 'center',
              gap: 1,
              height: 36,
              pl: 1.25,
              pr: 0.75,
              borderRadius: '8px',
              border: '1px solid',
              borderColor: 'divider',
              bgcolor: alpha(theme.palette.text.primary, 0.03),
              transition: theme.transitions.create(
                ['border-color', 'box-shadow', 'background-color'],
                {
                  duration: theme.transitions.duration.shortest,
                },
              ),
              '&:hover': { borderColor: alpha(theme.palette.text.primary, 0.2) },
              '&:focus-within': {
                borderColor: 'primary.main',
                bgcolor: 'background.paper',
                boxShadow: `0 0 0 3px ${alpha(theme.palette.primary.main, 0.18)}`,
              },
              '& input:focus-visible': { outline: 'none' },
            }}
          >
            <SearchIcon sx={{ fontSize: 18, color: 'text.secondary' }} aria-hidden="true" />
            <InputBase
              inputRef={searchRef}
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              onKeyDown={handleSearchKey}
              placeholder={t('nav.searchModules')}
              inputProps={{ 'aria-label': t('nav.searchModules'), spellCheck: false }}
              sx={{ flex: 1, fontSize: '0.8125rem', '& input': { p: 0 } }}
            />
            {query ? (
              <IconButton
                size="small"
                onClick={() => {
                  setQuery('');
                  searchRef.current?.focus();
                }}
                aria-label={t('nav.clearSearch')}
                sx={{ p: 0.25 }}
              >
                <CloseIcon sx={{ fontSize: 16 }} />
              </IconButton>
            ) : (
              enableShortcut && (
                <Box
                  component="kbd"
                  aria-hidden="true"
                  sx={{
                    px: 0.75,
                    py: 0.125,
                    borderRadius: '5px',
                    border: '1px solid',
                    borderColor: 'divider',
                    bgcolor: 'background.paper',
                    color: 'text.secondary',
                    fontFamily: 'inherit',
                    fontSize: '0.6875rem',
                    fontWeight: 600,
                    lineHeight: 1.6,
                    whiteSpace: 'nowrap',
                  }}
                >
                  {IS_MAC ? '⌘K' : 'Ctrl K'}
                </Box>
              )
            )}
          </Box>
        </Box>
      )}

      {/* Live Bot Simulator Trigger */}
      <Box sx={{ px: collapsed ? 1.5 : 2, pb: 1.5, flexShrink: 0 }}>
        {!collapsed && activeBot && (
          <Tooltip title={t('nav.editorModeHelp')}>
            <Button
              size="small"
              fullWidth
              variant={editorMode ? 'contained' : 'outlined'}
              color={editorMode ? 'primary' : 'inherit'}
              startIcon={<AutoAwesomeMosaicOutlinedIcon fontSize="small" />}
              onClick={toggleEditorMode}
              sx={{ mb: 1, justifyContent: 'flex-start', textTransform: 'none', fontWeight: 600 }}
            >
              {editorMode ? t('nav.editorModeOn') : t('nav.editorModeOff')}
            </Button>
          </Tooltip>
        )}
        {collapsed ? (
          <RailTooltip
            collapsed={collapsed}
            title={activeBot ? t('simulator.title') : t('nav.selectBotHint')}
          >
            <span>
              <IconButton
                size="small"
                disabled={!activeBot}
                onClick={() => {
                  openSimulator();
                  onNavigate?.();
                }}
                aria-label={t('simulator.title')}
                sx={{
                  width: 42,
                  height: 42,
                  mx: 'auto',
                  display: 'flex',
                  color: 'primary.contrastText',
                  bgcolor: 'primary.main',
                  '&:hover': { bgcolor: 'primary.dark' },
                  '&.Mui-disabled': {
                    background: 'none',
                    color: 'text.disabled',
                    border: '1px solid',
                    borderColor: 'divider',
                  },
                }}
              >
                <SmartToyIcon sx={{ fontSize: 20 }} />
              </IconButton>
            </span>
          </RailTooltip>
        ) : (
          <Tooltip
            title={!activeBot ? t('nav.selectBotHint') : ''}
            disableHoverListener={Boolean(activeBot)}
          >
            <span>
              <Button
                variant="contained"
                fullWidth
                disabled={!activeBot}
                startIcon={<SmartToyIcon sx={{ fontSize: 20 }} />}
                onClick={() => {
                  openSimulator();
                  onNavigate?.();
                }}
                sx={{
                  minHeight: 40,
                  py: 1,
                  px: 1.75,
                  fontSize: '0.8125rem',
                  justifyContent: 'flex-start',
                  gap: 1,
                }}
              >
                <Box
                  component="span"
                  sx={{
                    flex: 1,
                    textAlign: 'left',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    whiteSpace: 'nowrap',
                  }}
                >
                  {t('simulator.title')}
                </Box>
              </Button>
            </span>
          </Tooltip>
        )}
      </Box>

      {/* Scrollable navigation */}
      <Box
        sx={{
          flex: 1,
          minHeight: 0,
          overflowY: 'auto',
          overflowX: 'hidden',
          px: 1.5,
          pb: 1.5,
          scrollbarWidth: 'thin',
          scrollbarColor: 'transparent transparent',
          '&:hover': { scrollbarColor: `${alpha(theme.palette.text.primary, 0.2)} transparent` },
          '&::-webkit-scrollbar': { width: 6 },
          '&::-webkit-scrollbar-thumb': { borderRadius: 3, bgcolor: 'transparent' },
          '&:hover::-webkit-scrollbar-thumb': { bgcolor: alpha(theme.palette.text.primary, 0.2) },
        }}
      >
        {!searching && (
          <>
            <SectionLabel label={t('nav.workspace')} collapsed={collapsed} />
            <List dense disablePadding aria-label={t('nav.studio')}>
              <NavItem
                to="/"
                icon={<AppsIcon />}
                label={t('nav.overview')}
                selected={pathname === '/'}
                collapsed={collapsed}
                onNavigate={onNavigate}
              />
              {activeBot && botBase && (
                <>
                  <NavItem
                    to={botBase}
                    icon={<SpaceDashboardOutlinedIcon />}
                    label={t('nav.botDashboard')}
                    selected={pathname === botBase}
                    collapsed={collapsed}
                    onNavigate={onNavigate}
                  />
                  <NavItem
                    to={`${botBase}/modules`}
                    icon={<ExtensionOutlinedIcon />}
                    label={t('nav.modules')}
                    selected={pathname === `${botBase}/modules`}
                    collapsed={collapsed}
                    badge={activeBot.activeModules}
                    onNavigate={onNavigate}
                  />
                  {pins.keys.map((key) => {
                    const entry = byKey.get(key)!;
                    const Icon = moduleIcon(key);
                    return (
                      <NavItem
                        key={key}
                        to={chatBase ? `${chatBase}/${key}` : featurePath(activeBot.id, key)}
                        icon={<Icon />}
                        label={entry.name}
                        selected={key === (chatBase ? workspace.moduleKey : activeModuleKey)}
                        collapsed={collapsed}
                        badge={key === 'mini-app-list' ? activeBot.miniApps : undefined}
                        pin={{ active: true, toggle: () => pins.toggle(key) }}
                        onNavigate={onNavigate}
                      />
                    );
                  })}
                </>
              )}
            </List>
          </>
        )}

        {chatBase && (
          <>
            <SectionLabel label={t('nav.chatOverview')} collapsed={collapsed} />
            <List dense disablePadding>
              <NavItem
                to={chatBase}
                icon={<ForumOutlinedIcon />}
                label={t('nav.chatOverview')}
                selected={pathname === chatBase}
                collapsed={collapsed}
                onNavigate={onNavigate}
              />
              {chatModules.map((module) => (
                <NavItem
                  key={module.key}
                  to={`${chatBase}/${module.key}`}
                  icon={<ExtensionOutlinedIcon />}
                  label={module.name}
                  pin={{
                    active: pins.keys.includes(module.key),
                    toggle: () => pins.toggle(module.key),
                  }}
                  selected={
                    workspace.moduleKey === module.key &&
                    (searching || !pins.keys.includes(module.key))
                  }
                  collapsed={collapsed}
                  onNavigate={onNavigate}
                />
              ))}
              <NavItem
                to={`${chatBase}/add`}
                icon={<AddIcon />}
                label={t('nav.addChatModule')}
                selected={workspace.moduleKey === 'add'}
                collapsed={collapsed}
                onNavigate={onNavigate}
              />
            </List>
          </>
        )}
        {activeBot && !chatBase && !collapsed && (
          <ModuleNavSections
            botId={activeBot.id}
            groups={featureGroups}
            activeModuleKey={activeModuleKey}
            pins={pins}
            query={collapsed ? '' : query}
            collapsed={collapsed}
            onNavigate={() => {
              setQuery('');
              onNavigate?.();
            }}
          />
        )}
      </Box>

      <SidebarFooter
        collapsed={collapsed}
        onToggleCollapsed={onToggleCollapsed}
        onNavigate={onNavigate}
      />
    </Box>
  );
}

export { SIDEBAR_WIDTH, SIDEBAR_COLLAPSED_WIDTH, BrandMark };
