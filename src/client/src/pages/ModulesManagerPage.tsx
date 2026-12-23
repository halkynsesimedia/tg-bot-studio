import { useForm, useWatch } from 'react-hook-form';
import { z } from 'zod';
import { zodResolver } from '@hookform/resolvers/zod';
import { ModuleAvatar, EnabledDot, ToggleControl } from './modules/ModuleControls';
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
  Collapse,
  Divider,
  Grid,
  IconButton,
  InputAdornment,
  MenuItem,
  Paper,
  Skeleton,
  Stack,
  TextField,
  ToggleButton,
  ToggleButtonGroup,
  Tooltip,
  Typography,
} from '@mui/material';
import { alpha } from '@mui/material/styles';
import { useTranslation } from 'react-i18next';
import ChatBubbleOutlineRounded from '@mui/icons-material/ChatBubbleOutlineRounded';
import PeopleOutlineRounded from '@mui/icons-material/PeopleOutlineRounded';
import StorefrontOutlined from '@mui/icons-material/StorefrontOutlined';
import ShieldOutlined from '@mui/icons-material/ShieldOutlined';
import TuneRounded from '@mui/icons-material/TuneRounded';
import ArrowForwardIcon from '@mui/icons-material/ArrowForward';
import CloseIcon from '@mui/icons-material/Close';
import ExpandMoreIcon from '@mui/icons-material/ExpandMore';
import GridViewIcon from '@mui/icons-material/GridView';
import MenuBookOutlinedIcon from '@mui/icons-material/MenuBookOutlined';
import SearchIcon from '@mui/icons-material/Search';
import ViewListIcon from '@mui/icons-material/ViewList';
import { useResource, command } from '../services/query';
import PageHeader from '../components/ui/PageHeader';
import { EmptyState, LoadingState } from '../components/ui/Feedback';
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

const sectionIcons: Record<string, typeof TuneRounded> = {
  messages: ChatBubbleOutlineRounded,
  people: PeopleOutlineRounded,
  shop: StorefrontOutlined,
  safety: ShieldOutlined,
  settings: TuneRounded,
};

