import { useStudioForm, useFormField, z } from '../hooks/useStudioForm';
import React, { useCallback, useEffect, useState } from 'react';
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
  IconButton,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  TextField,
  Tooltip,
  Typography,
  useMediaQuery,
  useTheme,
} from '@mui/material';
import AddIcon from '@mui/icons-material/Add';
import EditIcon from '@mui/icons-material/Edit';
import DeleteIcon from '@mui/icons-material/Delete';
import GroupsOutlinedIcon from '@mui/icons-material/GroupsOutlined';
import PersonSearchIcon from '@mui/icons-material/PersonSearch';
import { useTranslation } from 'react-i18next';
import { read, command } from '../services/query';
import { LiveTelegramProfile } from './TelegramProfileSummary';
import ScanAccountChats from './ScanAccountChats';
import ConfirmDialog from './ui/ConfirmDialog';
import ScanAccountWizardDialog from './ScanAccountWizardDialog';
import { localizedErrorMessage } from '../utils/errors';

const renameValueSchema = z.object({ renameValue: z.string() });

/** Scan account row as returned by the API. */
interface ScanAccountRow {
  id: string;
  phone: string;
  label: string | null;
  username: string | null;
  firstName: string | null;
  status: string;
  lastUsedAt: string | null;
}

/** Formats an ISO date compactly for the last-used column. */
function formatWhen(iso: string | null): string {
  return iso ? iso.slice(0, 16).replace('T', ' ') : '—';
}

/**
 * Scan accounts panel for one bot: the MTProto user accounts available for
 * the file-search backfill. Connects via the login wizard, lists status,
 * renames and removes accounts.
 *
 * @param {object} props - Component props.
 * @param {string} props.botId - Active bot id.
 * @returns {React.ReactElement} The section.
 */
