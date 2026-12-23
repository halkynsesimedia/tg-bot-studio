import { TelegramTools } from '../telegram/TelegramTools';
import { useSearchParams } from 'react-router-dom';
import ModuleGuide from '../../components/ModuleGuide';
import { useStudioForm, useFormField, z } from '../../hooks/useStudioForm';
import ConfirmDialog from '../../components/ui/ConfirmDialog';
import React, { useEffect, useMemo, useState } from 'react';
import {
  Alert,
  Box,
  Button,
  Card,
  Chip,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  IconButton,
  InputAdornment,
  MenuItem,
  Stack,
  Table,
  TableContainer,
  TableBody,
  TableCell,
  TableHead,
  TablePagination,
  TableRow,
  TableSortLabel,
  TextField,
  Typography,
} from '@mui/material';
import EditIcon from '@mui/icons-material/Edit';
import SearchIcon from '@mui/icons-material/Search';
import DownloadIcon from '@mui/icons-material/Download';
import { useTranslation } from 'react-i18next';
import { download, command } from '../../services/query';
import { useResource } from '../../services/query';
import { parseUsersPage } from '../../utils/usersPage';
import PageHeader from '../../components/ui/PageHeader';
import { LoadingState } from '../../components/ui/Feedback';
import { useSnackbar } from '../../context/SnackbarContext';
import { formatDateTime } from '../../utils/format';
import type { ModuleEntry } from '../../registry/modules';
import { localizedErrorMessage } from '../../utils/errors';

const searchInputSchema = z.object({ searchInput: z.string(), tag: z.string() });
const editingSchema = z.object({ editing: z.record(z.string(), z.unknown()).nullable() });

/**
 * CRM subscriber profile.
 * @interface CrmUser
 * @property {number} telegram_id - Subscriber Telegram id.
 * @property {string} [username] - Telegram @username.
 * @property {string} [first_name] - First name.
 * @property {string} language_code - Client language.
 * @property {number} points - Point balance.
 * @property {number} [referrer_id] - Referrer Telegram id.
 * @property {string[]} tags - Operator tags.
 * @property {string} notes - Operator notes.
 * @property {string} last_seen_at - Last activity timestamp.
 */
interface CrmUser {
  telegram_id: number;
  username: string | null;
  first_name: string | null;
  last_name: string | null;
  language_code: string | null;
  points: number;
  referrer_id: number | null;
  tags: string[];
  notes: string;
  last_seen_at: string | null;
}

/**
 * Audience CRM & Segmentation page: server-paginated subscriber table with
 * server-side search and tag filtering, tag and note editing, plus CSV/JSON
 * export.
 * @param {object} props - Component props.
 * @param {number} props.botId - Active bot id.
 * @param {ModuleEntry} props.module - CRM catalog entry.
 * @returns {React.ReactElement} The page.
 */