/** Status segment shown in the toolbar toggle group. */
type StatusFilter = 'all' | 'enabled' | 'disabled';
/** Card grid vs compact row presentation. */
type ViewMode = 'grid' | 'list';
/** Registry order vs localized alphabetical order. */
type SortOrder = 'registry' | 'name';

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

  const { openDocs } = useModuleDocs();
  const {
    data: states,
    error: loadError,
    reload,
  } = useResource<ModuleState[]>(`/api/bots/${botId}/modules`);
  const [failure, setError] = useState<string | null>(null);
  const error = failure ?? loadError;
  const [pendingKeys, setPendingKeys] = useState<ReadonlySet<string>>(() => new Set());

  // Toolbar state: live search, status segment, category chip, sort, view.
  const [params, setParams] = useSearchParams();
  const schema = z.object({
    q: z.string(),
    status: z.enum(['enabled', 'disabled', 'all']).catch('all'),
    category: z.string().nullable(),
    sort: z.enum(['registry', 'name']).catch('registry'),
  });
  const filters = useForm({
    values: schema.parse({
      q: params.get('q') ?? '',
      status: params.get('status') ?? 'all',
      category: params.get('category'),
      sort: params.get('sort') ?? 'registry',
    }),
    resolver: zodResolver(schema),
    mode: 'onChange',
  });
  const search = useWatch({ control: filters.control, name: 'q' });
  const rawStatus = useWatch({ control: filters.control, name: 'status' });
  const statusFilter: StatusFilter =
    rawStatus === 'enabled' || rawStatus === 'disabled' ? rawStatus : 'all';
  const categoryFilter = useWatch({ control: filters.control, name: 'category' });
  const sortOrder: SortOrder =
    useWatch({ control: filters.control, name: 'sort' }) === 'name' ? 'name' : 'registry';
  function changeFilter(key: 'q' | 'status' | 'sort' | 'category', value: string | null) {
    filters.setValue(
      key,
      value ?? { q: '', status: 'all', sort: 'registry', category: null }[key],
      { shouldValidate: true },
    );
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
    setError(null);
    command(`/api/bots/${botId}/modules/${key}`, {
      method: 'PUT',
      body: JSON.stringify({ isEnabled: enabled }),
    })
      .catch(() => {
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
      <PageHeader
        title={t('modules.managerTitle')}
        subtitle={subtitle}
        guide={<ScreenGuide topic="features" name={t('modules.managerTitle')} />}
      />
      {error && (
        <Alert
          severity="error"
          sx={{ mb: 2 }}
          action={
            states === null ? (
              <Button onClick={() => reload()}>{t('nav.chatRetry')}</Button>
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
          <Paper
            variant="outlined"
            sx={{
              p: 2,
              mb: 2,
              display: 'flex',
              flexWrap: 'wrap',
              gap: 1.5,
              alignItems: 'flex-start',
            }}
          >
            <Box sx={{ minWidth: 0, flex: '1 1 340px' }}>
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
            <Box
              component="details"
              sx={{
                minWidth: 0,
                maxWidth: '100%',
                flexBasis: { xs: '100%', sm: 'auto' },
                '&[open]': { flexBasis: '100%' },
                '& summary': {
                  boxSizing: 'border-box',
                  color: 'text.secondary',
                  minHeight: 40,
                  py: 0.75,
                  justifyContent: 'flex-start',
                },
                '& summary::after': { ml: 'auto' },
                '&[open] summary': { color: 'primary.main' },
              }}
            >
              <summary>
                <TuneRounded fontSize="small" />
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
              const SectionIcon = sectionIcons[category] ?? TuneRounded;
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
                      display: 'grid',
                      gridTemplateColumns: {
                        xs: 'auto minmax(0, 1fr) auto',
                        sm: 'auto minmax(0, 1fr) auto auto',
                      },
                      alignItems: 'center',
                      columnGap: { xs: 1.25, sm: 2 },
                      rowGap: 0.5,
                      px: { xs: 1.5, sm: 2.25 },
                      py: 1.75,
                      border: '1px solid',
                      borderColor: open ? 'primary.main' : 'divider',
                      bgcolor: 'background.paper',
                      borderRadius: '14px',
                      '&:hover:not(:disabled)': {
                        borderColor: 'primary.main',
                        bgcolor: 'background.paper',
                      },
                      '&.Mui-disabled': { cursor: 'default', color: 'text.primary' },
                    }}
                  >
                    <Box
                      sx={{
                        display: 'grid',
                        placeItems: 'center',
                        width: 40,
                        height: 40,
                        borderRadius: 1.5,
                        bgcolor: 'action.selected',
                        color: 'primary.main',
                        alignSelf: { xs: 'start', sm: 'center' },
                      }}
                    >
                      <SectionIcon sx={{ fontSize: 21 }} />
                    </Box>
                    <Box sx={{ textAlign: 'left', minWidth: 0 }}>
                      <Typography variant="subtitle1" component="h2" sx={{ fontWeight: 650 }}>
                        {label}
                      </Typography>
                      {!open && (
                        <Typography variant="body2" sx={{ color: 'text.secondary', mt: 0.25 }}>
                          {[
                            ...(category === 'shop' ? [formFeature.name] : []),
                            ...categoryRows.map((row) => row.entry?.name ?? row.state.name),
                          ]
                            .slice(0, 3)
                            .join(' · ')}
                        </Typography>
                      )}
                    </Box>
                    <Typography
                      variant="caption"
                      sx={{
                        gridColumn: { xs: 2, sm: 3 },
                        justifySelf: 'start',
                        color: 'text.secondary',
                        fontVariantNumeric: 'tabular-nums',
                        fontWeight: 550,
                      }}
                    >
                      {t('features.sectionCount', {
                        count: enabledInSection,
                        total: categoryRows.length,
                      })}
                    </Typography>
                    {!filtersActive && (
                      <ExpandMoreIcon
                        aria-hidden="true"
                        sx={(theme) => ({
                          gridRow: 1,
                          gridColumn: -2,
                          fontSize: 20,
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
                                    borderColor: alpha(theme.palette.primary.main, 0.32),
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
