import { useApi } from '../hooks/useApi';
import type { TFunction } from 'i18next';
import { useUnsavedGuard } from '../hooks/useUnsavedGuard';
import { useConnections } from '../context/ConnectionsContext';
import React, { useCallback, useEffect, useState } from 'react';
import { useParams, useSearchParams } from 'react-router-dom';
import {
  Alert,
  Box,
  Button,
  Card,
  CardContent,
  Checkbox,
  FormControlLabel,
  TablePagination,
  Chip,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Grid,
  MenuItem,
  Stack,
  Switch,
  Tab,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableRow,
  Tabs,
  TextField,
  Typography,
  useMediaQuery,
  useTheme,
} from '@mui/material';
import AddIcon from '@mui/icons-material/Add';
import DeleteIcon from '@mui/icons-material/Delete';
import PublishIcon from '@mui/icons-material/Publish';
import { useTranslation } from 'react-i18next';
import { ApiError, apiFetch, apiDownload } from '../services/api';
import PageHeader from '../components/PageHeader';
import PhonePreview from '../components/PhonePreview';
import ConfirmDialog from '../components/ConfirmDialog';
import VisualMiniAppConfigBuilder from '../components/VisualMiniAppConfigBuilder';
import { EmptyState } from '../components/Feedback';
import { useMiniAppsDocsEntry } from '../registry/localize';
import { localizedErrorMessage } from '../utils/errors';
import { useModuleDocs } from '../context/ModuleDocsContext';

/**
 * Mini App row from the studio API (config and theme parsed).
 * @interface MiniApp
 * @property {number} id - App identifier.
 * @property {string} name - Operator name.
 * @property {string} slug - URL slug under /tma/.
 * @property {string} templateType - Template key.
 * @property {string} title - In-app title.
 * @property {number} isActive - Enabled flag.
 * @property {Record<string, unknown>} config - Parsed configuration.
 */
interface MiniApp {
  configJson: string | null;
  id: string;
  name: string;
  slug: string;
  templateType: string;
  title: string;
  description: string | null;
  isActive: number;
  config: Record<string, unknown>;
  theme: Record<string, unknown>;
}

/** Available template choices (labels resolved via i18n at render time). */
const TEMPLATES = [
  { value: 'ecommerce', labelKey: 'miniApps.templateEcommerce' },
  { value: 'loyalty', labelKey: 'miniApps.templateLoyalty' },
  { value: 'forms', labelKey: 'miniApps.templateForms' },
  { value: 'spin', labelKey: 'miniApps.templateSpin' },
  { value: 'webview', labelKey: 'miniApps.templateWebview' },
  { value: 'leaderboard', labelKey: 'miniApps.templateLeaderboard' },
  { value: 'profile', labelKey: 'miniApps.templateProfile' },
  { value: 'support', labelKey: 'miniApps.templateSupport' },
];

/**
 * Mini App Studio page: template-driven builder, live phone preview,
 * one-click chat menu button publishing, and per-app orders/forms viewers.
 * @returns {React.ReactElement} The Mini Apps page.
 */
export default function MiniAppsPage(): React.ReactElement {
  const { botId } = useParams();
  return botId ? <MiniAppsEditor key={botId} botId={botId} /> : <></>;
}

