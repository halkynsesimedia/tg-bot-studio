import { ScheduledPlans, snapshot } from './ScheduledPlans';
import { Paper } from '@mui/material';
import { Link as RouterLink } from 'react-router-dom';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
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
  FormControlLabel,
  IconButton,
  MenuItem,
  Stack,
  Switch,
  TextField,
  Tooltip,
  Typography,
  useMediaQuery,
  useTheme,
} from '@mui/material';
import AddIcon from '@mui/icons-material/Add';
import EditIcon from '@mui/icons-material/Edit';
import DeleteIcon from '@mui/icons-material/Delete';
import RefreshIcon from '@mui/icons-material/Refresh';
import ArrowUpwardIcon from '@mui/icons-material/ArrowUpward';
import ArrowDownwardIcon from '@mui/icons-material/ArrowDownward';
import PlayArrowIcon from '@mui/icons-material/PlayArrow';
import ContentCopyIcon from '@mui/icons-material/ContentCopy';
import CalendarMonthOutlinedIcon from '@mui/icons-material/CalendarMonthOutlined';
import ViewListOutlinedIcon from '@mui/icons-material/ViewListOutlined';
import ScienceOutlinedIcon from '@mui/icons-material/ScienceOutlined';
import { ToggleButton, ToggleButtonGroup } from '@mui/material';
import { useTranslation } from 'react-i18next';
import { useConnections } from '../context/ConnectionsContext';

import { apiFetch } from '../services/api';
import { useUnsavedGuard } from '../hooks/useUnsavedGuard';
import PageHeader from './PageHeader';
import ConfirmDialog from './ConfirmDialog';
import DataTable, { type Column } from './DataTable';
import { ConnectionSelect, ConnectionMultiSelect } from './ConnectionSelect';
import { SchedulerTargets } from './SchedulerTargets';
import MediaUploadField from './MediaUploadField';
import { AttachmentPreview, AttachmentPreviewList } from './AttachmentPreview';
import VisualButtonBuilder from './VisualButtonBuilder';
import TelegramRichTextField from './TelegramRichTextField';
import SchedulerCalendarView from './SchedulerCalendarView';
import VisualDripStepsBuilder from './VisualDripStepsBuilder';
import { LoadingState } from './Feedback';
import { useSnackbar } from '../context/SnackbarContext';
import { useModuleDocs } from '../context/ModuleDocsContext';
import { openSimulatorWith } from '../utils/simulatorBus';
import AiGenerateButton from './AiGenerateButton';
import TemplatePicker from './TemplatePicker';
import type { CrudField, ModuleEntry } from '../registry/modules';
import type { ContentTemplateKind } from '../registry/templates';
import { localizedErrorMessage } from '../utils/errors';
import { uploadFileUrl, uploadReferenceId } from '../services/upload';
import type { Attachment } from '../utils/mediaAttachment';

function albumAttachments(
  fileNames: unknown,
  uploadIds: unknown,
  previewBase?: string,
): Attachment[] {
  return Array.isArray(fileNames)
    ? fileNames.map((fileName, index) => ({
        fileName: String(fileName),
        src:
          Array.isArray(uploadIds) && typeof uploadIds[index] === 'string'
            ? uploadFileUrl(uploadIds[index])
            : previewBase
              ? `${previewBase}/${index}/preview`
              : undefined,
      }))
    : [];
}

/**
 * Form fields that support "Create with AI", mapped to the generation kind.
 */
const AI_FIELD_KINDS: Record<string, string> = {
  responseText: 'autoresponder',
  steps: 'drip-steps',
  buttons: 'buttons',
  messageText: 'broadcast',
};

/**
 * Form fields that offer a curated content template, mapped to template kind.
 */
const TEMPLATE_FIELD_KINDS: Record<string, ContentTemplateKind> = {
  steps: 'drip-steps',
  responseText: 'autoresponder',
};

/**
 * Field widgets too large for the create/edit dialog's two-column grid —
 * they always span the full dialog width.
 */
const WIDE_FORM_FIELD_TYPES = new Set(['textarea', 'json', 'mediaUpload', 'stringList']);

/**
 * Generic bot-scoped CRUD page driven by a registry resource descriptor:
 * a searchable/sortable/paginated data table, a create/edit dialog with
 * busy-state protection, delete confirmation, row reordering for ordered
 * resources, an optional module configuration card, and the standard docs
 * dialog.
 * @param {object} props - Component props.
 * @param {number} props.botId - Active bot id.
 * @param {ModuleEntry} props.module - Module catalog entry with `crud`.
 * @returns {React.ReactElement} The CRUD page.
 */
function thirtyMinutesFromNowIso(): string {
  return new Date(Date.now() + 30 * 60_000).toISOString();
}

