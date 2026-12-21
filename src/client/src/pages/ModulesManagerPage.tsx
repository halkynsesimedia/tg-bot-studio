import { ScreenGuide } from '../components/ModuleGuide';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams, useSearchParams, useNavigationType } from 'react-router-dom';
import {
  Alert,
  Box,
  Button,
  ButtonBase,
  Card,
  CardContent,
  Chip,
  CircularProgress,
  Collapse,
  Divider,
  Grid,
  IconButton,
  InputAdornment,
  MenuItem,
  Paper,
  Skeleton,
  Stack,
  Switch,
  TextField,
  ToggleButton,
  ToggleButtonGroup,
  Tooltip,
  Typography,
} from '@mui/material';
import { alpha } from '@mui/material/styles';
import { useTranslation } from 'react-i18next';
import ArrowForwardIcon from '@mui/icons-material/ArrowForward';
import CloseIcon from '@mui/icons-material/Close';
import ExpandMoreIcon from '@mui/icons-material/ExpandMore';
import GridViewIcon from '@mui/icons-material/GridView';
import MenuBookOutlinedIcon from '@mui/icons-material/MenuBookOutlined';
import SearchIcon from '@mui/icons-material/Search';
import ViewListIcon from '@mui/icons-material/ViewList';
import { apiFetch } from '../services/api';
import PageHeader from '../components/PageHeader';
import { EmptyState, LoadingState } from '../components/Feedback';
import { moduleIcon } from '../components/ModuleIcons';
import {
  matchesFeature,
  sectionFor,
  featureSections,
  featureOrder,
  featurePath,
} from '../registry/featureNavigation';
import { useRegistrationFeature, useLocalizedModules } from '../registry/localize';
import type { ModuleEntry } from '../registry/modules';
import { localizedErrorMessage } from '../utils/errors';
import { useBots } from '../context/BotContext';
import { useModuleDocs } from '../context/ModuleDocsContext';

/**
 * Effective module state returned by `GET /api/bots/:id/modules`.
 * @interface ModuleState
 * @property {string} key - Module registry key.
 * @property {boolean} isEnabled - Runtime toggle state.
 * @property {Record<string, unknown>} config - Effective configuration.
 */
interface ModuleState {
  key: string;
  name: string;
  category: string;
  description: string;
  isEnabled: boolean;
  config: Record<string, unknown>;
}

/** API state merged with its localized registry entry. */
interface CatalogRow {
  state: ModuleState;
  entry: ModuleEntry | undefined;
}

/** Status segment shown in the toolbar toggle group. */
type StatusFilter = 'all' | 'enabled' | 'disabled';
/** Card grid vs compact row presentation. */
type ViewMode = 'grid' | 'list';
/** Registry order vs localized alphabetical order. */
type SortOrder = 'registry' | 'name';

/**
 * Switch with an inline spinner while the toggle request is in flight, kept
 * at a fixed footprint so pending swaps never shift the card layout.
 * @param {object} props - Component props.
 * @param {boolean} props.checked - Current (optimistic) toggle state.
 * @param {boolean} props.pending - True while the PUT request is in flight.
 * @param {string} props.ariaLabel - Accessible name for the switch.
 * @param {(checked: boolean) => void} props.onChange - Requests the new state.
 * @returns {React.ReactElement} The toggle control.
 */
function ToggleControl({
  checked,
  pending,
  ariaLabel,
  onChange,
}: {
  checked: boolean;
  pending: boolean;
  ariaLabel: string;
  onChange: (checked: boolean) => void;
}): React.ReactElement {
  const { t } = useTranslation();
  return (
    <Box
      sx={{
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center',
        width: 46,
        height: 34,
        flexShrink: 0,
      }}
    >
      {pending ? (
        <CircularProgress size={18} aria-label={t('common.saving')} />
      ) : (
        <Switch
          size="small"
          checked={checked}
          onChange={(event) => onChange(event.target.checked)}
          slotProps={{ input: { 'aria-label': ariaLabel } }}
        />
      )}
    </Box>
  );
}