function MiniAppsEditor({ botId }: { botId: string }) {
  const { t, i18n } = useTranslation();
  const miniAppsDocsEntry = useMiniAppsDocsEntry();
  const { openDocs } = useModuleDocs();
  const [apps, setApps] = useState<MiniApp[]>([]);
  const [selected, setSelected] = useState<MiniApp | null>(null);
  const [params, setParams] = useSearchParams();
  const formRequested = params.get('create') === 'form';
  const [paymentsOpen, setPaymentsOpen] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [previewNonce, setPreviewNonce] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [publicBaseUrl, setPublicBaseUrl] = useState(
    (import.meta as unknown as { env?: { VITE_API_URL?: string } }).env?.VITE_API_URL ||
      window.location.origin,
  );

  const [drafts, setDrafts] = useState<Record<string, Record<string, unknown>>>({});
  const baseConfig = React.useRef<Record<string, string | null>>({});
  const [conflict, setConflict] = useState<MiniApp | null>(null);
  const [listState, setListState] = useState<'loading' | 'ready' | 'error'>('loading');
  const [savingConfig, setSavingConfig] = useState(false);
  const [published, setPublished] = useState<{ id: string; url: string } | null>(null);
  const draft = selected ? drafts[selected.id] : undefined;
  const unsavedGuard = useUnsavedGuard(Object.keys(drafts).length > 0);

  async function saveConfig() {
    if (!selected || !draft || savingConfig) return;
    setSavingConfig(true);
    try {
      const updated = await apiFetch<MiniApp>(`/api/bots/${botId}/mini-apps/${selected.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          config: draft,
          expectedConfigJson: baseConfig.current[selected.id],
        }),
      });
      setApps((list) => list.map((app) => (app.id === updated.id ? updated : app)));
      setSelected((current) => (current?.id === updated.id ? updated : current));
      setDrafts((current) => {
        if (current[updated.id] !== draft) return current;
        const next = { ...current };
        delete next[updated.id];
        return next;
      });
      baseConfig.current[updated.id] = updated.configJson;
      setPreviewNonce((n) => n + 1);
      setError(null);
    } catch (err) {
      setError(localizedErrorMessage(err));
      if (err instanceof ApiError && err.code === 'FORM_CHANGED') {
        const latest = await apiFetch<MiniApp[]>(`/api/bots/${botId}/mini-apps`).catch(() => []);
        setConflict(latest.find((row) => row.id === selected.id) ?? null);
      }
    } finally {
      setSavingConfig(false);
    }
  }

  const reload = useCallback(
    (preferredId?: string): void => {
      apiFetch<MiniApp[]>(`/api/bots/${botId}/mini-apps`)
        .then((list) => {
          setListState('ready');
          setApps(list);
          setSelected(
            (current) =>
              list.find((app) => app.id === (preferredId ?? current?.id)) ?? list[0] ?? null,
          );
        })
        .catch(() => setListState('error'));
    },
    [botId],
  );

  useEffect(() => {
    reload();
  }, [reload]);

  /**
   * Persists edits to the selected app.
   * @param {Record<string, unknown>} patch - Changed fields (API payload shape).
   * @returns {void}
   */
  function save(patch: Record<string, unknown>): void {
    if (!selected) return;
    apiFetch<MiniApp>(`/api/bots/${botId}/mini-apps/${selected.id}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    })
      .then(() => {
        if ('theme' in patch) setPreviewNonce((nonce) => nonce + 1);
        reload();
      })
      .catch((err: Error) => setError(localizedErrorMessage(err)));
  }

  /**
   * Publishes the selected app to the chat menu button.
   * @returns {void}
   */
  function publish(): void {
    if (!selected) return;
    apiFetch<{ menuUrl: string }>(`/api/bots/${botId}/mini-apps/${selected.id}/publish`, {
      method: 'POST',
      body: JSON.stringify({ publicBaseUrl }),
    })
      .then(({ menuUrl }) => {
        setError(null);
        setPublished({ id: selected.id, url: menuUrl });
      })
      .catch((err: Error) => setError(localizedErrorMessage(err)));
  }

  /**
   * Deletes the selected app after confirmation.
   * @returns {void}
   */
  function remove(): void {
    if (!selected) return;
    apiFetch(`/api/bots/${botId}/mini-apps/${selected.id}`, { method: 'DELETE' })
      .then(() => {
        setDeleteOpen(false);
        setDrafts((current) => {
          const next = { ...current };
          delete next[selected.id];
          return next;
        });
        setError(null);
        reload();
      })
      .catch((err: Error) => {
        setDeleteOpen(false);
        setError(localizedErrorMessage(err));
      });
  }

  return (
    <Box>
      <PageHeader
        title={t('nav.miniApps')}
        subtitle={t('miniApps.subtitle')}
        guide={miniAppsDocsEntry}
        onDocs={() => openDocs(miniAppsDocsEntry)}
        actions={
          <Stack direction="row" sx={{ gap: 1, flexWrap: 'wrap' }}>
            <Button onClick={() => setPaymentsOpen(true)}>{t('reliability.payments')}</Button>
            <Button variant="contained" startIcon={<AddIcon />} onClick={() => setCreateOpen(true)}>
              {t('actions.create')}
            </Button>
          </Stack>
        }
      />
      <Dialog open={paymentsOpen} maxWidth="lg" fullWidth onClose={() => setPaymentsOpen(false)}>
        <DialogTitle>{t('reliability.payments')}</DialogTitle>
        <DialogContent>
          {paymentsOpen && botId && <AppDataViewer botId={botId} key={botId} />}
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setPaymentsOpen(false)}>{t('actions.close')}</Button>
        </DialogActions>
      </Dialog>

      {error && (
        <Alert severity="error" sx={{ mb: 2 }}>
          {error}
        </Alert>
      )}

      {conflict && (
        <Dialog open onClose={() => setConflict(null)} aria-labelledby="form-changed-title">
          <DialogTitle id="form-changed-title">{t('errors.FORM_CHANGED')}</DialogTitle>
          <DialogActions>
            <Button
              onClick={() => {
                setDrafts((old) => {
                  const next = { ...old };
                  delete next[conflict.id];
                  return next;
                });
                setSelected(conflict);
                setPreviewNonce((nonce) => nonce + 1);
                setApps((list) => list.map((a) => (a.id === conflict.id ? conflict : a)));
                setConflict(null);
                setError(null);
              }}
            >
              {t('ux.useLatest')}
            </Button>
            <Button
              onClick={() => {
                baseConfig.current[conflict.id] = conflict.configJson;
                setConflict(null);
                setError(null);
              }}
            >
              {t('ux.keepDraft')}
            </Button>
          </DialogActions>
        </Dialog>
      )}
      {listState === 'error' && (
        <Alert
          severity="error"
          action={<Button onClick={() => reload()}>{t('actions.refresh')}</Button>}
        >
          {t('ux.listFailed')}
        </Alert>
      )}
      {listState === 'loading' && <Typography role="status">{t('common.loading')}</Typography>}
      {listState === 'ready' && (
        <Grid container spacing={3}>
          <Grid size={{ xs: 12, md: 7 }}>
            {apps.length === 0 ? (
              <Card>
                <EmptyState message={t('miniApps.empty')} />
              </Card>
            ) : (
              <Stack spacing={2}>
                <Stack direction="row" spacing={1} sx={{ flexWrap: 'wrap', gap: 1 }}>
                  {apps.map((app) => (
                    <Chip
                      key={app.id}
                      component="button"
                      type="button"
                      label={app.name.trim() || app.slug}
                      variant={selected?.id === app.id ? 'filled' : 'outlined'}
                      color="primary"
                      aria-pressed={selected?.id === app.id}
                      onClick={() => setSelected(app)}
                    />
                  ))}
                </Stack>

                {selected && (
                  <Card key={selected.id}>
                    <CardContent>
                      <Stack spacing={2}>
                        <Stack
                          direction="row"
                          sx={{
                            justifyContent: 'space-between',
                            alignItems: 'center',
                          }}
                        >
                          <Typography variant="subtitle2">{selected.title}</Typography>
                          <Stack
                            direction="row"
                            spacing={1}
                            sx={{
                              alignItems: 'center',
                            }}
                          >
                            <Typography
                              variant="caption"
                              sx={{
                                color: 'text.secondary',
                              }}
                            >
                              /tma/{selected.slug}
                            </Typography>
                            <Switch
                              size="small"
                              slotProps={{ input: { 'aria-label': t('status.active') } }}
                              checked={selected.isActive === 1}
                              onChange={(event) => save({ isActive: event.target.checked ? 1 : 0 })}
                            />
                          </Stack>
                        </Stack>

                        <TextField
                          key={'name/' + selected.name}
                          label={t('common.name')}
                          size="small"
                          defaultValue={selected.name.trim() || selected.slug}
                          onBlur={(event) => save({ name: event.target.value })}
                        />
                        <TextField
                          key={'title/' + selected.title}
                          label={t('common.title')}
                          size="small"
                          defaultValue={selected.title}
                          onBlur={(event) => save({ title: event.target.value })}
                        />
                        <VisualMiniAppConfigBuilder
                          templateType={selected.templateType}
                          config={draft ?? selected.config}
                          onChange={(config) => {
                            if (!draft) baseConfig.current[selected.id] = selected.configJson;
                            setDrafts((current) => ({ ...current, [selected.id]: config }));
                          }}
                        />
                        {draft && (
                          <Button variant="contained" disabled={savingConfig} onClick={saveConfig}>
                            {t('actions.save')}
                          </Button>
                        )}
                        {published?.id === selected.id && (
                          <Alert severity="success">
                            <a href={published.url} target="_blank" rel="noreferrer">
                              {t('guide.openApp')}
                            </a>
                          </Alert>
                        )}
                        <ThemeEditor theme={selected.theme} onChange={(theme) => save({ theme })} />
                        <TextField
                          label={t('miniApps.publicBaseUrl')}
                          size="small"
                          value={publicBaseUrl}
                          onChange={(event) => setPublicBaseUrl(event.target.value)}
                          helperText={t('miniApps.publishHint')}
                        />
                        <Stack direction="row" spacing={1}>
                          <Button
                            variant="contained"
                            startIcon={<PublishIcon />}
                            disabled={Boolean(draft) || savingConfig}
                            onClick={publish}
                          >
                            {t('guide.menuPublish')}
                          </Button>
                          <Button
                            color="error"
                            startIcon={<DeleteIcon />}
                            onClick={() => setDeleteOpen(true)}
                          >
                            {t('actions.delete')}
                          </Button>
                        </Stack>

                        <AppDataViewer botId={botId ?? ''} key={selected.id} app={selected} />
                      </Stack>
                    </CardContent>
                  </Card>
                )}
              </Stack>
            )}
          </Grid>

          <Grid size={{ xs: 12, md: 5 }}>
            <Card>
              <CardContent sx={{ display: 'flex', justifyContent: 'center', py: 3 }}>
                <PhonePreview
                  key={previewNonce}
                  url={
                    selected
                      ? `${publicBaseUrl}/tma/${selected.slug}/?preview=${previewNonce}&lang=${encodeURIComponent(i18n.language)}`
                      : ''
                  }
                  label={t(draft ? 'ux.savedPreview' : 'miniApps.preview')}
                />
              </CardContent>
            </Card>
          </Grid>
        </Grid>
      )}

      {unsavedGuard}
      <CreateMiniAppDialog
        key={formRequested ? 'forms' : 'general'}
        initialTemplate={formRequested ? 'forms' : 'ecommerce'}
        open={createOpen || formRequested}
        botId={botId ?? ''}
        onClose={() => {
          setCreateOpen(false);
          if (formRequested)
            setParams(
              (current) => {
                current.delete('create');
                return current;
              },
              { replace: true },
            );
        }}
        onCreated={reload}
      />

      <ConfirmDialog
        open={deleteOpen}
        title={t('miniApps.deleteTitle')}
        message={t('miniApps.deleteConfirm', { name: selected?.name ?? '' })}
        onConfirm={remove}
        onCancel={() => setDeleteOpen(false)}
      />
    </Box>
  );
}