export default function CrudPage({
  botId,
  module,
}: {
  botId: string;
  module: ModuleEntry;
}): React.ReactElement {
  const { t } = useTranslation();
  const { showSuccess, showError } = useSnackbar();
  const { openDocs } = useModuleDocs();
  const { connections } = useConnections();
  const resource = module.crud!;
  const endpoint = resource.endpoint.replace('{botId}', String(botId));

  const [rows, setRows] = useState<Record<string, unknown>[] | null>(null);

  const baseline = React.useRef('');
  const [confirmImmediate, setConfirmImmediate] = useState(false);
  const [viewMode, setViewMode] = useState<'list' | 'calendar'>('list');
  const [testSendOpen, setTestSendOpen] = useState(false);
  const [testChatId, setTestChatId] = useState<string>(() => {
    try {
      return localStorage.getItem('studio_test_chat_id') ?? '';
    } catch {
      return '';
    }
  });
  const [testSending, setTestSending] = useState(false);

  async function handleConfirmTestSend(): Promise<void> {
    if (!form || !testChatId.trim() || testSending) return;
    setTestSending(true);
    try {
      try {
        localStorage.setItem('studio_test_chat_id', testChatId.trim());
      } catch {
        // Ignore storage errors
      }
      await apiFetch(`/api/bots/${botId}/scheduler/posts/test-send`, {
        method: 'POST',
        body: JSON.stringify({
          testChatId: testChatId.trim(),
          messageText: form.messageText ?? '',
          mediaUrl: form.mediaUrl ?? '',
          buttons: form.buttons ?? '',
        }),
      });
      setTestSendOpen(false);
      showSuccess(t('crud.testSentSuccess'));
    } catch (err) {
      showError(localizedErrorMessage(err as Error));
    } finally {
      setTestSending(false);
    }
  }

  function openDuplicate(row: Record<string, unknown>): void {
    openEdit(row);
    setEditingId(null);
    if (module.key === 'scheduler') {
      const plus30 = thirtyMinutesFromNowIso();
      setForm((current) => (current ? { ...current, scheduledAt: plus30 } : current));
    }
  }
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const [form, setForm] = useState<Record<string, unknown> | null>(null);
  const [connecting, setConnecting] = useState(false);
  const missingTargets =
    module.key === 'scheduler' && (!Array.isArray(form?.targetChatId) || !form.targetChatId.length);
  const [batch, setBatch] = useState<Record<string, unknown>[] | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<Record<string, unknown> | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [enabled, setEnabled] = useState(false);
  const [config, setConfig] = useState<Record<string, unknown>>({});
  const [advanced, setAdvanced] = useState(false);
  const [submitBusy, setSubmitBusy] = useState(false);
  const [uploadBusy, setUploadBusy] = useState(false);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [configBusy, setConfigBusy] = useState(false);
  const [configDirty, setConfigDirty] = useState(false);
  const [reorderBusy, setReorderBusy] = useState(false);
  const theme = useTheme();
  const compactDialogs = useMediaQuery(theme.breakpoints.down('sm'));

  const reload = useCallback(() => {
    apiFetch<Record<string, unknown>[]>(`/api${endpoint}`)
      .then(setRows)
      .catch((err: Error) => setError(localizedErrorMessage(err)));
  }, [endpoint]);

  const loading = rows === null;

  useEffect(() => {
    reload();
    apiFetch<Array<{ key: string; isEnabled: boolean; config: Record<string, unknown> }>>(
      `/api/bots/${botId}/modules`,
    )
      .then((modules) => {
        const found = modules.find((entry) => entry.key === module.key);
        setEnabled(found?.isEnabled ?? false);
        setConfig(found?.config ?? {});
      })
      .catch(() => undefined);
  }, [reload, botId, module.key]);

  // Warn before leaving with an open dialog or unsaved module config — both
  // on tab close/reload (beforeunload) and on in-app route changes (blocker).
  const changed = Boolean(form && JSON.stringify(form) !== baseline.current);
  const unsavedGuard = useUnsavedGuard(changed || configDirty);
  function closeForm() {
    if (submitBusy || uploadBusy) return;
    if (changed) setConfirmDiscard(true);
    else setForm(null);
  }

  /** The form field driving row order, when the resource is ordered. */
  const orderField = useMemo(
    () => resource.formFields.find((field) => field.key === 'orderIndex'),
    [resource.formFields],
  );

  /** Command-driven resources can trigger their rule from the simulator. */
  const canTestInSimulator = resource.formFields.some((field) => field.key === 'command');

  /**
   * Rows sorted by the order field when present, otherwise as returned.
   * @returns {Record<string, unknown>[]} Display-ordered rows.
   */
  const orderedRows = useMemo(() => {
    if (!rows) return [];
    if (!orderField) return rows;
    const serverKey = serverKeyFor(orderField.key);
    return [...rows].sort((a, b) => Number(a[serverKey] ?? 0) - Number(b[serverKey] ?? 0));
  }, [rows, orderField]);

  /**
   * Opens the create dialog with initial values.
   * @returns {void}
   */
  function openCreate(): void {
    setAdvanced(false);
    setBatch(null);
    setEditingId(null);
    baseline.current = JSON.stringify(resource.initialForm);
    setForm({ ...resource.initialForm });
  }

  /**
   * Opens the edit dialog seeded from the row.
   * @param {Record<string, unknown>} row - Row being edited.
   * @returns {void}
   */
  function openEdit(row: Record<string, unknown>, group?: Record<string, unknown>[]): void {
    setBatch(group ?? null);
    setAdvanced(module.key === 'scheduler');
    setEditingId(String(row.id));
    const seeded: Record<string, unknown> = { ...resource.initialForm };
    if (Array.isArray(row.albumFileNames)) seeded.albumFileNames = row.albumFileNames;
    if (Array.isArray(row.albumUploadIds)) seeded.albumUploadIds = row.albumUploadIds;
    if (typeof row.mediaPreviewUrl === 'string') seeded.mediaPreviewUrl = row.mediaPreviewUrl;
    if (row.media_mime !== undefined || row.mediaMime !== undefined) {
      seeded.mediaMime = row.media_mime ?? row.mediaMime;
    }
    if (row.media_file_name !== undefined || row.mediaFileName !== undefined) {
      seeded.mediaFileName = row.media_file_name ?? row.mediaFileName;
    }
    if (row.media_url !== undefined || row.mediaUrl !== undefined) {
      seeded.mediaUrl = row.media_url ?? row.mediaUrl;
    }
    for (const field of resource.formFields) {
      const serverKey = serverKeyFor(field.key);
      if (row[serverKey] !== undefined) {
        if (field.type === 'json') {
          seeded[field.key] = JSON.stringify(row[serverKey], null, 2);
        } else if (field.type === 'switch') {
          seeded[field.key] = Boolean(row[serverKey]);
        } else if (field.type === 'chatMultiSelect') {
          const raw = row[serverKey];
          let list: unknown[] = [];
          if (Array.isArray(raw)) {
            list = raw;
          } else if (typeof raw === 'string') {
            // JSON-encoded lists (giveaways) parse; bare scalars
            // (@username, numeric id) wrap into a single-entry list.
            try {
              const parsed = JSON.parse(raw) as unknown;
              list = Array.isArray(parsed) ? parsed : [raw];
            } catch {
              list = [raw];
            }
          } else if (raw !== null && raw !== undefined) {
            list = [raw];
          }
          seeded[field.key] = list.map((entry) => String(entry));
        } else {
          seeded[field.key] = row[serverKey];
        }
      }
    }
    if (module.key === 'scheduler') {
      seeded.revision = row.revision;
      seeded.buttons = row.buttons_json ?? '';
      if (group)
        seeded.targetChatId = group
          .filter((item) => item.status === 'pending')
          .map((item) => String(item.target_chat_id));
    }
    baseline.current = JSON.stringify(seeded);
    setForm(seeded);
  }

  /**
   * Maps a camelCase form key to the snake_case row key.
   * @param {string} key - Form field key.
   * @returns {string} Row property key.
   */
  function serverKeyFor(key: string): string {
    const mapped: Record<string, string> = {
      responseText: 'response_text',
      mediaUrl: 'media_url',
      mediaData: 'media_data',
      mediaMime: 'media_mime',
      mediaFileName: 'media_file_name',
      messageText: 'message_text',
      targetChatId: 'target_chat_id',
      chatId: 'chat_id',
      matchMode: 'match_mode',
      adminOnly: 'admin_only',
      repeatSeconds: 'repeat_seconds',
      deletePreviousResponse: 'delete_previous_response',
      replyToMessage: 'reply_to_message',
      scheduledAt: 'scheduled_at',
      winnersCount: 'winners_count',
      prizeDetails: 'prize_details',
      requiredChannels: 'required_channels_json',
      endsAt: 'ends_at',
      orderIndex: 'order_index',
    };
    return mapped[key] ?? key;
  }

  /**
   * Submits the create/edit dialog.
   * @returns {void}
   */
  function submit(sendNow = false): void {
    if (!form || submitBusy || uploadBusy || connecting || missingTargets) return;
    if (
      module.key === 'scheduler' &&
      !sendNow &&
      !(Date.parse(String(form.scheduledAt)) > Date.now())
    ) {
      showError(t('errors.SCHEDULE_FUTURE'));
      return;
    }
    const payload: Record<string, unknown> = { ...form };
    if (sendNow) {
      payload.sendNow = true;
      delete payload.scheduledAt;
    }
    delete payload.albumFileNames;
    delete payload.albumUploadIds;
    delete payload.mediaSize;
    delete payload.mediaPreviewUrl;
    for (const field of resource.formFields) {
      if (field.type === 'json' && typeof payload[field.key] === 'string') {
        const text = String(payload[field.key]).trim();
        if (text) {
          try {
            payload[field.key] = JSON.parse(text);
          } catch {
            showError(t('modules.invalidJson', { field: field.label || field.key }));
            return;
          }
        } else {
          payload[field.key] = undefined;
        }
      }
      if (field.type === 'chatSelect' && typeof payload[field.key] === 'string') {
        const text = String(payload[field.key]).trim();
        payload[field.key] = /^-?\d+$/.test(text) ? Number(text) : text || undefined;
      }
      if (field.type === 'switch') {
        payload[field.key] = Boolean(payload[field.key]);
      }
      if (field.type === 'chatMultiSelect') {
        const list = Array.isArray(payload[field.key]) ? payload[field.key] : [];
        payload[field.key] = (list as unknown[])
          .map((entry) => String(entry).trim())
          .filter(Boolean);
      }
    }
    const url = editingId ? `/api${endpoint}/${editingId}` : `/api${endpoint}`;
    if (batch) {
      const original = JSON.parse(baseline.current);
      payload.action = 'edit';
      payload.expected = snapshot(batch);
      for (const field of ['scheduledAt', 'messageText', 'buttons', 'mediaUrl']) {
        if (
          original[field] === form[field] &&
          !(field === 'mediaUrl' && ('mediaData' in form || 'albumFiles' in form))
        )
          delete payload[field];
      }
    }
    const method = editingId && !batch ? 'PATCH' : 'POST';
    setSubmitBusy(true);
    apiFetch(batch ? url + '/batch' : url, { method, body: JSON.stringify(payload) })
      .then(() => {
        setForm(null);
        showSuccess(t('common.saved'));
        reload();
      })
      .catch((err: Error) => showError(localizedErrorMessage(err)))
      .finally(() => setSubmitBusy(false));
  }

  /**
   * Confirms deletion of a row.
   * @returns {void}
   */
  function confirmDelete(): void {
    if (!deleting || deleteBusy) return;
    setDeleteBusy(true);
    apiFetch(`/api${endpoint}/${deleting.id}`, { method: 'DELETE' })
      .then(() => {
        setDeleting(null);
        showSuccess(t('common.deleted'));
        reload();
      })
      .catch((err: Error) => showError(localizedErrorMessage(err)))
      .finally(() => setDeleteBusy(false));
  }

  /**
   * Persists the module configuration card.
   * @returns {void}
   */
  function saveConfig(): void {
    if (configBusy) return;
    setConfigBusy(true);
    apiFetch(`/api/bots/${botId}/modules/${module.key}`, {
      method: 'PUT',
      body: JSON.stringify({ isEnabled: enabled, config }),
    })
      .then(() => {
        setError(null);
        setConfigDirty(false);
        showSuccess(t('modules.configSaved'));
      })
      .catch((err: Error) => showError(localizedErrorMessage(err)))
      .finally(() => setConfigBusy(false));
  }

  /**
   * Swaps an ordered row with its neighbor by exchanging order values.
   * @param {Record<string, unknown>} row - Row being moved.
   * @param {-1 | 1} direction - Move direction (-1 up, +1 down).
   * @returns {void}
   */
  function moveRow(row: Record<string, unknown>, direction: -1 | 1): void {
    if (!orderField || reorderBusy) return;
    const serverKey = serverKeyFor(orderField.key);
    const index = orderedRows.findIndex((entry) => entry.id === row.id);
    const neighbor = orderedRows[index + direction];
    if (index < 0 || !neighbor) return;
    setReorderBusy(true);
    const rowOrder = Number(row[serverKey] ?? index);
    const neighborOrder = Number(neighbor[serverKey] ?? index + direction);
    void Promise.all([
      apiFetch(`/api${endpoint}/${row.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ [orderField.key]: neighborOrder }),
      }),
      apiFetch(`/api${endpoint}/${neighbor.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ [orderField.key]: rowOrder }),
      }),
    ])
      .then(() => reload())
      .catch((err: Error) => showError(localizedErrorMessage(err)))
      .finally(() => setReorderBusy(false));
  }

  function resolveFollowUp(row: Record<string, unknown>, action: 'retry' | 'confirm') {
    if (action === 'retry' && !window.confirm(t('status.checkMessage'))) return;
    apiFetch(`/api${endpoint}/${row.id}/follow-up`, {
      method: 'POST',
      body: JSON.stringify({ action, attempt: row.retryCount }),
    })
      .then(reload)
      .catch((err: Error) => showError(localizedErrorMessage(err)));
  }

  /** DataTable column set: registry columns plus a trailing actions column. */
  const columns: Column<Record<string, unknown>>[] = useMemo(
    () => [
      ...resource.columns.map<Column<Record<string, unknown>>>((column) => ({
        id: column.key,
        label: column.label,
        align: column.type === 'number' ? 'right' : 'left',
        getValue: (row) => row[column.key],
        render: (row) => {
          return (
            <CellValue
              value={
                column.type === 'media' ? (row.mediaPreviewUrl ?? row[column.key]) : row[column.key]
              }
              type={column.type}
              mediaMime={String(row.media_mime ?? '')}
              mediaFileName={String(row.media_file_name ?? '')}
              albumFiles={albumAttachments(
                row.albumFileNames,
                row.albumUploadIds,
                `/api${endpoint}/${row.id}/album`,
              )}
            />
          );
        },
      })),
      {
        id: 'actions',
        label: t('common.actions'),
        align: 'right',
        sortable: false,
        render: (row) => (
          <Stack
            direction="row"
            spacing={0.25}
            onClick={(event) => event.stopPropagation()}
            sx={{
              justifyContent: 'flex-end',
            }}
          >
            {orderField && (
              <>
                <Tooltip title={t('crud.moveUp')}>
                  <IconButton
                    size="small"
                    disabled={reorderBusy || orderedRows[0]?.id === row.id}
                    onClick={() => moveRow(row, -1)}
                    aria-label={`${t('crud.moveUp')} ${String(row.id ?? '')}`}
                  >
                    <ArrowUpwardIcon fontSize="small" />
                  </IconButton>
                </Tooltip>
                <Tooltip title={t('crud.moveDown')}>
                  <IconButton
                    size="small"
                    disabled={reorderBusy || orderedRows[orderedRows.length - 1]?.id === row.id}
                    onClick={() => moveRow(row, 1)}
                    aria-label={`${t('crud.moveDown')} ${String(row.id ?? '')}`}
                  >
                    <ArrowDownwardIcon fontSize="small" />
                  </IconButton>
                </Tooltip>
              </>
            )}
            {canTestInSimulator && (
              <Tooltip title={t('crud.testInSimulator')}>
                <IconButton
                  size="small"
                  onClick={() => {
                    // Multi-trigger rules: exercise the first listed trigger.
                    const trigger =
                      String(row.command ?? '')
                        .split(',')[0]
                        ?.trim() ?? '';
                    if (trigger)
                      openSimulatorWith(trigger.startsWith('/') ? trigger : `/${trigger}`);
                  }}
                  aria-label={`${t('crud.testInSimulator')} ${String(row.id ?? '')}`}
                >
                  <PlayArrowIcon fontSize="small" />
                </IconButton>
              </Tooltip>
            )}
            {module.key === 'scheduler' && (
              <Tooltip title={t('crud.duplicate')}>
                <IconButton
                  size="small"
                  onClick={() => openDuplicate(row)}
                  aria-label={`${t('crud.duplicate')} ${String(row.id ?? '')}`}
                >
                  <ContentCopyIcon fontSize="small" />
                </IconButton>
              </Tooltip>
            )}
            <Tooltip title={t('actions.edit')}>
              <IconButton
                size="small"

                onClick={() => openEdit(row)}
                aria-label={`${t('actions.edit')} ${String(row.id ?? '')}`}
              >
                <EditIcon fontSize="small" />
              </IconButton>
            </Tooltip>
            <Tooltip title={t('actions.delete')}>
              <IconButton
                size="small"

                onClick={() => setDeleting(row)}
                aria-label={`${t('actions.delete')} ${String(row.id ?? '')}`}
              >
                <DeleteIcon fontSize="small" />
              </IconButton>
            </Tooltip>
          </Stack>
        ),
      },
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [module.key, endpoint, resource.columns, orderField, orderedRows, reorderBusy, t],
  );

  return (
    <Box>
      <PageHeader
        title={module.name}
        subtitle={module.description}
        guide={module}
        onDocs={() => openDocs(module)}
        actions={
          <Stack direction="row" spacing={1}>
            <Tooltip title={t('actions.refresh')}>
              <IconButton
                size="small"
                onClick={reload}
                aria-label={`${t('actions.refresh')} ${module.name}`}
              >
                <RefreshIcon fontSize="small" />
              </IconButton>
            </Tooltip>
            {module.key === 'scheduler' && (
              <ToggleButtonGroup
                size="small"
                exclusive
                value={viewMode}
                onChange={(_, next: 'list' | 'calendar' | null) => {
                  if (next) setViewMode(next);
                }}
              >
                <ToggleButton value="list" aria-label={t('crud.listView')}>
                  <Tooltip title={t('crud.listView')}>
                    <ViewListOutlinedIcon fontSize="small" />
                  </Tooltip>
                </ToggleButton>
                <ToggleButton value="calendar" aria-label={t('crud.calendarView')}>
                  <Tooltip title={t('crud.calendarView')}>
                    <CalendarMonthOutlinedIcon fontSize="small" />
                  </Tooltip>
                </ToggleButton>
              </ToggleButtonGroup>
            )}
            {module.key === 'autoresponder' && (
              <Button component={RouterLink} to={`/bots/${botId}/reply`}>
                {t('guide.reply')}
              </Button>
            )}
            {resource.allowCreate !== false && (
              <Button variant="contained" startIcon={<AddIcon />} onClick={openCreate}>
                {t('ux.add.' + module.key, { defaultValue: t('actions.add') })}
              </Button>
            )}
          </Stack>
        }
      />

      {error && (
        <Alert severity="error" sx={{ mb: 2 }} onClose={() => setError(null)}>
          {error}
        </Alert>
      )}

      {module.configFields && module.configFields.length > 0 && (
        <Card sx={{ mb: 3 }}>
          <CardContent>
            <Stack
              direction="row"
              sx={{
                justifyContent: 'space-between',
                alignItems: 'center',
                mb: 2,
              }}
            >
              <Typography variant="subtitle2">{t('modules.settings')}</Typography>
              <Stack
                direction="row"
                spacing={1}
                sx={{
                  alignItems: 'center',
                }}
              >
                <Typography
                  variant="caption"
                  id={`${module.key}-switch-label`}
                  sx={{
                    color: 'text.secondary',
                  }}
                >
                  {enabled ? t('status.enabled') : t('status.disabled')}
                </Typography>
                <Switch
                  checked={enabled}
                  onChange={(event) => {
                    setEnabled(event.target.checked);
                    setConfigDirty(true);
                  }}
                  slotProps={{
                    input: { 'aria-label': `${module.name} ${t('status.enabled')}` },
                  }}
                />
                <Button size="small" onClick={saveConfig} disabled={configBusy}>
                  {configBusy ? t('common.saving') : t('actions.save')}
                </Button>
              </Stack>
            </Stack>
            <Stack spacing={2}>
              {module.key === 'start-menu' && (
                <Paper variant="outlined" sx={{ p: 1.5 }}>
                  <Typography variant="caption">{t('miniApps.preview')}</Typography>
                  <Typography>{String(config.startMessage || module.name)}</Typography>
                  <Stack
                    direction={config.menuStyle === 'categorized' ? 'column' : 'row'}
                    spacing={1}
                  >
                    {(rows?.length
                      ? rows.slice(0, 2).map((row) => String(row.title ?? ''))
                      : [t('ux.menuInfo'), t('ux.menuContact')]
                    ).map((name, i) => (
                      <Chip key={i} label={name} />
                    ))}
                  </Stack>
                </Paper>
              )}
              {module.configFields
                .filter(
                  (field) =>
                    module.key !== 'start-menu' ||
                    field.key !== 'publicBaseUrl' ||
                    Boolean(config.trackClicks),
                )
                .map((field) =>
                  field.type === 'switch' ? (
                    <TextField
                      key={field.key}
                      label={field.label}
                      size="small"
                      fullWidth
                      select
                      value={
                        config[field.key] === true || config[field.key] === 'true'
                          ? 'true'
                          : 'false'
                      }
                      onChange={(event) => {
                        setConfig((current) => ({
                          ...current,
                          [field.key]: event.target.value === 'true',
                        }));
                        setConfigDirty(true);
                      }}
                      helperText={field.help}
                    >
                      <MenuItem value="true">{t('common.on')}</MenuItem>
                      <MenuItem value="false">{t('common.off')}</MenuItem>
                    </TextField>
                  ) : (
                    <TextField
                      key={field.key}
                      label={field.label}
                      size="small"
                      fullWidth
                      select={field.type === 'select'}
                      multiline={field.type === 'textarea'}
                      minRows={field.type === 'textarea' ? 2 : undefined}
                      value={
                        field.type === 'select'
                          ? String(config[field.key] ?? field.options?.[0] ?? '')
                          : String(config[field.key] ?? '')
                      }
                      onChange={(event) => {
                        setConfig((current) => ({ ...current, [field.key]: event.target.value }));
                        setConfigDirty(true);
                      }}
                      helperText={field.help}
                    >
                      {field.type === 'select' &&
                        (field.options ?? []).map((option) => (
                          <MenuItem key={option} value={option}>
                            {t('guide.options.' + field.key + '.' + option, {
                              defaultValue: option,
                            })}
                          </MenuItem>
                        ))}
                    </TextField>
                  ),
                )}
            </Stack>
          </CardContent>
        </Card>
      )}

      <Card sx={{ p: 1 }}>
        {loading ? (
          <LoadingState label={t('common.loading')} />
        ) : module.key === 'scheduler' && viewMode === 'calendar' ? (
          <SchedulerCalendarView
            rows={orderedRows}
            chatLabelFor={(chatId) => {
              const found = connections.find((c) => String(c.chatId) === chatId);
              return found ? `${found.title} (${chatId})` : chatId;
            }}
            onEdit={(row) => openEdit(row)}
            onDuplicate={(row) => openDuplicate(row)}
            onDelete={(row) => setDeleting(row)}
          />
        ) : module.key === 'scheduler' ? (
          <ScheduledPlans
            key={endpoint}
            rows={orderedRows}
            endpoint={endpoint}
            edit={openEdit}
            remove={setDeleting}
            refresh={reload}
            followUp={resolveFollowUp}
            media={(row) =>
              row.mediaPreviewUrl ||
              row.media_url ||
              (Array.isArray(row.albumFileNames) && row.albumFileNames.length) ? (
                <CellValue
                  value={row.mediaPreviewUrl ?? row.media_url}
                  type="media"
                  mediaMime={String(row.media_mime ?? '')}
                  mediaFileName={String(row.media_file_name ?? '')}
                  albumFiles={albumAttachments(
                    row.albumFileNames,
                    row.albumUploadIds,
                    '/api' + endpoint + '/' + row.id + '/album',
                  )}
                />
              ) : null
            }
          />
        ) : (
          <DataTable
            rows={orderedRows}
            columns={columns}
            keyField="id"
            ariaLabel={`${module.name} records`}
          />
        )}
      </Card>

      <Dialog
        open={Boolean(form)}
        onClose={connecting ? undefined : closeForm}
        maxWidth="md"
        fullWidth
        fullScreen={compactDialogs}
        aria-labelledby="crud-form-dialog-title"
      >
        <DialogTitle id="crud-form-dialog-title">
          {batch && batch.length > 1
            ? t('plans.edit')
            : editingId
              ? t('actions.edit')
              : t('actions.create')}{' '}
          - {module.name}
        </DialogTitle>
        <DialogContent>
          <Box
            sx={{
              pt: 1,
              display: 'grid',
              gridTemplateColumns: { xs: '1fr', sm: '1fr 1fr' },
              gap: 2,
              alignItems: 'start',
            }}
          >
            {batch && batch.length > 1 && (
              <Alert severity="info" sx={{ gridColumn: '1/-1' }}>
                {t('plans.editHint')}
              </Alert>
            )}
            {resource.formFields
              .filter(
                (field) =>
                  module.key !== 'scheduler' ||
                  advanced ||
                  [
                    'targetChatId',
                    'targetChats',
                    'chatIds',
                    'chatId',
                    'messageText',
                    'scheduledAt',
                  ].includes(field.key),
              )
              .map((field) => {
                if (module.key === 'scheduler' && field.key === 'targetChatId')
                  return (
                    <Box key={field.key} sx={{ gridColumn: '1 / -1', minWidth: 0 }}>
                      {form && editingId && !batch ? (
                        <Typography>
                          {t('plans.editOne')} · {String(form.targetChatId)}
                        </Typography>
                      ) : (
                        form && (
                          <SchedulerTargets
                            excluded={batch
                              ?.filter((row) => row.status !== 'pending')
                              .map((row) => String(row.target_chat_id))}
                            botId={botId}
                            label={field.label}
                            value={
                              Array.isArray(form.targetChatId) ? form.targetChatId.map(String) : []
                            }
                            onChange={(targetChatId) =>
                              setForm((current) => current && { ...current, targetChatId })
                            }
                            busy={connecting || submitBusy}
                            onBusyChange={setConnecting}
                          />
                        )
                      )}
                    </Box>
                  );
                return (
                  <Box
                    key={field.key}
                    sx={{
                      gridColumn: WIDE_FORM_FIELD_TYPES.has(field.type) ? '1 / -1' : undefined,
                    }}
                  >
                    {AI_FIELD_KINDS[field.key] && (
                      <Box sx={{ mb: 0.5, display: 'flex', justifyContent: 'flex-end' }}>
                        <AiGenerateButton
                          botId={botId}
                          kind={AI_FIELD_KINDS[field.key]}
                          onResult={(value) =>
                            setForm((current) => ({ ...(current ?? {}), [field.key]: value }))
                          }
                        />
                      </Box>
                    )}
                    {TEMPLATE_FIELD_KINDS[field.key] && (
                      <Box sx={{ mb: 0.5, display: 'flex', justifyContent: 'flex-end' }}>
                        <TemplatePicker
                          moduleKey={module.key}
                          kind={TEMPLATE_FIELD_KINDS[field.key]}
                          onPick={(payload) =>
                            setForm((current) => ({
                              ...(current ?? {}),
                              [field.key]:
                                typeof payload === 'string'
                                  ? payload
                                  : JSON.stringify(payload, null, 2),
                            }))
                          }
                        />
                      </Box>
                    )}
                    <CrudFormField
                      botId={botId}
                      field={field}
                      value={form?.[field.key]}
                      form={form}
                      albumPreviewBase={
                        editingId ? `/api${endpoint}/${editingId}/album` : undefined
                      }
                      onUploadBusyChange={setUploadBusy}
                      onFormChange={(updates) =>
                        setForm((current) => current && { ...current, ...updates })
                      }
                      onChange={(value) =>
                        setForm((current) => current && { ...current, [field.key]: value })
                      }
                    />
                  </Box>
                );
              })}
            {module.key === 'giveaways' && (
              <Typography sx={{ gridColumn: '1/-1' }}>
                {t('ux.giveawaySummary', {
                  count: Number(form?.winnersCount ?? 1),
                  groups: Array.isArray(form?.requiredChannels)
                    ? form.requiredChannels.join(', ')
                    : String(form?.requiredChannels || '—'),
                })}
              </Typography>
            )}
            {module.key === 'scheduler' && (
              <Box sx={{ gridColumn: '1/-1' }}>
                {Boolean(form?.scheduledAt) && (
                  <Typography>
                    {new Date(String(form?.scheduledAt)).toLocaleString(undefined, {
                      dateStyle: 'full',
                      timeStyle: 'short',
                    })}{' '}
                    · {Intl.DateTimeFormat().resolvedOptions().timeZone}
                  </Typography>
                )}
                <Button aria-expanded={advanced} onClick={() => setAdvanced(!advanced)}>
                  {t('ux.attachAndButtons')}
                </Button>
              </Box>
            )}
          </Box>
        </DialogContent>
        <DialogActions>
          <Button onClick={closeForm} disabled={uploadBusy || submitBusy || connecting}>
            {t('actions.cancel')}
          </Button>
          {module.key === 'scheduler' && (
            <Button
              startIcon={<ScienceOutlinedIcon fontSize="small" />}
              onClick={() => setTestSendOpen(true)}
              disabled={
                uploadBusy ||
                submitBusy ||
                (!String(form?.messageText ?? '').trim() && !String(form?.mediaUrl ?? '').trim())
              }
            >
              {t('crud.testSend')}
            </Button>
          )}
          {module.key === 'scheduler' && !editingId && (
            <Button
              onClick={() => setConfirmImmediate(true)}
              disabled={uploadBusy || submitBusy || connecting || missingTargets}
            >
              {t('ux.sendNow')}
            </Button>
          )}
          <Button
            variant="contained"
            onClick={() => submit()}
            disabled={submitBusy || uploadBusy || connecting || missingTargets}
          >
            {submitBusy ? t('common.saving') : t('actions.save')}
          </Button>
        </DialogActions>
      </Dialog>

      <ConfirmDialog
        open={Boolean(deleting)}
        title={t('actions.delete')}
        message={t('modules.recordRemoved')}
        onConfirm={confirmDelete}
        onCancel={() => setDeleting(null)}
      />

      <ConfirmDialog
        open={confirmDiscard}
        title={t('common.unsavedTitle')}
        message={t('common.unsaved')}
        confirmLabel={t('ux.leave')}
        cancelLabel={t('ux.keepEditing')}
        onConfirm={() => {
          setConfirmDiscard(false);
          setForm(null);
        }}
        onCancel={() => setConfirmDiscard(false)}
      />
      <ConfirmDialog
        open={confirmImmediate}
        title={t('ux.sendNow')}
        message={t('ux.sendNowConfirm')}
        confirmLabel={t('ux.sendNow')}
        onCancel={() => setConfirmImmediate(false)}
        onConfirm={() => {
          setConfirmImmediate(false);
          submit(true);
        }}
      />
      <Dialog
        open={testSendOpen}
        onClose={() => setTestSendOpen(false)}
        maxWidth="xs"
        fullWidth
      >
        <DialogTitle>{t('crud.testSendTitle')}</DialogTitle>
        <DialogContent dividers>
          <Stack spacing={1.5}>
            <Typography variant="body2" color="text.secondary">
              {t('crud.testSendHelp')}
            </Typography>
            <ConnectionSelect
              botId={botId}
              label={t('crud.testChatLabel')}
              value={testChatId}
              onChange={setTestChatId}
            />
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setTestSendOpen(false)}>{t('actions.cancel')}</Button>
          <Button
            variant="contained"
            disabled={testSending || !testChatId.trim()}
            onClick={() => void handleConfirmTestSend()}
          >
            {testSending ? t('common.saving') : t('crud.testSend')}
          </Button>
        </DialogActions>
      </Dialog>

      {unsavedGuard}
    </Box>
  );
}

