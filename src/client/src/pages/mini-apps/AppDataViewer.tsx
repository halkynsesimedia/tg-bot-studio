import { useStudioForm, useFormField, z } from '../../hooks/useStudioForm';
import { useResource } from '../../services/query';

import React, { useState } from 'react';

import {
  Alert,
  Box,
  Button,
  Checkbox,
  FormControlLabel,
  TablePagination,
  Stack,
  Tab,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableRow,
  Tabs,
  Typography,
} from '@mui/material';

import { useTranslation } from 'react-i18next';
import { command, download } from '../../services/query';

import ConfirmDialog from '../../components/ui/ConfirmDialog';

import { localizedErrorMessage } from '../../utils/errors';
import { type MiniApp } from './catalog';

const filterFormSchema = z.object({ unresolved: z.boolean() });

export function AppDataViewer({
  botId,
  app,
  showAll = false,
}: {
  showAll?: boolean;
  botId: string;
  app?: MiniApp;
}): React.ReactElement {
  const { t } = useTranslation();
  const [tab, setTab] = useState(!app ? 2 : app.templateType === 'forms' ? 1 : 0);
  const [page, setPage] = useState(0);
  const filterForm = useStudioForm(() => ({ unresolved: !showAll }), filterFormSchema);
  const [unresolved, setUnresolved] = useFormField(filterForm, 'unresolved');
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
  const data = useResource<{
    rows: Record<string, unknown>[];
    total: number;
    retentionDays?: number;
  }>(path);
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
      const result = await command<{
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
        const result = await command<{ state: string }>(`${base}/payments/retry`, {
          method: 'POST',
          body: JSON.stringify({ chargeId, checkedHistory }),
        });
        if (result.state !== 'paid') setError(t('reliability.mismatch'));
        data.reload();
      } else if (app) {
        await download(`${base}/${app.id}/forms?format=download`, app.slug + '.csv');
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