/**
 * Branding editor for the selected app: writes themeJson overrides that the
 * TMA runtime applies as CSS variables (colors) plus a header logo.
 * @param {object} props - Component props.
 * @param {Record<string, unknown>} props.theme - Current theme overrides.
 * @param {(theme: Record<string, unknown>) => void} props.onChange - Persist callback.
 * @returns {React.ReactElement} The theme editor card section.
 */
function ThemeEditor({
  theme,
  onChange,
}: {
  theme: Record<string, unknown>;
  onChange: (theme: Record<string, unknown>) => void;
}): React.ReactElement {
  const { t } = useTranslation();
  const [draft, setDraft] = useState<Record<string, string>>({});

  useEffect(() => {
    setDraft({
      primaryColor: String(theme.primaryColor ?? ''),
      backgroundColor: String(theme.backgroundColor ?? ''),
      textColor: String(theme.textColor ?? ''),
      logoUrl: String(theme.logoUrl ?? ''),
    });
    // Re-seed when switching between apps (object identity changes).
  }, [theme]);

  /**
   * Saves one theme key, dropping empty values.
   * @param {string} key - Theme key.
   * @param {string} value - New value ('' clears the override).
   * @returns {void}
   */
  function persist(key: string, value: string): void {
    const next = { ...theme, [key]: value };
    if (!value) delete next[key];
    onChange(next);
  }

  const colorFields: Array<{ key: string; label: string }> = [
    { key: 'primaryColor', label: t('miniApps.themePrimary') },
    { key: 'backgroundColor', label: t('miniApps.themeBackground') },
    { key: 'textColor', label: t('miniApps.themeText') },
  ];

  return (
    <Box>
      <Typography variant="subtitle2" sx={{ mb: 1 }}>
        {t('miniApps.themeEditor')}
      </Typography>
      <Stack direction="row" spacing={2} sx={{ flexWrap: 'wrap', gap: 1 }}>
        {colorFields.map((field) => (
          <TextField
            key={field.key}
            label={field.label}
            size="small"
            type="color"
            value={draft[field.key] || '#000000'}
            sx={{ width: 140 }}
            onChange={(event) => setDraft({ ...draft, [field.key]: event.target.value })}
            onBlur={() => persist(field.key, draft[field.key] ?? '')}
          />
        ))}
        <TextField
          label={t('miniApps.themeLogo')}
          size="small"
          fullWidth
          placeholder="https://…/logo.png"
          value={draft.logoUrl ?? ''}
          onChange={(event) => setDraft({ ...draft, logoUrl: event.target.value })}
          onBlur={(event) => persist('logoUrl', event.target.value.trim())}
          helperText={t('miniApps.themeHelp')}
        />
      </Stack>
    </Box>
  );
}

