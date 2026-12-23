import { useSearchParams } from 'react-router-dom';
import ModuleGuide from '../../components/ModuleGuide';
import { useStudioForm, useFormField, z } from '../../hooks/useStudioForm';
import { useResource } from '../../services/query';
import React, { useState } from 'react';
import {
  Alert,
  Box,
  Button,
  Card,
  CardContent,
  Checkbox,
  FormControlLabel,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Chip,
  IconButton,
  Stack,
  Tab,
  Table,
  TableContainer,
  TableBody,
  TableCell,
  TableHead,
  TableRow,
  Tabs,
  TextField,
  Typography,
} from '@mui/material';
import AddIcon from '@mui/icons-material/Add';
import DeleteIcon from '@mui/icons-material/Delete';
import ContentCopyIcon from '@mui/icons-material/ContentCopy';
import { useTranslation } from 'react-i18next';
import { command } from '../../services/query';
import PageHeader from '../../components/ui/PageHeader';
import ConfirmDialog from '../../components/ui/ConfirmDialog';
import DataTable, { type Column } from '../../components/ui/DataTable';
import { useSnackbar } from '../../context/SnackbarContext';
import { ConnectionSelect, NoConnectionsNotice } from '../../components/ConnectionSelect';
import { useConnections } from '../../context/ConnectionsContext';
import type { ModuleEntry } from '../../registry/modules';
import { formatDateTime } from '../../utils/format';
import { localizedErrorMessage } from '../../utils/errors';

const failedOnlySchema = z.object({ failedOnly: z.boolean() });
const outFormMethodsSchema = z.object({
  outForm: z.object({ url: z.string().trim().min(1), secret: z.string(), events: z.string() }),
});
const inFormMethodsSchema = z.object({
  inForm: z.object({
    targetChatId: z.union([z.number(), z.string().min(1)]),
    template: z.string().min(1),
  }),
});

/**
 * Outgoing webhook endpoint row.
 * @interface WebhookEndpoint
 * @property {string} id - Endpoint id.
 * @property {string} url - Target URL.
 * @property {string[]} events - Subscribed events (empty = all).
 */
interface WebhookEndpoint {
  id: string;
  url: string;
  hasSecret: boolean;
  needsRotation: boolean;
  events: string[];
}

/**
 * Inbound hook action row.
 * @interface InboundHook
 * @property {string} hookId - URL path segment.
 * @property {number | string} targetChatId - Message destination chat.
 * @property {string} template - Message template.
 */
interface InboundHook {
  hookId: string;
  hasSecret: boolean;
  needsRotation: boolean;
  targetChatId: number | string;
  template: string;
}

interface DeliveryLog {
  id: string;
  endpointId: string;
  eventId: string;
  event: string;
  status: number | 'error';
  attempts: number;
  state: 'delivered' | 'failed' | 'pending';
  at: string;
  nextAttemptAt: string;
}

/**
 * Webhooks Hub page: outgoing endpoint management, inbound hook creation,
 * and the delivery log.
 * @param {object} props - Component props.
 * @param {number} props.botId - Active bot id.
 * @param {ModuleEntry} props.module - Webhooks catalog entry.
 * @returns {React.ReactElement} The page.
 */
export default function WebhooksPage(props: { botId: string; module: ModuleEntry }) {
  return <HookSettings key={props.botId} {...props} />;
}