export default function ScanAccountsSection({ botId }: { botId: string }): React.ReactElement {
  const { t } = useTranslation();
  const theme = useTheme();
  const compactDialogs = useMediaQuery(theme.breakpoints.down('sm'));
  const [rows, setRows] = useState<ScanAccountRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [openChatsFor, setOpenChatsFor] = useState<string | null>(null);
  const [wizardOpen, setWizardOpen] = useState(false);
  const [renaming, setRenaming] = useState<ScanAccountRow | null>(null);
  const renameValueFormState = useStudioForm(() => ({ renameValue: '' }), renameValueSchema);
  const [renameValue, setRenameValue] = useFormField(renameValueFormState, 'renameValue');
  const [deleting, setDeleting] = useState<ScanAccountRow | null>(null);

  /**
   * Reloads the account list.
   */
  const refresh = useCallback((): void => {
    read<ScanAccountRow[]>(`/api/bots/${botId}/scan-accounts`)
      .then(setRows)
      .catch((err: Error) => setError(localizedErrorMessage(err)))
      .finally(() => setLoading(false));
  }, [botId]);

  useEffect(() => {
    setLoading(true);
    refresh();
  }, [refresh]);

  /**
   * Saves the rename dialog.
   */
  function submitRename(): void {
    if (!renaming) return;
    command(`/api/bots/${botId}/scan-accounts/${renaming.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ label: renameValue }),
    })
      .then(() => {
        setRenaming(null);
        refresh();
      })
      .catch((err: Error) => setError(localizedErrorMessage(err)));
  }

  /**
   * Confirms deletion (server logs the session out best-effort).
   */
  function confirmDelete(): void {
    if (!deleting) return;
    command(`/api/bots/${botId}/scan-accounts/${deleting.id}`, { method: 'DELETE' })
      .then(() => {
        setDeleting(null);
        refresh();
      })
      .catch((err: Error) => setError(localizedErrorMessage(err)));
  }

  /**
   * Human display name for an account.
   */
  function displayName(row: ScanAccountRow): string {
    return row.firstName || row.username || row.phone;
  }

  return (
    <Card>
      <CardContent>
        <Stack
          direction="row"
          sx={{
            justifyContent: 'space-between',
            alignItems: 'center',
            mb: 2,
            flexWrap: 'wrap',
            gap: 1,
          }}
        >
          <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
            <PersonSearchIcon color="action" fontSize="small" />
            <Typography variant="subtitle1" sx={{ fontWeight: 700 }}>
              {t('scanAccounts.title')}
            </Typography>
            {!loading && <Chip size="small" label={rows.length} />}
          </Stack>
          <Button
            size="small"
            variant="contained"
            startIcon={<AddIcon />}
            onClick={() => setWizardOpen(true)}
          >
            {t('scanAccounts.add')}
          </Button>
        </Stack>

        {rows.some((row) => row.status === 'key_unavailable') && (
          <Alert severity="warning" sx={{ mb: 2 }}>
            {t('errors.SESSION_KEY_UNAVAILABLE')}
          </Alert>
        )}
        {error && (
          <Alert severity="error" sx={{ mb: 2 }} onClose={() => setError(null)}>
            {error}
          </Alert>
        )}

        {loading ? (
          <Typography variant="body2" sx={{ color: 'text.secondary' }}>
            {t('common.loading')}
          </Typography>
        ) : rows.length === 0 ? (
          <Stack spacing={1} sx={{ py: 2 }}>
            <Alert severity="info">{t('scanAccounts.empty')}</Alert>
            <Typography variant="caption" sx={{ color: 'text.secondary' }}>
              {t('scanAccounts.securityNote')}
            </Typography>
          </Stack>
        ) : (
          <>
            <TableContainer sx={{ overflowX: 'auto' }}>
              <Table size="small" aria-label={t('scanAccounts.title')}>
                <TableHead>
                  <TableRow>
                    <TableCell>{t('scanAccounts.colAccount')}</TableCell>
                    <TableCell>{t('scanAccounts.colPhone')}</TableCell>
                    <TableCell>{t('scanAccounts.colLabel')}</TableCell>
                    <TableCell>{t('scanAccounts.colStatus')}</TableCell>
                    <TableCell>{t('scanAccounts.colLastUsed')}</TableCell>
                    <TableCell align="right">{t('common.actions')}</TableCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {rows.map((row) => (
                    <React.Fragment key={row.id}>
                      <TableRow>
                        <TableCell>
                          <LiveTelegramProfile
                            key={`${botId}:${row.id}:${row.status}`}
                            endpoint={`/api/bots/${botId}/scan-accounts/${row.id}/profile`}
                            title={displayName(row)}
                            username={row.username}
                            kind="account"
                          />
                        </TableCell>
                        <TableCell>
                          <Typography variant="body2" sx={{ fontFamily: 'monospace' }}>
                            {row.phone}
                          </Typography>
                        </TableCell>
                        <TableCell>
                          {row.label ? (
                            <Chip size="small" variant="outlined" label={row.label} />
                          ) : (
                            '—'
                          )}
                        </TableCell>
                        <TableCell>
                          <Chip
                            size="small"
                            color={row.status === 'active' ? 'success' : 'error'}
                            label={
                              row.status === 'active'
                                ? t('scanAccounts.statusActive')
                                : row.status === 'key_unavailable'
                                  ? t('scanAccounts.keyMissing')
                                  : t('scanAccounts.statusExpired')
                            }
                          />
                        </TableCell>
                        <TableCell>{formatWhen(row.lastUsedAt)}</TableCell>
                        <TableCell align="right">
                          <Tooltip title={t('scanAccounts.tabChats')}>
                            <IconButton
                              size="small"
                              color={openChatsFor === row.id ? 'primary' : 'default'}
                              disabled={row.status !== 'active'}
                              aria-label={t('scanAccounts.tabChats')}
                              aria-expanded={openChatsFor === row.id}
                              aria-controls={
                                openChatsFor === row.id ? `scan-chats-${row.id}` : undefined
                              }
                              onClick={() =>
                                setOpenChatsFor(openChatsFor === row.id ? null : row.id)
                              }
                            >
                              <GroupsOutlinedIcon fontSize="small" />
                            </IconButton>
                          </Tooltip>
                          <Tooltip title={t('scanAccounts.rename')}>
                            <IconButton
                              size="small"
                              aria-label={`${t('scanAccounts.rename')} ${displayName(row)}`}
                              onClick={() => {
                                setRenaming(row);
                                setRenameValue(row.label ?? '');
                              }}
                            >
                              <EditIcon fontSize="small" />
                            </IconButton>
                          </Tooltip>
                          <Tooltip title={t('actions.delete')}>
                            <IconButton
                              size="small"
                              aria-label={`${t('actions.delete')} ${displayName(row)}`}
                              onClick={() => setDeleting(row)}
                            >
                              <DeleteIcon fontSize="small" />
                            </IconButton>
                          </Tooltip>
                        </TableCell>
                      </TableRow>
                      {openChatsFor === row.id && (
                        <TableRow>
                          <TableCell colSpan={6}>
                            <ScanAccountChats
                              botId={botId}
                              accountId={row.id}
                              panelId={`scan-chats-${row.id}`}
                            />
                          </TableCell>
                        </TableRow>
                      )}
                    </React.Fragment>
                  ))}
                </TableBody>
              </Table>
            </TableContainer>
            <Box sx={{ mt: 1.5 }}>
              <Typography variant="caption" sx={{ color: 'text.secondary' }}>
                {t('scanAccounts.securityNote')}
              </Typography>
            </Box>
          </>
        )}
      </CardContent>

      <ScanAccountWizardDialog
        open={wizardOpen}
        botId={botId}
        onClose={() => setWizardOpen(false)}
        onConnected={() => {
          setWizardOpen(false);
          refresh();
        }}
      />

      <Dialog
        open={Boolean(renaming)}
        onClose={() => setRenaming(null)}
        maxWidth="xs"
        fullWidth
        fullScreen={compactDialogs}
      >
        <DialogTitle>{t('scanAccounts.renameTitle')}</DialogTitle>
        <DialogContent>
          <TextField
            label={t('scanAccounts.labelField')}
            size="small"
            fullWidth
            sx={{ mt: 1 }}
            value={renameValue}
            onChange={(event) => setRenameValue(event.target.value)}
          />
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setRenaming(null)}>{t('actions.cancel')}</Button>
          <Button variant="contained" onClick={submitRename}>
            {t('actions.save')}
          </Button>
        </DialogActions>
      </Dialog>

      <ConfirmDialog
        open={Boolean(deleting)}
        title={t('actions.delete')}
        message={t('scanAccounts.deleteConfirm', { name: deleting ? displayName(deleting) : '' })}
        onConfirm={confirmDelete}
        onCancel={() => setDeleting(null)}
      />
    </Card>
  );
}