/**
 * Orders and form submissions viewer for one Mini App.
 * @param {object} props - Component props.
 * @param {number} props.botId - Active bot id.
 * @param {MiniApp} props.app - Selected Mini App.
 * @returns {React.ReactElement} The viewer.
 */
function AppDataViewer({ botId, app }: { botId: string; app?: MiniApp }): React.ReactElement {
  const { t } = useTranslation();
  const [tab, setTab] = useState(!app ? 2 : app.templateType === 'forms' ? 1 : 0);
  const [page, setPage] = useState(0);
  const [unresolved, setUnresolved] = useState(true);
  const [history, setHistory] = useState<{
    checked: number;
    imported: number;
    nextOffset: number | null;
  } | null>(null);
  const [confirmCharge, setConfirmCharge] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const base = `/api/bots/${botId}/mini-apps`;
  const path =
    tab === 2
      ? `${base}/payments?unresolved=${unresolved ? 1 : 0}&page=${page}`
      : `${base}/${app?.id}/${tab === 1 ? 'forms' : 'orders'}?page=${page}`;
  const data = useApi<{ rows: Record<string, unknown>[]; total: number; retentionDays?: number }>(
    path,
  );
  const rows = data.data?.rows ?? [];
  const total = data.data?.total ?? 0;
  const days = data.data?.retentionDays ?? 0;
  const columns = [
    ['created_at', 'status', 'total_amount', 'currency', 'telegram_id', 'id', 'items_json'],
    ['at', 'telegramId', 'answers', 'id'],
    [
      'state',
      'reason',
      'totalAmount',
      'currency',
      'telegramId',
      'orderId',
      'chargeId',
      'createdAt',
    ],
  ][tab];
  async function scanHistory() {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      const offset = history?.nextOffset ?? 0;
      const result = await apiFetch<{
        checked: number;
        imported: number;
        nextOffset: number | null;
      }>(`${base}/payments/review`, {
        method: 'POST',
        body: JSON.stringify({ offset }),
      });
      setHistory({
        ...result,
        checked: offset + result.checked,
        imported: result.imported + (offset ? (history?.imported ?? 0) : 0),
      });
      setPage(0);
      setUnresolved(true);
      data.reload();
    } catch (e) {
      setError(localizedErrorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  async function action(chargeId?: string, checkedHistory = false) {
    if (busy) return;
    setError('');
    setBusy(true);
    try {
      if (chargeId) {
        const result = await apiFetch<{ state: string }>(`${base}/payments/retry`, {
          method: 'POST',
          body: JSON.stringify({ chargeId, checkedHistory }),
        });
        if (result.state !== 'paid') setError(t('reliability.mismatch'));
        data.reload();
      } else if (app) {
        await apiDownload(`${base}/${app.id}/forms?format=download`, app.slug + '.csv');
      }
    } catch (e) {
      setError(localizedErrorMessage(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <Box sx={{ pt: 1 }}>
      {app ? (
        <Tabs
          value={tab}
          onChange={(_, value: number) => {
            setTab(value);
            setPage(0);
            setError('');
          }}
          aria-label={t('miniApps.dataSectionsAria')}
        >
          <Tab label={t('miniApps.orders')} />
          <Tab label={t('miniApps.forms')} />
        </Tabs>
      ) : (
        <FormControlLabel
          label={t('reliability.review')}
          control={
            <Checkbox
              checked={unresolved}
              onChange={(_, value) => {
                setUnresolved(value);
                setPage(0);
                setError('');
              }}
            />
          }
        />
      )}
      <Stack direction="row" sx={{ my: 1, alignItems: 'center', flexWrap: 'wrap' }}>
        <Button size="small" onClick={data.reload}>
          {t('actions.refresh')}
        </Button>
        {tab === 2 && (
          <Button size="small" disabled={busy} onClick={() => void scanHistory()}>
            {t(history?.nextOffset ? 'reliability.nextHistory' : 'reliability.scanHistory')}
          </Button>
        )}
        {tab === 1 && !data.loading && !data.error && (
          <>
            <Button size="small" disabled={!total || busy} onClick={() => void action()}>
              {t('reliability.export')}
            </Button>
            <Typography variant="caption">
              {t(days ? 'reliability.retention' : 'reliability.keepAll', { total, days })}
            </Typography>
          </>
        )}
      </Stack>
      {tab === 2 && history && (
        <Alert severity="info" sx={{ mb: 1 }}>
          {t('reliability.historyResult', { checked: history.checked, imported: history.imported })}
        </Alert>
      )}
      <ConfirmDialog
        open={!!confirmCharge}
        title={t('reliability.reconcile')}
        message={t('reliability.confirmHistory', { id: confirmCharge ?? '' })}
        confirmLabel={t('reliability.reconcile')}
        onCancel={() => setConfirmCharge(null)}
        onConfirm={() => {
          if (confirmCharge) void action(confirmCharge, true);
          setConfirmCharge(null);
        }}
      />
      {(data.error || error) && <Alert severity="error">{data.error || error}</Alert>}
      {data.loading ? (
        <Typography role="status">{t('common.loading')}</Typography>
      ) : data.error ? null : rows.length === 0 ? (
        <Typography variant="body2">{t('common.empty')}</Typography>
      ) : (
        <Box sx={{ overflowX: 'auto' }}>
          <Table size="small">
            <TableHead>
              <TableRow>
                {tab === 2 && <TableCell>{t('common.actions')}</TableCell>}
                {columns.map((column) => (
                  <TableCell key={column}>{column}</TableCell>
                ))}
              </TableRow>
            </TableHead>
            <TableBody>
              {rows.slice(0, 25).map((row, index) => (
                <TableRow key={index}>
                  {tab === 2 && (
                    <TableCell>
                      {row.reason === 'REFUND_SEEN' && (
                        <Typography variant="caption">{t('reliability.refund')}</Typography>
                      )}
                      {row.state !== 'paid' && row.reason !== 'REFUND_SEEN' && (
                        <Button
                          size="small"
                          disabled={busy}
                          onClick={() =>
                            row.reason === 'HISTORY_REVIEW'
                              ? setConfirmCharge(String(row.chargeId))
                              : void action(String(row.chargeId))
                          }
                        >
                          {t('reliability.reconcile')}
                        </Button>
                      )}
                    </TableCell>
                  )}
                  {columns.map((column) => {
                    if (column === 'answers' && Array.isArray(row.fields))
                      return (
                        <TableCell key={column}>
                          {row.fields.map((field, index) => (
                            <Typography variant="body2" key={index}>
                              {String(field?.label ?? '')} · {String(field?.value ?? '')}
                            </Typography>
                          ))}
                        </TableCell>
                      );
                    const value =
                      tab === 2 &&
                      row.reason === 'ARCHIVED' &&
                      ['telegramId', 'totalAmount', 'orderId', 'currency'].includes(column)
                        ? '—'
                        : row[column];
                    const text =
                      typeof value === 'object' ? JSON.stringify(value) : String(value ?? '');
                    return (
                      <TableCell key={column}>
                        <Typography
                          variant="body2"
                          sx={{
                            minWidth: 90,
                            maxWidth: 320,
                            overflowWrap: 'anywhere',
                            whiteSpace: 'pre-wrap',
                          }}
                        >
                          {text}
                        </Typography>
                      </TableCell>
                    );
                  })}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Box>
      )}
      {(page > 0 || total > 25) && (
        <TablePagination
          component="div"
          rowsPerPageOptions={[25]}
          rowsPerPage={25}
          page={page}
          count={Math.max(page * 25 + 1, total)}
          onPageChange={(_, value) => setPage(value)}
        />
      )}
    </Box>
  );
}

/**
 * Create Mini App dialog with template picker.
 * @param {object} props - Component props.
 * @param {boolean} props.open - Visibility.
 * @param {number} props.botId - Active bot id.
 * @param {() => void} props.onClose - Closes the dialog.
 * @param {() => void} props.onCreated - Refresh callback.
 * @returns {React.ReactElement} The dialog.
 */
function CreateMiniAppDialog({
  open,
  initialTemplate,
  botId,
  onClose,
  onCreated,
}: {
  open: boolean;
  initialTemplate: string;
  botId: string;
  onClose: () => void;
  onCreated: (id: string) => void;
}): React.ReactElement {
  const { t } = useTranslation();
  const [name, setName] = useState('');
  const [customSlug, setSlug] = useState<string | null>(null);
  const suggestedSlug = name
    .toLowerCase()
    .replaceAll('ı', 'i')
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
  const [fallbackSlug, setFallbackSlug] = useState(() => Math.random().toString(36).slice(2, 10));
  const slug = customSlug ?? (suggestedSlug || (name.trim() ? 'app-' + fallbackSlug : ''));
  const [templateType, setTemplateType] = useState(initialTemplate);
  const [profileChat, setProfileChat] = useState('');
  const { connections } = useConnections();
  const profileGroups = connections.filter(
    (row) =>
      String(row.bot_id ?? row.botId) === botId &&
      (row.type === 'supergroup' || row.type === 'group') &&
      (row.is_active ?? row.isActive),
  );
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const theme = useTheme();
  const compactDialogs = useMediaQuery(theme.breakpoints.down('sm'));

  /**
   * Creates the Mini App.
   * @returns {void}
   */
  function create(): void {
    setBusy(true);
    setError(null);
    const sampleConfig =
      templateType === 'profile' ? { chatId: profileChat } : sampleConfigFor(templateType, t);
    apiFetch<MiniApp>(`/api/bots/${botId}/mini-apps`, {
      method: 'POST',
      body: JSON.stringify({ name, slug, templateType, title: name, config: sampleConfig }),
    })
      .then((app) => {
        onCreated(app.id);
        onClose();
        setName('');
        setSlug(null);
        setFallbackSlug(Math.random().toString(36).slice(2, 10));
      })
      .catch((err: Error) => setError(localizedErrorMessage(err)))
      .finally(() => setBusy(false));
  }

  return (
    <Dialog
      open={open}
      onClose={onClose}
      maxWidth="sm"
      fullWidth
      fullScreen={compactDialogs}
      aria-labelledby="create-mini-app-title"
    >
      <DialogTitle id="create-mini-app-title">
        {t(initialTemplate === 'forms' ? 'features.form' : 'miniApps.addTitle')}
      </DialogTitle>
      <DialogContent>
        <Stack spacing={2} sx={{ pt: 1 }}>
          <TextField
            label={t('common.name')}
            error={Boolean(name && !name.trim())}
            helperText={name && !name.trim() ? t('errors.APP_NAME_REQUIRED') : undefined}
            value={name}
            onChange={(event) => setName(event.target.value)}
            fullWidth
            size="small"
          />
          <TextField
            label={t('miniApps.slug')}
            value={slug}
            onChange={(event) => setSlug(event.target.value)}
            helperText={t('miniApps.slugHint')}
            fullWidth
            size="small"
          />
          <TextField
            select
            label={t('miniApps.template')}
            value={templateType}
            onChange={(event) => setTemplateType(event.target.value)}
            fullWidth
            size="small"
          >
            {TEMPLATES.map((template) => (
              <MenuItem key={template.value} value={template.value}>
                {t(template.labelKey)}
              </MenuItem>
            ))}
          </TextField>
          {templateType === 'profile' && (
            <TextField
              select
              required
              value={profileChat}
              label={t('miniApps.profileGroup')}
              onChange={(event) => setProfileChat(event.target.value)}
            >
              {profileGroups.map((row) => (
                <MenuItem value={row.chat_id ?? row.chatId} key={row.id}>
                  {row.title}
                </MenuItem>
              ))}
            </TextField>
          )}
          {error && <Alert severity="error">{error}</Alert>}
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>{t('actions.cancel')}</Button>
        <Button
          variant="contained"
          disabled={
            !name.trim() || !slug.trim() || busy || (templateType === 'profile' && !profileChat)
          }
          onClick={create}
        >
          {t('actions.create')}
        </Button>
      </DialogActions>
    </Dialog>
  );
}

/**
 * Sample starter configuration for a template type.
 * @param {string} templateType - Template key.
 * @returns {Record<string, unknown>} Starter config object.
 */
function sampleConfigFor(templateType: string, t: TFunction): Record<string, unknown> {
  switch (templateType) {
    case 'ecommerce':
      return {
        products: [
          {
            id: 'p1',
            title: 'Sample Product',
            price: 25,
            category: 'All',
            description: 'Starter product entry',
          },
        ],
      };
    case 'loyalty':
      return {
        tiers: [
          { name: 'Bronze', minPoints: 0 },
          { name: 'Silver', minPoints: 500 },
        ],
        botUsername: '',
      };
    case 'forms':
      return {
        fields: [
          { label: t('guide.fullName'), type: 'text', required: true },
          { label: t('visual.typePhone'), type: 'phone', required: true },
        ],
      };
    case 'spin':
      return {
        prizes: [
          { label: '10 points', points: 10, weight: 50 },
          { label: '50 points', points: 50, weight: 10 },
          { label: 'Try again', points: 0, weight: 40 },
        ],
      };
    case 'webview':
      return { url: 'https://example.com' };
    case 'leaderboard':
      return {};
    case 'support':
      return { greeting: 'Describe your issue and our team will reply here or in the bot chat.' };
    default:
      return {};
  }
}
