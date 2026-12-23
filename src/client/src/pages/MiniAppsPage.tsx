import { useResource, studioClient, resourceKey } from '../services/query';
import ModuleGuide from '../components/ModuleGuide';
import { CreateMiniAppDialog } from './mini-apps/CreateMiniAppDialog';
import { AppDataViewer } from './mini-apps/AppDataViewer';
import { ThemeEditor } from './mini-apps/ThemeEditor';
import { type MiniApp } from './mini-apps/catalog';
import { useStudioForm, useFormField, z } from '../hooks/useStudioForm';

import { useUnsavedGuard } from '../hooks/useUnsavedGuard';

import React, { useState } from 'react';
import { useParams, useSearchParams } from 'react-router-dom';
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
  Grid,
  Stack,
  Switch,
  TextField,
  Typography,
} from '@mui/material';
import AddIcon from '@mui/icons-material/Add';
import DeleteIcon from '@mui/icons-material/Delete';
import PublishIcon from '@mui/icons-material/Publish';
import { useTranslation } from 'react-i18next';
import { ApiError, command, read } from '../services/query';
import PageHeader from '../components/ui/PageHeader';
import PhonePreview from '../components/PhonePreview';
import ConfirmDialog from '../components/ui/ConfirmDialog';
import VisualMiniAppConfigBuilder from '../components/VisualMiniAppConfigBuilder';
import { EmptyState } from '../components/ui/Feedback';
import { useMiniAppsDocsEntry } from '../registry/localize';
import { localizedErrorMessage } from '../utils/errors';

const publishFormSchema = z.object({ publicBaseUrl: z.url({ protocol: /^https?$/ }) });
const draftsSchema = z.object({ drafts: z.record(z.string(), z.unknown()) });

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
  const path = `/api/bots/${botId}/mini-apps`;
  const list = useResource<MiniApp[]>(path);
  const apps = list.data ?? [];
  const [params, setParams] = useSearchParams();
  const [selection, setSelection] = useState<string | undefined>(
    () => params.get('app') ?? undefined,
  );
  const selected = apps.find((app) => app.id === selection) ?? apps[0] ?? null;
  const listState = list.loading ? 'loading' : list.error && !list.data ? 'error' : 'ready';
  function replaceApp(updated: MiniApp) {
    studioClient.setQueryData<MiniApp[]>(resourceKey(path), (rows) =>
      rows?.map((row) => (row.id === updated.id ? updated : row)),
    );
  }
  const formRequested = params.get('create') === 'form';
  const [paymentsOpen, setPaymentsOpen] = useState(() => params.get('view') === 'payments');
  const [createOpen, setCreateOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [previewNonce, setPreviewNonce] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const publishForm = useStudioForm(
    () => ({ publicBaseUrl: (import.meta.env.VITE_API_URL as string) || window.location.origin }),
    publishFormSchema,
  );
  const [publicBaseUrl, setPublicBaseUrl] = useFormField(publishForm, 'publicBaseUrl');

  const draftsFormState = useStudioForm(
    () => ({ drafts: {} as Record<string, Record<string, unknown>> }),
    draftsSchema,
  );
  const [drafts, setDrafts] = useFormField(draftsFormState, 'drafts');
  const baseConfig = React.useRef<Record<string, string | null>>({});
  const [conflict, setConflict] = useState<MiniApp | null>(null);
  const [savingConfig, setSavingConfig] = useState(false);
  const [published, setPublished] = useState<{ id: string; url: string } | null>(null);
  const draft = selected ? drafts[selected.id] : undefined;
  const unsavedGuard = useUnsavedGuard(Object.keys(drafts).length > 0);

  async function saveConfig() {
    if (!selected || !draft || savingConfig) return;
    setSavingConfig(true);
    try {
      const updated = await command<MiniApp>(`/api/bots/${botId}/mini-apps/${selected.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          config: draft,
          expectedConfigJson: baseConfig.current[selected.id],
        }),
      });
      replaceApp(updated);
      setDrafts((current) => {
        if (JSON.stringify(current[updated.id]) !== JSON.stringify(draft)) return current;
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
        const latest = await read<MiniApp[]>(`/api/bots/${botId}/mini-apps`).catch(() => []);
        setConflict(latest.find((row) => row.id === selected.id) ?? null);
      }
    } finally {
      setSavingConfig(false);
    }
  }

  /**
   * Persists edits to the selected app.
   * @param {Record<string, unknown>} patch - Changed fields (API payload shape).
   * @returns {void}
   */
  function save(patch: Record<string, unknown>): void {
    if (!selected) return;
    command<MiniApp>(`/api/bots/${botId}/mini-apps/${selected.id}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    })
      .then(() => {
        if ('theme' in patch) setPreviewNonce((nonce) => nonce + 1);
      })
      .catch((err: Error) => setError(localizedErrorMessage(err)));
  }

  /**
   * Publishes the selected app to the chat menu button.
   * @returns {void}
   */
  function publish(): void {
    if (!selected || publishForm.formState.errors.publicBaseUrl) return;
    command<{ menuUrl: string }>(`/api/bots/${botId}/mini-apps/${selected.id}/publish`, {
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
    command(`/api/bots/${botId}/mini-apps/${selected.id}`, { method: 'DELETE' })
      .then(() => {
        setDeleteOpen(false);
        setDrafts((current) => {
          const next = { ...current };
          delete next[selected.id];
          return next;
        });
        setError(null);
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
        guide={
          miniAppsDocsEntry && <ModuleGuide entry={miniAppsDocsEntry} key={miniAppsDocsEntry.key} />
        }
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
          {paymentsOpen && botId && (
            <AppDataViewer botId={botId} key={botId} showAll={params.get('scope') === 'all'} />
          )}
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
                setSelection(conflict.id);
                setPreviewNonce((nonce) => nonce + 1);
                replaceApp(conflict);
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
      {list.error && (
        <Alert
          severity="error"
          action={<Button onClick={list.reload}>{t('actions.refresh')}</Button>}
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
                      onClick={() => setSelection(app.id)}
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
                          key={selected.id}
                          botId={botId}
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
                          error={!!publishForm.formState.errors.publicBaseUrl}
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
        onCreated={setSelection}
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