function HookSettings({
  botId,
  module,
}: {
  botId: string;
  module: ModuleEntry;
}): React.ReactElement {
  const { t } = useTranslation();
  const { showSuccess, showError } = useSnackbar();
  const { connections, loading: connectionsLoading } = useConnections();
  const [params, setParams] = useSearchParams();
  const tabs = ['outgoing', 'inbound', 'deliveries'];
  const tab = Math.max(0, tabs.indexOf(params.get('tab') ?? ''));
  function setTab(index: number) {
    const next = new URLSearchParams(params);
    next.delete('page');
    if (index) next.set('tab', tabs[index]);
    else next.delete('tab');
    setParams(next);
  }

  const [issued, setIssued] = useState<{ secret: string; id: string } | null>(null);
  const [rotating, setRotating] = useState<{ kind: 'inbound' | 'endpoints'; id: string } | null>(
    null,
  );
  const failedOnlyFormState = useStudioForm(() => ({ failedOnly: false }), failedOnlySchema);
  const [failedOnly, setFailedOnly] = useFormField(failedOnlyFormState, 'failedOnly');
  const page =
    tab === 2 ? z.coerce.number().int().min(0).max(100000).catch(0).parse(params.get('page')) : 0;
  function setPage(index: number) {
    const next = new URLSearchParams(params);
    if (index) next.set('page', String(index));
    else next.delete('page');
    setParams(next, { replace: true });
  }
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const outFormMethods = useStudioForm(
    () => ({ outForm: { url: '', secret: '', events: '' } }),
    outFormMethodsSchema,
  );
  const [outForm, setOutForm] = useFormField(outFormMethods, 'outForm');
  const inFormMethods = useStudioForm(
    () => ({ inForm: { targetChatId: '', template: 'Event: {payload.event}' } }),
    inFormMethodsSchema,
  );
  const [inForm, setInForm] = useFormField(inFormMethods, 'inForm');

  const [deletingEndpoint, setDeletingEndpoint] = useState<WebhookEndpoint | null>(null);
  const [deletingInbound, setDeletingInbound] = useState<InboundHook | null>(null);

  const STANDARD_EVENTS = [
    'order_created',
    'form_submitted',
    'support_message',
    'order_paid',
    'points_updated',
  ];

  function toggleEvent(evt: string): void {
    const current = outForm.events
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    const updated = current.includes(evt) ? current.filter((e) => e !== evt) : [...current, evt];
    setOutForm({ ...outForm, events: updated.join(', ') });
  }

  const deliveries = useResource<DeliveryLog[]>(
    tab === 2 ? `/api/bots/${botId}/webhooks/log?failed=${failedOnly ? 1 : 0}&page=${page}` : null,
  );
  const log = deliveries.data ?? [];
  const incoming = useResource<InboundHook[]>(`/api/bots/${botId}/webhooks/inbound`);
  const inbound = incoming.data ?? [];
  const outgoing = useResource<WebhookEndpoint[]>(`/api/bots/${botId}/webhooks/endpoints`);
  const endpoints = outgoing.data ?? [];
  const queryState = [outgoing, incoming, deliveries][tab];
  const reload = () => {
    outgoing.reload();
    incoming.reload();
    deliveries.reload();
  };
  /**
   * Creates an outgoing endpoint.
   * @returns {void}
   */
  function createEndpoint(): void {
    const events = outForm.events
      .split(',')
      .map((x) => x.trim())
      .filter(Boolean);
    if (saving) return;
    setError(null);
    setSaving(true);
    command<{ secret: string; id: string }>(`/api/bots/${botId}/webhooks/endpoints`, {
      method: 'POST',
      body: JSON.stringify({ url: outForm.url, secret: outForm.secret, events }),
    })
      .then((result) => {
        setIssued({ id: result.id, secret: result.secret });
        showSuccess(t('webhooks.endpointCreated'));
        if (JSON.stringify(outFormMethods.getValues('outForm')) === JSON.stringify(outForm))
          outFormMethods.reset();
        reload();
      })
      .catch((err: Error) => {
        setError(localizedErrorMessage(err));
        showError(localizedErrorMessage(err));
      })
      .finally(() => setSaving(false));
  }

  /**
   * Creates an inbound hook action.
   * @returns {void}
   */
  function createInbound(): void {
    if (saving) return;
    setError(null);
    setSaving(true);
    command<{ secret: string; hookId: string }>(`/api/bots/${botId}/webhooks/inbound`, {
      method: 'POST',
      body: JSON.stringify({
        targetChatId: inForm.targetChatId,
        template: inForm.template,
      }),
    })
      .then((result) => {
        setIssued({ id: result.hookId, secret: result.secret });
        showSuccess(t('webhooks.inboundCreated'));
        if (JSON.stringify(inFormMethods.getValues('inForm')) === JSON.stringify(inForm))
          inFormMethods.reset();
        reload();
      })
      .catch((err: Error) => {
        setError(localizedErrorMessage(err));
        showError(localizedErrorMessage(err));
      })
      .finally(() => setSaving(false));
  }

  async function rotate() {
    if (!rotating || saving) return;
    setSaving(true);
    setError(null);
    const { kind, id } = rotating;
    setRotating(null);
    try {
      const { secret } = await command<{ secret: string }>(
        `/api/bots/${botId}/webhooks/${kind}/${id}/rotate`,
        { method: 'POST' },
      );
      setIssued({ id, secret });
      reload();
    } catch (err) {
      showError(localizedErrorMessage(err));
    } finally {
      setSaving(false);
    }
  }
  async function retry(id: string) {
    try {
      await command(`/api/bots/${botId}/webhooks/log/${id}/retry`, { method: 'POST' });
      deliveries.reload();
    } catch (err) {
      showError(localizedErrorMessage(err));
    }
  }
  async function copy(text: string) {
    try {
      await navigator.clipboard.writeText(text);
      showSuccess(t('reliability.copied'));
    } catch (err) {
      showError(localizedErrorMessage(err));
    }
  }
  function confirmDeleteEndpoint(): void {
    if (!deletingEndpoint) return;
    command(`/api/bots/${botId}/webhooks/endpoints/${deletingEndpoint.id}`, { method: 'DELETE' })
      .then(() => {
        showSuccess(t('webhooks.endpointDeleted'));
        setDeletingEndpoint(null);
        reload();
      })
      .catch((err: Error) => showError(localizedErrorMessage(err)));
  }

  function confirmDeleteInbound(): void {
    if (!deletingInbound) return;
    command(`/api/bots/${botId}/webhooks/inbound/${deletingInbound.hookId}`, { method: 'DELETE' })
      .then(() => {
        showSuccess(t('webhooks.inboundDeleted'));
        setDeletingInbound(null);
        reload();
      })
      .catch((err: Error) => showError(localizedErrorMessage(err)));
  }

  return (
    <Box>
      <PageHeader
        title={module.name}
        subtitle={module.description}
        guide={module && <ModuleGuide entry={module} key={module.key} />}
      />
      <Dialog open={!!issued} aria-labelledby="key-issued" maxWidth="sm">
        <DialogTitle id="key-issued">{t('webhooks.keyOnce')}</DialogTitle>
        <DialogContent>
          <Typography sx={{ overflowWrap: 'anywhere' }}>{issued?.id}</Typography>
          <Typography
            component="code"
            sx={{ display: 'block', userSelect: 'all', overflowWrap: 'anywhere', my: 2 }}
          >
            {issued?.secret}
          </Typography>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setIssued(null)}>{t('actions.close')}</Button>
          <Button
            variant="contained"
            startIcon={<ContentCopyIcon />}
            onClick={() => issued && void copy(issued.secret)}
          >
            {t('reliability.copy')}
          </Button>
        </DialogActions>
      </Dialog>
      <ConfirmDialog
        open={!!rotating}
        title={t('webhooks.rotate')}
        message={t('webhooks.rotationNotice')}
        confirmLabel={t('webhooks.rotate')}
        onConfirm={() => void rotate()}
        onCancel={() => setRotating(null)}
      />
      {error && (
        <Alert severity="error" sx={{ mb: 2 }}>
          {error}
        </Alert>
      )}

      <Tabs
        value={tab}
        onChange={(_event, value: number) => setTab(value)}
        sx={{ mb: 2 }}
        aria-label={t('webhooks.sectionsAria')}
        variant="scrollable"
        scrollButtons="auto"
        allowScrollButtonsMobile
      >
        <Tab label={t('webhooks.tabOutgoing')} />
        <Tab label={t('webhooks.tabInbound')} />
        <Tab label={t('webhooks.tabDeliveryLog')} />
      </Tabs>

      {queryState.error && (
        <Alert
          severity="error"
          action={<Button onClick={queryState.reload}>{t('actions.refresh')}</Button>}
        >
          {t('ux.listFailed')}
        </Alert>
      )}
      {queryState.loading && <Typography role="status">{t('common.loading')}</Typography>}
      {tab === 0 && !queryState.error && !queryState.loading && (
        <Stack spacing={2}>
          <Card>
            <CardContent>
              <Stack spacing={2} sx={{ maxWidth: 520 }}>
                <TextField
                  label={t('webhooks.targetUrl')}
                  size="small"
                  value={outForm.url}
                  onChange={(event) => setOutForm({ ...outForm, url: event.target.value })}
                />
                <details>
                  <summary>{t('guide.moreSettings')}</summary>
                  <Stack spacing={2}>
                    <TextField
                      label={t('webhooks.signingSecret')}
                      type="password"
                      autoComplete="new-password"
                      size="small"
                      value={outForm.secret}
                      onChange={(event) => setOutForm({ ...outForm, secret: event.target.value })}
                      helperText={t('webhooks.signingSecretHelp')}
                    />
                    <TextField
                      label={t('webhooks.eventsLabel')}
                      size="small"
                      value={outForm.events}
                      onChange={(event) => setOutForm({ ...outForm, events: event.target.value })}
                      helperText={t('webhooks.eventsHelp')}
                    />
                  </Stack>
                </details>
                <Box>
                  <Typography
                    variant="caption"
                    sx={{
                      color: 'text.secondary',
                      mb: 0.5,
                      display: 'block',
                    }}
                  >
                    {t('webhooks.quickAddEvents')}
                  </Typography>
                  <Stack direction="row" spacing={0.5} sx={{ flexWrap: 'wrap', gap: 0.5 }}>
                    {STANDARD_EVENTS.map((evt) => (
                      <Chip
                        key={evt}
                        size="small"
                        label={t('ux.events.' + evt, { defaultValue: evt })}
                        clickable
                        onClick={() => toggleEvent(evt)}
                        color={outForm.events.includes(evt) ? 'primary' : 'default'}
                      />
                    ))}
                  </Stack>
                </Box>
                <Box>
                  <Button
                    variant="contained"
                    startIcon={<AddIcon />}
                    disabled={saving || !outForm.url}
                    onClick={createEndpoint}
                  >
                    {t('actions.create')}
                  </Button>
                </Box>
              </Stack>
            </CardContent>
          </Card>
          <Card>
            <TableContainer sx={{ overflowX: 'auto' }}>
              <Table size="small" aria-label={t('webhooks.recordsAria')}>
                <TableHead>
                  <TableRow>
                    <TableCell>{t('webhooks.url')}</TableCell>
                    <TableCell>{t('webhooks.events')}</TableCell>
                    <TableCell align="right">{t('common.actions')}</TableCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {endpoints.map((endpoint) => (
                    <TableRow key={endpoint.id}>
                      <TableCell>
                        <Typography variant="body2" noWrap sx={{ maxWidth: 360 }}>
                          {endpoint.url}
                        </Typography>
                        <Typography variant="caption" sx={{ overflowWrap: 'anywhere' }}>
                          {endpoint.id}
                        </Typography>
                        {endpoint.needsRotation && (
                          <Alert severity="warning">{t('webhooks.weakKey')}</Alert>
                        )}
                      </TableCell>
                      <TableCell>
                        {endpoint.events.length === 0 ? (
                          <Chip size="small" label={t('webhooks.allEvents')} />
                        ) : (
                          <Stack direction="row" spacing={0.5}>
                            {endpoint.events.map((event) => (
                              <Chip
                                key={event}
                                size="small"
                                label={t('ux.events.' + event, { defaultValue: event })}
                              />
                            ))}
                          </Stack>
                        )}
                      </TableCell>
                      <TableCell align="right">
                        <Button
                          size="small"
                          disabled={saving}
                          onClick={() => setRotating({ kind: 'endpoints', id: endpoint.id })}
                        >
                          {t('webhooks.rotate')}
                        </Button>
                        <IconButton
                          aria-label={t('actions.delete')}
                          size="small"
                          onClick={() => setDeletingEndpoint(endpoint)}
                        >
                          <DeleteIcon fontSize="small" />
                        </IconButton>
                      </TableCell>
                    </TableRow>
                  ))}
                  {endpoints.length === 0 && (
                    <TableRow>
                      <TableCell colSpan={3}>
                        <Typography
                          align="center"
                          sx={{
                            color: 'text.secondary',
                            py: 2,
                          }}
                        >
                          {t('common.empty')}
                        </Typography>
                      </TableCell>
                    </TableRow>
                  )}
                </TableBody>
              </Table>
            </TableContainer>
          </Card>
        </Stack>
      )}

      {tab === 1 && !queryState.error && !queryState.loading && (
        <Stack spacing={2}>
          {!connectionsLoading && connections.length === 0 && <NoConnectionsNotice />}
          <Card>
            <CardContent>
              <Stack spacing={2} sx={{ maxWidth: 520 }}>
                <ConnectionSelect
                  label={t('webhooks.targetChat')}
                  value={inForm.targetChatId}
                  onChange={(value) => setInForm({ ...inForm, targetChatId: value })}
                  helperText={t('webhooks.targetChatHelp')}
                />
                <TextField
                  label={t('webhooks.messageTemplate')}
                  size="small"
                  multiline
                  minRows={2}
                  value={inForm.template}
                  onChange={(event) => setInForm({ ...inForm, template: event.target.value })}
                  helperText={t('webhooks.messageTemplateHelp')}
                />
                <Box>
                  <Button
                    variant="contained"
                    startIcon={<AddIcon />}
                    disabled={saving || !inForm.targetChatId}
                    onClick={createInbound}
                  >
                    {t('actions.create')}
                  </Button>
                </Box>
              </Stack>
            </CardContent>
          </Card>
          <Card>
            <TableContainer sx={{ overflowX: 'auto' }}>
              <Table size="small" aria-label={t('webhooks.recordsAria')}>
                <TableHead>
                  <TableRow>
                    <TableCell>{t('webhooks.receiverUrl')}</TableCell>
                    <TableCell>{t('webhooks.targetChat')}</TableCell>
                    <TableCell align="right">{t('common.actions')}</TableCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {inbound.map((hook) => (
                    <TableRow key={hook.hookId}>
                      <TableCell>
                        <Stack
                          direction="row"
                          spacing={1}
                          sx={{
                            alignItems: 'center',
                          }}
                        >
                          <Typography
                            variant="body2"
                            noWrap
                            sx={{
                              fontFamily: 'monospace',
                            }}
                          >
                            /api/hooks/{botId}/{hook.hookId}
                          </Typography>
                          <IconButton
                            size="small"
                            aria-label={t('webhooks.receiverUrl')}
                            onClick={() => void copy(`/api/hooks/${botId}/${hook.hookId}`)}
                          >
                            <ContentCopyIcon fontSize="small" />
                          </IconButton>
                        </Stack>
                        {hook.needsRotation && (
                          <Alert severity="warning">{t('webhooks.weakInboundKey')}</Alert>
                        )}
                      </TableCell>
                      <TableCell>{hook.targetChatId}</TableCell>
                      <TableCell align="right">
                        <Button
                          size="small"
                          disabled={saving}
                          onClick={() => setRotating({ kind: 'inbound', id: hook.hookId })}
                        >
                          {t('webhooks.rotate')}
                        </Button>
                        <IconButton
                          aria-label={t('actions.delete')}
                          size="small"
                          onClick={() => setDeletingInbound(hook)}
                        >
                          <DeleteIcon fontSize="small" />
                        </IconButton>
                      </TableCell>
                    </TableRow>
                  ))}
                  {inbound.length === 0 && (
                    <TableRow>
                      <TableCell colSpan={3}>
                        <Typography
                          align="center"
                          sx={{
                            color: 'text.secondary',
                            py: 2,
                          }}
                        >
                          {t('common.empty')}
                        </Typography>
                      </TableCell>
                    </TableRow>
                  )}
                </TableBody>
              </Table>
            </TableContainer>
          </Card>
        </Stack>
      )}

      {tab === 2 && !queryState.error && !queryState.loading && (
        <Card sx={{ p: 1 }}>
          <Stack direction="row" sx={{ alignItems: 'center', flexWrap: 'wrap' }}>
            <FormControlLabel
              control={
                <Checkbox
                  checked={failedOnly}
                  onChange={(_, checked) => {
                    setFailedOnly(checked);
                    setPage(0);
                  }}
                />
              }
              label={t('webhooks.onlyFailed')}
            />
            <Button onClick={deliveries.reload}>{t('actions.refresh')}</Button>
            <Button disabled={!page} onClick={() => setPage(page - 1)}>
              {t('reliability.previous')}
            </Button>
            <Button disabled={log.length < 100} onClick={() => setPage(page + 1)}>
              {t('reliability.next')}
            </Button>
          </Stack>
          <DataTable<DeliveryLog>
            rows={log}
            columns={
              [
                {
                  id: 'event',
                  label: t('webhooks.eventCol'),
                  render: (r) => (
                    <>
                      {r.event}
                      <Typography variant="caption" sx={{ display: 'block' }}>
                        {r.eventId}
                      </Typography>
                    </>
                  ),
                },
                { id: 'endpointId', label: t('webhooks.endpoint') },
                { id: 'attempts', label: t('webhooks.attempts') },
                {
                  id: 'status',
                  label: t('common.status'),
                  render: (r) => (
                    <Chip
                      size="small"
                      color={
                        r.state === 'failed'
                          ? 'error'
                          : r.state === 'pending'
                            ? 'warning'
                            : 'success'
                      }
                      label={
                        t('webhooks.' + r.state) +
                        (typeof r.status === 'number' ? ' · ' + r.status : '')
                      }
                    />
                  ),
                },
                { id: 'at', label: t('webhooks.time'), render: (r) => formatDateTime(r.at) },
                {
                  id: 'id',
                  label: t('common.actions'),
                  render: (r) =>
                    r.state === 'failed' ? (
                      <Button onClick={() => void retry(r.id)}>{t('reliability.retry')}</Button>
                    ) : r.state === 'pending' ? (
                      formatDateTime(r.nextAttemptAt)
                    ) : null,
                },
              ] satisfies Column<DeliveryLog>[]
            }
            keyField="id"
            ariaLabel={t('webhooks.recordsAria')}
          />
        </Card>
      )}

      <ConfirmDialog
        open={Boolean(deletingEndpoint)}
        title={t('actions.delete')}
        message={t('webhooks.deleteEndpointConfirm', { url: deletingEndpoint?.url ?? '' })}
        onConfirm={confirmDeleteEndpoint}
        onCancel={() => setDeletingEndpoint(null)}
      />

      <ConfirmDialog
        open={Boolean(deletingInbound)}
        title={t('actions.delete')}
        message={t('webhooks.deleteInboundConfirm')}
        onConfirm={confirmDeleteInbound}
        onCancel={() => setDeletingInbound(null)}
      />
    </Box>
  );
}