export default function UsersCrmPage({
  botId,
  module,
}: {
  botId: string;
  module: ModuleEntry;
}): React.ReactElement {
  const { t } = useTranslation();
  const { showSuccess, showError } = useSnackbar();
  const searchInputFormState = useStudioForm(
    () => ({ searchInput: '', tag: '' }),
    searchInputSchema,
  );
  const [searchInput, setSearchInput] = useFormField(searchInputFormState, 'searchInput');
  const [search, setSearch] = useState('');
  const [tag, setTag] = useFormField(searchInputFormState, 'tag');
  const editingFormState = useStudioForm(
    () => ({ editing: null as CrmUser | null }),
    editingSchema,
  );
  const [editing, setEditing] = useFormField(editingFormState, 'editing');
  const [params, updateParams] = useSearchParams();
  const page = Math.max(
    0,
    z.coerce.number().int().min(1).max(1000000).catch(1).parse(params.get('page')) - 1,
  );
  const rowsPerPage = [10, 25, 50, 100].includes(Number(params.get('size')))
    ? Number(params.get('size'))
    : 25;
  const orderBy = z
    .enum(['name', 'points', 'last_seen_at'])
    .catch('last_seen_at')
    .parse(params.get('sort'));
  const order = params.get('direction') === 'asc' ? 'asc' : 'desc';
  const updateTable = React.useCallback(
    (fields: Record<string, string>) => {
      updateParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          next.delete('page');
          for (const [k, v] of Object.entries(fields)) next.set(k, v);
          return next;
        },
        { replace: true },
      );
    },
    [updateParams],
  );
  const setPage = (index: number) => updateTable(index ? { page: String(index + 1) } : {});
  // Debounced search: keystrokes land in the query only after a short pause.
  useEffect(() => {
    if (search === searchInput.trim()) return;
    const timer = setTimeout(() => {
      setSearch(searchInput.trim());
      updateTable({});
    }, 350);
    return () => clearTimeout(timer);
  }, [searchInput, search, updateTable]);

  const queryParams = new URLSearchParams({
    page: String(page + 1),
    pageSize: String(rowsPerPage),
    sort: orderBy,
    direction: order,
  });
  if (search) queryParams.set('search', search);
  if (tag) queryParams.set('tag', tag);
  const query = queryParams.toString();

  const {
    data,
    error: loadError,
    loading,
    reload,
  } = useResource<unknown>(`/api/bots/${botId}/users?${query}`);

  // Distinct tag inventory for the filter dropdown (single page, tiny).
  const { data: tagsData } = useResource<string[]>(`/api/bots/${botId}/users/tags/distinct`);
  const availableTags = useMemo(() => tagsData ?? [], [tagsData]);

  const usersPage = useMemo(
    () => parseUsersPage<CrmUser>(data, page + 1, rowsPerPage),
    [data, page, rowsPerPage],
  );
  useEffect(() => {
    if (data && page > 0 && page * rowsPerPage >= usersPage.total) {
      updateTable({ page: String(Math.max(1, Math.ceil(usersPage.total / rowsPerPage))) });
    }
  }, [data, page, rowsPerPage, usersPage.total, updateTable]);
  const users = usersPage.items;
  const [error, setError] = useState<string | null>(null);

  /**
   * Saves tags and notes for a subscriber.
   * @returns {void}
   */
  function saveEditing(): void {
    if (!editing) return;
    command(`/api/bots/${botId}/users/${editing.telegram_id}`, {
      method: 'PATCH',
      body: JSON.stringify({ tags: editing.tags, notes: editing.notes }),
    })
      .then(() => {
        setEditing(null);
        showSuccess(t('crm.profileUpdated'));
        reload();
      })
      .catch((err: unknown) => {
        const message = localizedErrorMessage(err);
        setError(message);
        showError(message);
      });
  }

  const initialUser = React.useRef('');
  const [discard, setDiscard] = useState(false);
  const openUser = (user: CrmUser) => {
    initialUser.current = JSON.stringify(user);
    setEditing(user);
  };
  const closeUser = () => {
    if (editing && initialUser.current !== JSON.stringify(editing)) setDiscard(true);
    else setEditing(null);
  };
  return (
    <Box>
      <PageHeader
        title={module.name}
        subtitle={module.description}
        guide={module && <ModuleGuide entry={module} key={module.key} />}
        actions={
          !loadError &&
          !loading && (
            <Stack direction="row" spacing={1}>
              <Button
                size="small"
                disabled={loading || searchInput.trim() !== search || !usersPage.total}
                startIcon={<DownloadIcon />}
                onClick={() =>
                  void download(
                    `/api/bots/${botId}/users/export/csv?${queryParams}`,
                    'audience.csv',
                  ).catch((err) => setError(localizedErrorMessage(err)))
                }
              >
                {t('ux.exportScope', { count: usersPage.total, format: 'CSV' })}
              </Button>
              <Button
                size="small"
                disabled={loading || searchInput.trim() !== search || !usersPage.total}
                startIcon={<DownloadIcon />}
                onClick={() =>
                  void download(
                    `/api/bots/${botId}/users/export/json?${queryParams}`,
                    'audience.json',
                  ).catch((err) => setError(localizedErrorMessage(err)))
                }
              >
                {t('ux.exportScope', { count: usersPage.total, format: 'JSON' })}
              </Button>
            </Stack>
          )
        }
      />

      {(loadError || error) && (
        <Alert
          severity="error"
          sx={{ mb: 2 }}
          action={loadError ? <Button onClick={reload}>{t('actions.refresh')}</Button> : undefined}
        >
          {loadError ? t('ux.listFailed') : error}
        </Alert>
      )}

      <Card>
        {loadError ? null : loading && data === null ? (
          <LoadingState label={t('common.loading')} />
        ) : (
          <>
            <Stack
              direction="row"
              sx={{ p: 2, flexWrap: 'wrap', gap: 1 }}
              spacing={{ xs: 1, sm: 2 }}
            >
              <TextField
                size="small"
                placeholder={t('common.search')}
                value={searchInput}
                onChange={(event) => setSearchInput(event.target.value)}
                sx={{ maxWidth: 360, flex: 1 }}
                slotProps={{
                  input: {
                    startAdornment: (
                      <InputAdornment position="start">
                        <SearchIcon fontSize="small" />
                      </InputAdornment>
                    ),
                  },
                }}
              />
              <TextField
                select
                size="small"
                label={t('crm.tagFilter')}
                value={tag}
                onChange={(event) => {
                  setTag(event.target.value);
                  setPage(0);
                }}
                sx={{ minWidth: 180 }}
                disabled={availableTags.length === 0}
              >
                <MenuItem value="">{t('crm.allTags')}</MenuItem>
                {availableTags.map((option) => (
                  <MenuItem key={option} value={option}>
                    {option}
                  </MenuItem>
                ))}
              </TextField>
              <Box sx={{ flexGrow: 1 }} />
              <Typography
                variant="caption"
                sx={{
                  color: 'text.secondary',
                  alignSelf: 'center',
                }}
              >
                {t('crm.subscriberCount', { count: usersPage.total })}
              </Typography>
            </Stack>
            <TableContainer sx={{ overflowX: 'auto' }}>
              <Table size="small" aria-label={t('crm.tableAria')}>
                <TableHead>
                  <TableRow>
                    <TableCell>
                      <TableSortLabel
                        active={orderBy === 'name'}
                        direction={orderBy === 'name' ? order : 'asc'}
                        onClick={() => {
                          const isAsc = orderBy === 'name' && order === 'asc';
                          updateTable({ sort: 'name', direction: isAsc ? 'desc' : 'asc' });
                        }}
                      >
                        {t('crm.user')}
                      </TableSortLabel>
                    </TableCell>
                    <TableCell>{t('crm.language')}</TableCell>
                    <TableCell align="right">
                      <TableSortLabel
                        active={orderBy === 'points'}
                        direction={orderBy === 'points' ? order : 'asc'}
                        onClick={() => {
                          const isAsc = orderBy === 'points' && order === 'asc';
                          updateTable({ sort: 'points', direction: isAsc ? 'desc' : 'asc' });
                        }}
                      >
                        {t('crm.points')}
                      </TableSortLabel>
                    </TableCell>
                    <TableCell>{t('crm.tags')}</TableCell>
                    <TableCell>
                      <TableSortLabel
                        active={orderBy === 'last_seen_at'}
                        direction={orderBy === 'last_seen_at' ? order : 'asc'}
                        onClick={() => {
                          const isAsc = orderBy === 'last_seen_at' && order === 'asc';
                          updateTable({ sort: 'last_seen_at', direction: isAsc ? 'desc' : 'asc' });
                        }}
                      >
                        {t('crm.lastSeen')}
                      </TableSortLabel>
                    </TableCell>
                    <TableCell align="right" sx={{ display: { xs: 'none', sm: 'table-cell' } }}>
                      {t('common.actions')}
                    </TableCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {users.map((user) => (
                    <TableRow key={user.telegram_id}>
                      <TableCell>
                        <IconButton
                          aria-label={t('ux.editPerson', {
                            name: user.first_name || user.username || user.telegram_id,
                          })}
                          size="small"
                          sx={{ display: { xs: 'inline-flex', sm: 'none' } }}
                          onClick={() => openUser(user)}
                        >
                          <EditIcon fontSize="small" />
                        </IconButton>
                        <Typography
                          variant="body2"
                          sx={{
                            fontWeight: 600,
                          }}
                        >
                          {user.first_name ?? t('crm.unknown')} {user.last_name ?? ''}
                        </Typography>
                        <Typography
                          variant="caption"
                          sx={{
                            color: 'text.secondary',
                          }}
                        >
                          {user.username ? `@${user.username} ` : ''}
                          {user.telegram_id}
                        </Typography>
                      </TableCell>
                      <TableCell>{user.language_code ?? '-'}</TableCell>
                      <TableCell align="right">{user.points}</TableCell>
                      <TableCell>
                        <Stack direction="row" spacing={0.5} sx={{ flexWrap: 'wrap', gap: 0.5 }}>
                          {user.tags.map((tag) => (
                            <Chip key={tag} size="small" label={tag} />
                          ))}
                        </Stack>
                      </TableCell>
                      <TableCell>{formatDateTime(user.last_seen_at)}</TableCell>
                      <TableCell align="right" sx={{ display: { xs: 'none', sm: 'table-cell' } }}>
                        <TelegramTools
                          compact
                          botId={botId}
                          target={String(user.telegram_id)}
                          title={user.first_name || user.username || String(user.telegram_id)}
                          type="private"
                        />
                        <IconButton
                          aria-label={t('ux.editPerson', {
                            name: user.first_name || user.username || user.telegram_id,
                          })}
                          size="small"
                          onClick={() => openUser(user)}
                        >
                          <EditIcon fontSize="small" />
                        </IconButton>
                      </TableCell>
                    </TableRow>
                  ))}
                  {users.length === 0 && (
                    <TableRow>
                      <TableCell colSpan={6}>
                        <Typography
                          align="center"
                          sx={{
                            color: 'text.secondary',
                            py: 3,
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
            <TablePagination
              labelRowsPerPage={t('guide.rows')}
              labelDisplayedRows={({ from, to, count }) =>
                count === 0 ? t('ux.emptyRows') : t('ux.pageRows', { from, to, count })
              }
              getItemAriaLabel={(type) => t('ux.page.' + type)}
              component="div"
              count={usersPage.total}
              page={page}
              onPageChange={(_event, value: number) => setPage(value)}
              rowsPerPage={rowsPerPage}
              onRowsPerPageChange={(event) => {
                updateTable({ size: event.target.value });
              }}
              rowsPerPageOptions={[10, 25, 50, 100]}
            />
          </>
        )}
      </Card>

      <ConfirmDialog
        open={discard}
        title={t('common.unsavedTitle')}
        message={t('common.unsaved')}
        confirmLabel={t('ux.leave')}
        cancelLabel={t('ux.keepEditing')}
        onCancel={() => setDiscard(false)}
        onConfirm={() => {
          setDiscard(false);
          setEditing(null);
        }}
      />
      <Dialog open={Boolean(editing)} onClose={closeUser} maxWidth="sm" fullWidth>
        <DialogTitle>
          {editing?.first_name ?? t('crm.subscriber')} - {editing?.telegram_id}
        </DialogTitle>
        <DialogContent>
          <Stack spacing={2} sx={{ pt: 1 }}>
            <TextField
              label={t('crm.tagsLabel')}
              value={editing?.tags.join(', ') ?? ''}
              onChange={(event) =>
                setEditing((current) =>
                  current
                    ? {
                        ...current,
                        tags: event.target.value
                          .split(',')
                          .map((entry) => entry.trim())
                          .filter(Boolean),
                      }
                    : current,
                )
              }
              fullWidth
              size="small"
            />
            <TextField
              label={t('crm.internalNotes')}
              multiline
              minRows={3}
              value={editing?.notes ?? ''}
              onChange={(event) =>
                setEditing((current) =>
                  current ? { ...current, notes: event.target.value } : current,
                )
              }
              fullWidth
              size="small"
            />
          </Stack>
        </DialogContent>
        <DialogActions>
          {editing && (
            <TelegramTools
              botId={botId}
              target={String(editing.telegram_id)}
              title={editing.first_name || editing.username || String(editing.telegram_id)}
              type="private"
            />
          )}
          <Button onClick={closeUser}>{t('actions.cancel')}</Button>
          <Button variant="contained" onClick={saveEditing}>
            {t('actions.save')}
          </Button>
        </DialogActions>
      </Dialog>
    </Box>
  );
}