/**
 * Module icon inside a rounded, tinted tile whose color reflects the module's
 * enabled state. The icon component is resolved by the caller (outside this
 * component's render) and passed in.
 * @param {object} props - Component props.
 * @param {React.ElementType} props.icon - Icon component to render.
 * @param {boolean} props.enabled - Tints the tile with the accent color.
 * @param {number} [props.size=40] - Tile edge length in pixels.
 * @returns {React.ReactElement} The icon tile.
 */
function ModuleAvatar({
  icon: Icon,
  enabled,
  size = 40,
}: {
  icon: React.ElementType;
  enabled: boolean;
  size?: number;
}): React.ReactElement {
  return (
    <Box
      aria-hidden="true"
      sx={(theme) => ({
        width: size,
        height: size,
        borderRadius: 2,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        flexShrink: 0,
        color: enabled ? 'primary.main' : 'text.secondary',
        bgcolor: enabled
          ? alpha(theme.palette.primary.main, 0.12)
          : alpha(theme.palette.text.primary, 0.06),
        transition: theme.transitions.create(['color', 'background-color'], {
          duration: theme.transitions.duration.shortest,
        }),
      })}
    >
      <Icon fontSize={size >= 40 ? 'small' : 'inherit'} sx={{ fontSize: size >= 40 ? 22 : 18 }} />
    </Box>
  );
}

/** Small glowing status dot marking an enabled module. */
function EnabledDot(): React.ReactElement {
  return (
    <Box
      aria-hidden="true"
      sx={(theme) => ({
        width: 7,
        height: 7,
        borderRadius: '50%',
        flexShrink: 0,
        bgcolor: 'success.main',
        boxShadow: `0 0 0 3px ${alpha(theme.palette.success.main, 0.18)}`,
      })}
    />
  );
}

/**
 * Feature Toggles Center: searchable, filterable catalog of every bot module
 * with per-category sections, grid and list presentations, and instant
 * toggles that hot-reload the bot runtime.
 * @returns {React.ReactElement} The catalog page.
 */