/**
 * Renders a table cell value with light formatting.
 * @param {object} props - Component props.
 * @param {unknown} props.value - Raw cell value.
 * @param {'bool'|'text'|'number'} [props.type] - Rendering hint.
 * @returns {React.ReactElement} The cell content.
 */
function CellValue({
  value,
  type,
  mediaMime,
  mediaFileName,
  albumFiles,
}: {
  value: unknown;
  type?: 'bool' | 'text' | 'number' | 'media';
  mediaMime: string;
  mediaFileName: string;
  albumFiles: Attachment[];
}): React.ReactElement {
  const { t } = useTranslation();
  if (type === 'media') {
    if (albumFiles.length) return <AttachmentPreviewList files={albumFiles} compact />;
    if (!value) {
      return (
        <Typography variant="body2" color="text.secondary">
          —
        </Typography>
      );
    }
    const reference = String(value);
    const id = uploadReferenceId(reference);
    return (
      <Box sx={{ minWidth: 144, maxWidth: 256 }}>
        <AttachmentPreview
          attachment={{
            src: id ? uploadFileUrl(id) : reference,
            fileName: mediaFileName,
            mime: mediaMime,
          }}
          compact
        />
      </Box>
    );
  }
  if (type === 'bool') {
    return (
      <Typography variant="body2" color={value ? 'success.main' : 'text.secondary'}>
        {value ? t('status.active') : t('common.off')}
      </Typography>
    );
  }
  const text =
    typeof value === 'string' && value.length > 60
      ? `${value.slice(0, 60)}...`
      : String(value ?? '');
  return <Typography variant="body2">{text}</Typography>;
}

