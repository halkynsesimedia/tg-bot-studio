import React, { useMemo } from 'react';
import {
  Box,
  Card,
  CardContent,
  Chip,
  IconButton,
  Stack,
  Tooltip,
  Typography,
} from '@mui/material';
import EditIcon from '@mui/icons-material/Edit';
import ContentCopyIcon from '@mui/icons-material/ContentCopy';
import DeleteIcon from '@mui/icons-material/Delete';
import AccessTimeIcon from '@mui/icons-material/AccessTime';
import { useTranslation } from 'react-i18next';
import { formatDateTime } from '../utils/format';

export type CalendarRow = Record<string, unknown>;

function dayKeyOf(rawIso: unknown): string {
  const str = String(rawIso ?? '').trim();
  const ts = Date.parse(str);
  if (!Number.isFinite(ts)) return 'unscheduled';
  const d = new Date(ts);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function dayHeading(dayKey: string, locale: string): string {
  if (dayKey === 'unscheduled') return '—';
  const [y, m, d] = dayKey.split('-').map(Number);
  const date = new Date(y, (m || 1) - 1, d || 1);
  return new Intl.DateTimeFormat(locale || undefined, {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  }).format(date);
}

function timeOf(rawIso: unknown): string {
  const ts = Date.parse(String(rawIso ?? ''));
  if (!Number.isFinite(ts)) return '--:--';
  const d = new Date(ts);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function statusColor(status: string): 'warning' | 'success' | 'error' | 'info' | 'default' {
  switch (status) {
    case 'pending':
      return 'warning';
    case 'done':
      return 'success';
    case 'failed':
      return 'error';
    case 'sending':
      return 'info';
    default:
      return 'default';
  }
}

function stripHtmlSnippet(raw: unknown): string {
  return String(raw ?? '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 180);
}

/**
 * Grouped-by-day editorial calendar timeline for scheduled posts.
 */
export default function SchedulerCalendarView({
  rows,
  chatLabelFor,
  onEdit,
  onDuplicate,
  onDelete,
}: {
  rows: CalendarRow[];
  chatLabelFor: (chatId: string) => string;
  onEdit: (row: CalendarRow) => void;
  onDuplicate: (row: CalendarRow) => void;
  onDelete: (row: CalendarRow) => void;
}): React.ReactElement {
  const { t, i18n } = useTranslation();

  const grouped = useMemo(() => {
    const map = new Map<string, CalendarRow[]>();
    const sorted = [...rows].sort((a, b) => {
      const ta = Date.parse(String(a.scheduled_at ?? a.scheduledAt ?? '')) || 0;
      const tb = Date.parse(String(b.scheduled_at ?? b.scheduledAt ?? '')) || 0;
      return tb - ta;
    });
    for (const row of sorted) {
      const key = dayKeyOf(row.scheduled_at ?? row.scheduledAt);
      const list = map.get(key) ?? [];
      list.push(row);
      map.set(key, list);
    }
    return [...map.entries()];
  }, [rows]);

  if (grouped.length === 0) {
    return (
      <Box sx={{ p: 3, textAlign: 'center' }}>
        <Typography variant="body2" color="text.secondary">
          {t('common.noRecords')}
        </Typography>
      </Box>
    );
  }

  return (
    <Stack spacing={2.5} sx={{ p: 1.5 }}>
      {grouped.map(([dayKey, dayRows]) => (
        <Box key={dayKey}>
          <Stack direction="row" spacing={1} sx={{ alignItems: 'center', mb: 1 }}>
            <Typography variant="subtitle2" sx={{ fontWeight: 700, textTransform: 'capitalize' }}>
              {dayHeading(dayKey, i18n.language)}
            </Typography>
            <Chip size="small" variant="outlined" label={dayRows.length} />
          </Stack>

          <Stack spacing={1}>
            {dayRows.map((row) => {
              const scheduledRaw = row.scheduled_at ?? row.scheduledAt;
              const status = String(row.status ?? 'pending');
              const targetId = String(row.target_chat_id ?? row.targetChatId ?? '');
              const snippet = stripHtmlSnippet(row.message_text ?? row.messageText);

              return (
                <Card key={String(row.id ?? Math.random())} variant="outlined">
                  <CardContent sx={{ py: 1.25, '&:last-child': { pb: 1.25 } }}>
                    <Stack
                      direction={{ xs: 'column', sm: 'row' }}
                      spacing={1.5}
                      sx={{ alignItems: { sm: 'center' }, justifyContent: 'space-between' }}
                    >
                      <Box sx={{ minWidth: 0, flex: 1 }}>
                        <Stack
                          direction="row"
                          spacing={0.75}
                          useFlexGap
                          sx={{ alignItems: 'center', flexWrap: 'wrap', mb: 0.5 }}
                        >
                          <Chip
                            size="small"
                            icon={<AccessTimeIcon />}
                            label={timeOf(scheduledRaw)}
                          />
                          <Chip
                            size="small"
                            color={statusColor(status)}
                            label={status}
                          />
                          {targetId && (
                            <Chip
                              size="small"
                              variant="outlined"
                              label={chatLabelFor(targetId)}
                            />
                          )}
                          <Typography variant="caption" color="text.secondary">
                            {formatDateTime(String(scheduledRaw ?? ''))}
                          </Typography>
                        </Stack>
                        <Typography variant="body2" sx={{ color: 'text.primary' }}>
                          {snippet || '—'}
                        </Typography>
                      </Box>

                      <Stack direction="row" spacing={0.25} sx={{ flexShrink: 0 }}>
                        <Tooltip title={t('crud.duplicate')}>
                          <IconButton size="small" onClick={() => onDuplicate(row)}>
                            <ContentCopyIcon fontSize="small" />
                          </IconButton>
                        </Tooltip>
                        <Tooltip title={t('actions.edit')}>
                          <span>
                            <IconButton
                              size="small"
                              disabled={status !== 'pending'}
                              onClick={() => onEdit(row)}
                            >
                              <EditIcon fontSize="small" />
                            </IconButton>
                          </span>
                        </Tooltip>
                        <Tooltip title={t('actions.delete')}>
                          <span>
                            <IconButton
                              size="small"
                              disabled={status === 'sending'}
                              onClick={() => onDelete(row)}
                            >
                              <DeleteIcon fontSize="small" />
                            </IconButton>
                          </span>
                        </Tooltip>
                      </Stack>
                    </Stack>
                  </CardContent>
                </Card>
              );
            })}
          </Stack>
        </Box>
      ))}
    </Stack>
  );
}