export default function ModulesManagerPage(): React.ReactElement {
  const { t, i18n } = useTranslation();
  const { botId } = useParams<{ botId: string }>();
  const navigate = useNavigate();
  const localizedModules = useLocalizedModules();
  const formFeature = useRegistrationFeature();
  const { refresh: refreshBotCounts } = useBots();
  const { openDocs } = useModuleDocs();
  const [states, setStates] = useState<ModuleState[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pendingKeys, setPendingKeys] = useState<ReadonlySet<string>>(() => new Set());

  // Toolbar state: live search, status segment, category chip, sort, view.
  const [params, setParams] = useSearchParams();
  const search = params.get('q') ?? '';
  const rawStatus = params.get('status');
  const statusFilter: StatusFilter =
    rawStatus === 'enabled' || rawStatus === 'disabled' ? rawStatus : 'all';
  const categoryFilter = params.get('category');
  const sortOrder: SortOrder = params.get('sort') === 'name' ? 'name' : 'registry';
  function changeFilter(key: string, value: string | null) {
    setParams(
      (previous) => {
        const next = new URLSearchParams(previous);
        if (value) next.set(key, value);
        else next.delete(key);
        return next;
      },
      { replace: true },
    );
  }
  const setSearch = (value: string) => changeFilter('q', value);
  const setStatusFilter = (value: StatusFilter) =>
    changeFilter('status', value === 'all' ? null : value);
  const setCategoryFilter = (value: string | null) => changeFilter('category', value);
  const setSortOrder = (value: SortOrder) =>
    changeFilter('sort', value === 'registry' ? null : value);
  const [view, setView] = useState<ViewMode>('grid');
  const searchRef = useRef<HTMLInputElement>(null);
  const initialFocus = useRef(useNavigationType() === 'POP' && Boolean(search));
  useEffect(() => {
    if (initialFocus.current && searchRef.current) {
      searchRef.current.focus();
      initialFocus.current = false;
    }
  }, [states]);
  const [closedSections, setClosedSections] = useState<ReadonlySet<string>>(
    () => new Set(featureSections),
  );

  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    setStates(null);
    setError(null);
    apiFetch<ModuleState[]>(`/api/bots/${botId}/modules`, { signal: controller.signal })
      .then((rows) => {
        if (!controller.signal.aborted) setStates(rows);
      })
      .catch((err: Error) => {
        if (!controller.signal.aborted) setError(localizedErrorMessage(err));
      });
    return () => controller.abort();
  }, [botId, attempt]);

  // "/" anywhere outside a text field focuses module search.
  useEffect(() => {
    /**
     * Focuses the search field on "/" unless the user is typing.
     * @param {KeyboardEvent} event - Global keydown event.
     * @returns {void}
     */
    function onKeyDown(event: KeyboardEvent): void {
      if (event.key !== '/' || event.ctrlKey || event.metaKey || event.altKey) return;
      const target = event.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)
      ) {
        return;
      }
      event.preventDefault();
      searchRef.current?.focus();
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const byKey = useMemo(
    () => new Map(localizedModules.map((module) => [module.key, module])),
    [localizedModules],
  );

  const rows = useMemo<CatalogRow[]>(() => {
    const base = (states ?? []).map((state) => ({
      state: { ...state, category: sectionFor(state.key) },
      entry: byKey.get(state.key),
    }));
    const filtered = base.filter(({ state, entry }) => {
      if (statusFilter === 'enabled' && !state.isEnabled) return false;
      if (statusFilter === 'disabled' && state.isEnabled) return false;
      if (categoryFilter !== null && state.category !== categoryFilter) return false;
      if (!matchesFeature(entry ?? state, search)) return false;
      return true;
    });
    if (sortOrder === 'name') {
      return [...filtered].sort((a, b) =>
        (a.entry?.name ?? a.state.name).localeCompare(b.entry?.name ?? b.state.name, i18n.language),
      );
    }
    return filtered.sort((a, b) => featureOrder(a.state.key) - featureOrder(b.state.key));
  }, [states, byKey, search, statusFilter, categoryFilter, sortOrder, i18n.language]);

  // Category groups keep first-appearance (registry) order.
  const groups = useMemo(() => {
    const grouped = new Map<string, CatalogRow[]>();
    for (const row of rows) {
      const bucket = grouped.get(row.state.category);
      if (bucket) {
        bucket.push(row);
      } else {
        grouped.set(row.state.category, [row]);
      }
    }
    return featureSections
      .filter((section) => grouped.has(section))
      .map((section): [string, CatalogRow[]] => [section, grouped.get(section)!]);
  }, [rows]);

  // Any filter that can hide cards force-expands every category section.
  const showForm =
    statusFilter === 'all' &&
    (!categoryFilter || categoryFilter === 'shop') &&
    matchesFeature(formFeature, search);
  const filtersActive = search.trim() !== '' || statusFilter !== 'all' || categoryFilter !== null;

  const enabledCount = (states ?? []).filter((state) => state.isEnabled).length;
  const total = states?.length ?? 0;
  const subtitle = states
    ? t('modules.enabled', {
        count: enabledCount,
        total,
      })
    : undefined;

  /**
   * Toggles a module optimistically, tracking the in-flight request so the
   * switch can show a spinner and roll back on failure.
   * @param {CatalogRow} row - Module being toggled.
   * @param {boolean} enabled - Desired state.
   * @returns {void}
   */
  function toggle(row: CatalogRow, enabled: boolean): void {
    const key = row.state.key;
    setPendingKeys((current) => new Set(current).add(key));
    setStates((current) =>
      (current ?? []).map((entry) =>
        entry.key === key ? { ...entry, isEnabled: enabled } : entry,
      ),
    );
    apiFetch(`/api/bots/${botId}/modules/${key}`, {
      method: 'PUT',
      body: JSON.stringify({ isEnabled: enabled }),
    })
      .then(() => refreshBotCounts())
      .catch(() => {
        setStates((current) =>
          (current ?? []).map((entry) =>
            entry.key === key ? { ...entry, isEnabled: !enabled } : entry,
          ),
        );
        setError(t('modules.toggleFailed'));
      })
      .finally(() => {
        setPendingKeys((current) => {
          const next = new Set(current);
          next.delete(key);
          return next;
        });
      });
  }

  /**
   * Collapses or expands one category section.
   * @param {string} category - Category to toggle.
   * @returns {void}
   */
  function toggleSection(category: string): void {
    setClosedSections((current) => {
      const next = new Set(current);
      if (next.has(category)) {
        next.delete(category);
      } else {
        next.add(category);
      }
      return next;
    });
  }

  /** Clears search, status, and category filters in one action. */
  function resetFilters(): void {
    setParams(
      (previous) => {
        const next = new URLSearchParams(previous);
        for (const key of ['q', 'category', 'status']) next.delete(key);
        return next;
      },
      { replace: true },
    );
  }

  const formAction = (
    <Button
      variant="outlined"
      sx={{ mb: 2 }}
      onClick={() => navigate(featurePath(botId!, 'mini-apps'))}
    >
      {formFeature.name}
    </Button>
  );
  return (
    <Box>
      <PageHeader title={t('modules.managerTitle')} subtitle={subtitle} />
      <ScreenGuide topic="features" name={t('modules.managerTitle')} />
      {error && (
        <Alert
          severity="error"
          sx={{ mb: 2 }}
          action={
            states === null ? (
              <Button onClick={() => setAttempt((n) => n + 1)}>{t('nav.chatRetry')}</Button>
            ) : undefined
          }
          onClose={states === null ? undefined : () => setError(null)}
        >
          {error}
        </Alert>
      )}

      {states === null ? (
        !error && (
          <>
            <LoadingState label={t('common.loading')} />
            <Grid container spacing={1.5} aria-hidden="true">
              {Array.from({ length: 8 }, (_, index) => (
                <Grid size={{ xs: 12, md: 6, lg: 4 }} key={index}>
                  <Card>
                    <CardContent>
                      <Stack spacing={1.25}>
                        <Stack direction="row" spacing={1.25} sx={{ alignItems: 'center' }}>
                          <Skeleton variant="rounded" width={40} height={40} />
                          <Skeleton height={22} sx={{ flex: 1 }} />
                          <Skeleton width={46} height={34} />
                        </Stack>
                        <Skeleton height={14} width="92%" />
                        <Skeleton height={14} width="68%" />
                        <Skeleton height={26} width={128} />
                      </Stack>
                    </CardContent>
                  </Card>
                </Grid>
              ))}
            </Grid>
          </>
        )
      ) : (
        <>
          <Paper sx={{ p: 2, mb: 2 }}>
            <Box>
              <TextField
                fullWidth
                size="small"
                value={search}
                inputRef={searchRef}
                onChange={(event) => setSearch(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Escape') setSearch('');
                }}
                label={t('features.searchLabel')}
                placeholder={t('modules.searchPlaceholder')}
                sx={{ minWidth: 0, gridColumn: { xs: '1 / -1', sm: '1 / 3', lg: 'auto' } }}
                slotProps={{
                  input: {
                    startAdornment: (
                      <InputAdornment position="start">
                        <SearchIcon fontSize="small" />
                      </InputAdornment>
                    ),
                    endAdornment: search ? (
                      <InputAdornment position="end">
                        <IconButton
                          size="small"
                          aria-label={t('nav.clearSearch')}
                          onClick={() => setSearch('')}
                          edge="end"
                        >
                          <CloseIcon fontSize="small" />
                        </IconButton>
                      </InputAdornment>
                    ) : (
                      <Box
                        component="span"
                        aria-hidden="true"
                        sx={(theme) => ({
                          display: { xs: 'none', sm: 'inline-block' },
                          px: 0.5,
                          minWidth: 20,
                          textAlign: 'center',
                          fontSize: '0.7rem',
                          fontWeight: 600,
                          fontFamily: 'monospace',
                          color: 'text.disabled',
                          border: `1px solid ${theme.palette.divider}`,
                          borderRadius: 1,
                        })}
                      >
                        /
                      </Box>
                    ),
                  },
                }}
              />
            </Box>
            <Box component="details" sx={{ mt: 1.5, '& summary': { cursor: 'pointer' } }}>
              <summary>
                {t('features.filters')}
                {statusFilter !== 'all' || categoryFilter ? ' · ' + t('features.filtered') : ''}
              </summary>
              <Stack direction="row" useFlexGap sx={{ flexWrap: 'wrap', gap: 1, mt: 1.5 }}>
                <ToggleButtonGroup
                  exclusive
                  size="small"
                  value={statusFilter}
                  onChange={(_, value: StatusFilter | null) => {
                    if (value !== null) setStatusFilter(value);
                  }}
                  aria-label={t('modules.statusFilter')}
                  sx={{
                    justifySelf: 'start',
                    gridColumn: { sm: '1 / 2', lg: 'auto' },
                    '& .MuiToggleButton-root': {
                      whiteSpace: 'nowrap',
                      minHeight: 40,
                      px: { xs: 0.75, sm: 1.25 },
                    },
                    '& .Mui-selected': { bgcolor: 'action.selected', color: 'text.primary' },
                  }}
                >
                  <ToggleButton value="all">{t('modules.filterAll')}</ToggleButton>
                  <ToggleButton value="enabled">{t('status.enabled')}</ToggleButton>
                  <ToggleButton value="disabled">{t('status.disabled')}</ToggleButton>
                </ToggleButtonGroup>
                <TextField
                  select
                  size="small"
                  value={sortOrder}
                  onChange={(event) => setSortOrder(event.target.value as SortOrder)}
                  sx={{
                    minWidth: 0,
                    gridColumn: { xs: '1 / -1', sm: '2 / 3', lg: 'auto' },
                    gridRow: { xs: 3, sm: 2, lg: 'auto' },
                  }}
                  slotProps={{ select: { 'aria-label': t('modules.sortLabel') } }}
                >
                  <MenuItem value="registry">{t('modules.sortDefault')}</MenuItem>
                  <MenuItem value="name">{t('modules.sortName')}</MenuItem>
                </TextField>
                <ToggleButtonGroup
                  exclusive
                  size="small"
                  value={view}
                  onChange={(_, value: ViewMode | null) => {
                    if (value !== null) setView(value);
                  }}
                  aria-label={t('modules.viewLabel')}
                  sx={{
                    justifySelf: 'end',
                    gridColumn: { xs: 2, sm: 3, lg: 'auto' },
                    gridRow: { xs: 2, sm: '1 / 3', lg: 'auto' },
                    '& .MuiToggleButton-root': { minHeight: 40 },
                  }}
                >
                  <ToggleButton value="grid" aria-label={t('modules.viewGrid')}>
                    <GridViewIcon fontSize="small" />
                  </ToggleButton>
                  <ToggleButton value="list" aria-label={t('modules.viewList')}>
                    <ViewListIcon fontSize="small" />
                  </ToggleButton>
                </ToggleButtonGroup>
              </Stack>

              <Stack
                direction="row"
                useFlexGap
                spacing={1}
                sx={{ mt: 1.5, flexWrap: 'wrap', rowGap: 1 }}
              >
                <Chip
                  size="small"
                  clickable
                  label={`${t('modules.allCategories')} · ${total}`}
                  color={categoryFilter === null ? 'primary' : 'default'}
                  variant={categoryFilter === null ? 'filled' : 'outlined'}
                  onClick={() => setCategoryFilter(null)}
                />
                {featureSections
                  .filter((section) => states.some((state) => sectionFor(state.key) === section))
                  .map((category) => {
                    const active = categoryFilter === category;
                    const categoryCount = states.filter(
                      (state) => sectionFor(state.key) === category,
                    ).length;
                    return (
                      <Chip
                        key={category}
                        size="small"
                        clickable
                        label={`${t('features.groups.' + category)} · ${categoryCount}`}
                        color={active ? 'primary' : 'default'}
                        variant={active ? 'filled' : 'outlined'}
                        onClick={() => setCategoryFilter(active ? null : category)}
                      />
                    );
                  })}
              </Stack>
            </Box>
          </Paper>

          {showForm && search.trim() && formAction}
          {rows.length === 0 && !showForm ? (
            <EmptyState
              message={t('modules.noResults')}
              action={
                filtersActive ? (
                  <Stack direction="row" spacing={1} sx={{ flexWrap: 'wrap' }}>
                    {['broadcast', 'scheduler', 'support'].map((key) => (
                      <Button key={key} onClick={() => navigate('/bots/' + botId + '/m/' + key)}>
                        {t('modules.' + key + '.name')}
                      </Button>
                    ))}
                    <Button
                      size="small"
                      variant="outlined"
                      startIcon={<CloseIcon />}
                      onClick={resetFilters}
                    >
                      {t('modules.clearFilters')}
                    </Button>
                  </Stack>
                ) : undefined
              }
            />
          ) : (
            groups.map(([category, categoryRows]) => {
              const label = t('features.groups.' + category);
              const enabledInSection = categoryRows.filter((row) => row.state.isEnabled).length;
              const open = filtersActive || !closedSections.has(category);
              return (
                <Box component="section" key={category} aria-label={label} sx={{ mb: 1.5 }}>
                  <ButtonBase
                    className="studio-disclosure-row"
                    aria-controls={open ? 'catalog-group-' + category : undefined}
                    onClick={() => toggleSection(category)}
                    disabled={filtersActive}
                    aria-expanded={open}
                    sx={{
                      width: '100%',
                      display: 'flex',
                      alignItems: 'center',
                      gap: 1,
                      px: 1.5,
                      py: 1.25,
                      border: '1px solid',
                      borderColor: open ? 'text.secondary' : 'divider',
                      bgcolor: open ? 'action.hover' : 'background.paper',
                      borderRadius: 1.5,
                      '&.Mui-disabled': { cursor: 'default' },
                    }}
                  >
                    <Box sx={{ textAlign: 'left', minWidth: 0, flex: 1 }}>
                      <Typography variant="subtitle1" component="h2" sx={{ fontWeight: 650 }}>
                        {label}
                      </Typography>
                      {!open && (
                        <Typography variant="body2" color="text.secondary">
                          {[
                            ...(category === 'shop' ? [formFeature.name] : []),
                            ...categoryRows.map((row) => row.entry?.name ?? row.state.name),
                          ]
                            .slice(0, 3)
                            .join(' · ')}
                        </Typography>
                      )}
                    </Box>
                    <Typography variant="caption" color="text.secondary">
                      {t('features.sectionCount', {
                        count: enabledInSection,
                        total: categoryRows.length,
                      })}
                    </Typography>
                    {!filtersActive && (
                      <ExpandMoreIcon
                        aria-hidden="true"
                        sx={(theme) => ({
                          ml: 'auto',
                          fontSize: 18,
                          color: 'text.secondary',
                          transform: open ? 'rotate(0deg)' : 'rotate(-90deg)',
                          transition: theme.transitions.create('transform', {
                            duration: theme.transitions.duration.shorter,
                          }),
                        })}
                      />
                    )}
                  </ButtonBase>
                  <Collapse
                    id={'catalog-group-' + category}
                    in={open}
                    timeout="auto"
                    unmountOnExit
                    sx={{ '& .MuiCollapse-wrapperInner': { pt: 1.5 } }}
                  >
                    {category === 'shop' && showForm && !search.trim() && formAction}
                    {view === 'grid' ? (
                      <Grid container spacing={1.5}>
                        {categoryRows.map((row) => {
                          const { state, entry } = row;
                          const name = entry?.name ?? state.name;
                          const pending = pendingKeys.has(state.key);
                          return (
                            <Grid size={{ xs: 12, md: 6, lg: 4 }} key={state.key}>
                              <Card
                                sx={(theme) => ({
                                  height: '100%',
                                  position: 'relative',
                                  overflow: 'hidden',
                                  ...(state.isEnabled && {
                                    borderColor: alpha(theme.palette.primary.main, 0.5),
                                    '&::before': {
                                      content: '""',
                                      position: 'absolute',
                                      inset: '0 0 auto 0',
                                      height: 3,
                                      background: `linear-gradient(90deg, ${theme.palette.primary.main}, ${alpha(theme.palette.primary.main, 0)})`,
                                    },
                                  }),
                                })}
                              >
                                <CardContent>
                                  <Stack spacing={1} sx={{ height: '100%' }}>
                                    <Stack
                                      direction="row"
                                      spacing={1.25}
                                      sx={{ alignItems: 'center' }}
                                    >
                                      <ModuleAvatar
                                        icon={moduleIcon(state.key)}
                                        enabled={state.isEnabled}
                                      />
                                      <Stack
                                        direction="row"
                                        spacing={0.75}
                                        sx={{
                                          alignItems: 'center',
                                          flex: 1,
                                          minWidth: 0,
                                        }}
                                      >
                                        <Typography
                                          variant="subtitle2"
                                          component="h4"
                                          noWrap
                                          title={name}
                                        >
                                          {name}
                                        </Typography>
                                        {state.isEnabled && <EnabledDot />}
                                      </Stack>
                                      <ToggleControl
                                        checked={state.isEnabled}
                                        pending={pending}
                                        ariaLabel={`${name} ${t('status.enabled')}`}
                                        onChange={(checked) => toggle(row, checked)}
                                      />
                                    </Stack>
                                    <Typography
                                      variant="caption"
                                      sx={(theme) => ({
                                        color: 'text.secondary',
                                        lineHeight: 1.55,
                                        flexGrow: 1,
                                        display: '-webkit-box',
                                        WebkitLineClamp: 3,
                                        WebkitBoxOrient: 'vertical',
                                        overflow: 'hidden',
                                        ...(state.isEnabled && {
                                          color: alpha(theme.palette.text.secondary, 0.95),
                                        }),
                                      })}
                                    >
                                      {entry?.description ?? state.description}
                                    </Typography>
                                    <Stack
                                      direction="row"
                                      spacing={1}
                                      sx={{
                                        alignItems: 'center',
                                        justifyContent: 'space-between',
                                        mt: 'auto',
                                      }}
                                    >
                                      <Button
                                        size="small"
                                        startIcon={<MenuBookOutlinedIcon />}
                                        aria-haspopup="dialog"
                                        disabled={!entry}
                                        onClick={() => {
                                          if (entry) openDocs(entry);
                                        }}
                                        sx={{ color: 'text.secondary' }}
                                      >
                                        {t('modules.docsLink')}
                                      </Button>
                                      <Button
                                        size="small"
                                        endIcon={<ArrowForwardIcon />}
                                        onClick={() => navigate(`/bots/${botId}/m/${state.key}`)}
                                      >
                                        {t('modules.configureLink')}
                                      </Button>
                                    </Stack>
                                  </Stack>
                                </CardContent>
                              </Card>
                            </Grid>
                          );
                        })}
                      </Grid>
                    ) : (
                      <Paper>
                        <Stack divider={<Divider />}>
                          {categoryRows.map((row) => {
                            const { state, entry } = row;
                            const name = entry?.name ?? state.name;
                            const pending = pendingKeys.has(state.key);
                            return (
                              <Stack
                                key={state.key}
                                direction="row"
                                spacing={1.5}
                                sx={{ alignItems: 'center', px: 2, py: 1.25 }}
                              >
                                <ModuleAvatar
                                  icon={moduleIcon(state.key)}
                                  enabled={state.isEnabled}
                                  size={32}
                                />
                                <Stack sx={{ flex: 1, minWidth: 0 }}>
                                  <Stack
                                    direction="row"
                                    spacing={0.75}
                                    sx={{ alignItems: 'center' }}
                                  >
                                    <Typography variant="body2" noWrap sx={{ fontWeight: 600 }}>
                                      {name}
                                    </Typography>
                                    {state.isEnabled && <EnabledDot />}
                                  </Stack>
                                  <Typography
                                    variant="caption"
                                    noWrap
                                    title={entry?.description ?? state.description}
                                    sx={{ color: 'text.secondary' }}
                                  >
                                    {entry?.description ?? state.description}
                                  </Typography>
                                </Stack>
                                <Tooltip title={t('modules.docsLink')}>
                                  <span>
                                    <IconButton
                                      size="small"
                                      aria-haspopup="dialog"
                                      disabled={!entry}
                                      aria-label={`${name} ${t('modules.docsLink')}`}
                                      onClick={() => {
                                        if (entry) openDocs(entry);
                                      }}
                                    >
                                      <MenuBookOutlinedIcon fontSize="small" />
                                    </IconButton>
                                  </span>
                                </Tooltip>
                                <Button
                                  size="small"
                                  sx={{ color: 'text.secondary', flexShrink: 0 }}
                                  onClick={() => navigate(`/bots/${botId}/m/${state.key}`)}
                                >
                                  {t('modules.configureLink')}
                                </Button>
                                <ToggleControl
                                  checked={state.isEnabled}
                                  pending={pending}
                                  ariaLabel={`${name} ${t('status.enabled')}`}
                                  onChange={(checked) => toggle(row, checked)}
                                />
                              </Stack>
                            );
                          })}
                        </Stack>
                      </Paper>
                    )}
                  </Collapse>
                </Box>
              );
            })
          )}
        </>
      )}
    </Box>
  );
}