/**
 * Renders a CRUD form field widget.
 * @param {object} props - Component props.
 * @param {CrudField} props.field - Field descriptor.
 * @param {unknown} props.value - Current value.
 * @param {(value: unknown) => void} props.onChange - Change callback.
 * @returns {React.ReactElement} The widget.
 */
function CrudFormField({
  botId,
  field,
  value,
  form,
  albumPreviewBase,
  onFormChange,
  onChange,
  onUploadBusyChange,
}: {
  botId?: string;
  field: CrudField;
  value: unknown;
  form?: Record<string, unknown> | null;
  albumPreviewBase?: string;
  onFormChange?: (updates: Record<string, unknown>) => void;
  onChange: (value: unknown) => void;
  onUploadBusyChange: (busy: boolean) => void;
}): React.ReactElement {
  const { t } = useTranslation();
  const [openedAt] = useState(() => Date.now());
  const common = {
    label: field.label,
    fullWidth: true,
    size: 'small' as const,
    helperText: field.help,
  };
  switch (field.type) {
    case 'switch':
      return (
        <Stack spacing={0.5}>
          <FormControlLabel
            control={
              <Switch
                checked={Boolean(value)}
                onChange={(event) => onChange(event.target.checked)}
              />
            }
            label={field.label}
          />
          {field.help && (
            <Typography variant="caption" color="text.secondary" sx={{ pl: 1 }}>
              {field.help}
            </Typography>
          )}
        </Stack>
      );
    case 'chatSelect':
      return (
        <ConnectionSelect
          label={field.label}
          value={value === undefined || value === null || value === 0 ? '' : String(value)}
          onChange={(next) => onChange(next)}
          types={field.connectionTypes}
          helperText={field.help}
          botId={botId}
        />
      );
    case 'chatMultiSelect':
      return (
        <ConnectionMultiSelect
          label={field.label}
          value={Array.isArray(value) ? (value as string[]).map(String) : []}
          onChange={(next) => onChange(next)}
          types={field.connectionTypes}
          helperText={field.help}
          botId={botId}
        />
      );
    case 'number':
      return (
        <TextField
          {...common}
          type="number"
          value={value === undefined || value === null ? '' : String(value)}
          onChange={(event) => onChange(Number(event.target.value))}
        />
      );
    case 'textarea': {
      const rawTargets = form?.targetChatId ?? form?.chatId;
      const selectedChatIds = Array.isArray(rawTargets)
        ? rawTargets.map(String).filter(Boolean)
        : rawTargets
          ? [String(rawTargets)]
          : [];
      return (
        <TelegramRichTextField
          label={field.label}
          minRows={4}
          value={String(value ?? '')}
          onChange={(nextValue) => onChange(nextValue)}
          helperText={field.help}
          selectedChatIds={selectedChatIds}
          fullWidth
        />
      );
    }
    case 'json':
      if (field.key === 'buttons') {
        return (
          <VisualButtonBuilder
            label={field.label}
            value={String(value ?? '')}
            onChange={(v) => onChange(v)}
            helperText={field.help}
          />
        );
      }
      if (field.key === 'steps') {
        return (
          <VisualDripStepsBuilder
            label={field.label}
            value={String(value ?? '')}
            onChange={(v) => onChange(v)}
            helperText={field.help}
          />
        );
      }
      return (
        <TextField
          {...common}
          multiline
          minRows={3}
          value={String(value ?? '')}
          onChange={(event) => onChange(event.target.value)}
        />
      );
    case 'datetime': {
      /**
       * Formats an ISO timestamp (or any Date-parseable value) as the local
       * `YYYY-MM-DDTHH:mm` string a datetime-local input expects.
       * @param {unknown} iso - Stored value.
       * @returns {string} Local input value ('' when absent/invalid).
       */
      const toLocalInput = (iso: unknown): string => {
        if (typeof iso !== 'string' || iso === '') return '';
        const parsed = new Date(iso);
        if (Number.isNaN(parsed.getTime())) return '';
        const pad = (part: number): string => String(part).padStart(2, '0');
        return `${parsed.getFullYear()}-${pad(parsed.getMonth() + 1)}-${pad(parsed.getDate())}T${pad(parsed.getHours())}:${pad(parsed.getMinutes())}`;
      };
      const setOffset = (minutes: number) => {
        onChange(new Date(Date.now() + minutes * 60000).toISOString());
      };
      const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
      return (
        <Stack spacing={0.5}>
          <TextField
            {...common}
            type="datetime-local"
            value={toLocalInput(value)}
            error={
              field.key === 'scheduledAt' &&
              Boolean(value) &&
              !(Date.parse(String(value)) > openedAt)
            }
            helperText={
              field.key === 'scheduledAt' && value && !(Date.parse(String(value)) > openedAt)
                ? t('errors.SCHEDULE_FUTURE')
                : t('common.datetimeTzHint', { tz: timezone })
            }
            onChange={(event) => {
              const input = event.target.value;
              if (!input) {
                onChange('');
                return;
              }
              // datetime-local values are interpreted in the operator's local
              // timezone; persist ISO-8601 UTC like the API expects.
              const parsed = new Date(input);
              onChange(Number.isNaN(parsed.getTime()) ? input : parsed.toISOString());
            }}
          />
          <Stack direction="row" spacing={0.5} sx={{ pt: 0.5 }}>
            {field.key !== 'scheduledAt' && (
              <Chip size="small" label={t('common.now')} onClick={() => setOffset(0)} />
            )}
            <Chip size="small" label={t('common.plus1h')} onClick={() => setOffset(60)} />
            <Chip size="small" label={t('common.plus24h')} onClick={() => setOffset(1440)} />
            <Chip size="small" label={t('common.plus7d')} onClick={() => setOffset(10080)} />
          </Stack>
        </Stack>
      );
    }
    case 'select':
      return (
        <TextField
          {...common}
          select
          value={String(value ?? field.options?.[0] ?? '')}
          onChange={(event) => onChange(event.target.value)}
        >
          {(field.options ?? []).map((option) => (
            <MenuItem key={option} value={option}>
              {t('guide.options.' + field.key + '.' + option, { defaultValue: option })}
            </MenuItem>
          ))}
        </TextField>
      );
    case 'mediaUpload':
      return (
        <MediaUploadField
          label={field.label}
          help={field.help}
          botId={botId}
          allowDocuments={field.allowDocuments}
          savedPreviewSrc={typeof form?.mediaPreviewUrl === 'string' ? form.mediaPreviewUrl : null}
          albumFiles={
            Array.isArray(form?.albumFiles)
              ? (
                  form.albumFiles as Array<{
                    fileName: string;
                    data?: string;
                    uploadId?: string;
                    size?: number;
                  }>
                ).map((file) => ({
                  fileName: file.fileName,
                  src: file.uploadId ? uploadFileUrl(file.uploadId) : file.data,
                  size: file.size,
                }))
              : albumAttachments(form?.albumFileNames, form?.albumUploadIds, albumPreviewBase)
          }
          onAlbumChange={
            field.allowDocuments
              ? (files) =>
                  onFormChange?.({
                    albumFiles: files.map(({ data, fileName, uploadId, size }) => ({
                      data,
                      fileName,
                      uploadId,
                      size,
                    })),
                    albumFileNames: files.map(({ fileName }) => fileName),
                  })
              : undefined
          }
          onUploadBusyChange={onUploadBusyChange}
          value={String(value ?? '')}
          onChange={(next) => onChange(next)}
          meta={{
            data: (form?.mediaData as string | null) ?? null,
            uploadId: typeof form?.mediaUploadId === 'string' ? form.mediaUploadId : undefined,
            size: typeof form?.mediaSize === 'number' ? form.mediaSize : undefined,
            mime: (form?.mediaMime as string | null) ?? null,
            fileName: (form?.mediaFileName as string | null) ?? null,
          }}
          onMetaChange={(meta) =>
            onFormChange?.({
              mediaData: meta.data,
              mediaUploadId: meta.uploadId,
              mediaSize: meta.size,
              mediaMime: meta.mime,
              mediaFileName: meta.fileName,
              mediaPreviewUrl: undefined,
              ...(meta.data || meta.uploadId ? { mediaUrl: '' } : {}),
            })
          }
        />
      );
    default:
      return (
        <TextField
          {...common}
          value={String(value ?? '')}
          onChange={(event) => onChange(event.target.value)}
        />
      );
  }
}
