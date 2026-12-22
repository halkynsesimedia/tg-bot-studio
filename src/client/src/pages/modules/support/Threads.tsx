import FilterList from '@mui/icons-material/FilterList';
import { useState } from 'react';
import { Box, Chip, Stack, Typography, alpha } from '@mui/material';
import { useTranslation } from 'react-i18next';
import { formatDateTime } from '../../../utils/format';

export interface SupportThread {
  telegram_id: number;
  sender_name: string | null;
  message_count: number;
  last_activity: string;
  last_message: string | null;
  last_media_type?: string | null;
  unanswered_count: number;
}

export function Threads({
  threads,
  selected,
  select,
}: {
  threads: SupportThread[];
  selected: number | null;
  select: (id: number) => void;
}) {
  const { t } = useTranslation();
  const [waitingOnly, setWaitingOnly] = useState(false);
  const waiting = threads.filter((row) => row.unanswered_count > 0);
  const rows = waitingOnly ? waiting : threads;
  return (
    <>
      <Stack direction="row" sx={{ flexWrap: 'wrap', alignItems: 'center', gap: 1, mb: 1.5 }}>
        <Typography variant="subtitle2" component="h3">
          {t('support.conversations', { count: threads.length })}
        </Typography>
        {(waitingOnly || waiting.length > 0) && (
          <Chip
            size="small"
            color="warning"
            variant={waitingOnly ? 'filled' : 'outlined'}
            onClick={() => setWaitingOnly(!waitingOnly)}
            aria-pressed={waitingOnly}
            icon={<FilterList />}
            label={t('support.awaitingChats', { count: waiting.length })}
            title={t('support.filter')}
            aria-label={t('support.filter') + ' (' + waiting.length + ')'}
          />
        )}
      </Stack>
      <Stack spacing={1} sx={{ maxHeight: 600, overflowY: 'auto', pr: 0.5 }}>
        {rows.map((thread) => {
          const active = selected === thread.telegram_id;
          const pending = thread.unanswered_count > 0;
          return (
            <Box
              key={thread.telegram_id}
              component="button"
              type="button"
              aria-pressed={active}
              id={'thread-' + thread.telegram_id}
              onClick={() => select(thread.telegram_id)}
              sx={{
                p: 1.25,
                flexShrink: 0,
                textAlign: 'left',
                color: 'inherit',
                borderRadius: 1.5,
                cursor: 'pointer',
                border: '1px solid',
                borderColor: active ? 'primary.main' : 'divider',
                boxShadow: pending
                  ? (theme) => 'inset 4px 0 ' + theme.palette.warning.main
                  : undefined,
                bgcolor: active
                  ? 'action.selected'
                  : pending
                    ? (theme) => alpha(theme.palette.warning.main, 0.09)
                    : 'background.paper',
                '&:hover': { bgcolor: 'action.hover' },
              }}
            >
              <Stack direction="row" sx={{ alignItems: 'center', gap: 0.75 }}>
                <Typography
                  variant="body2"
                  noWrap
                  sx={{ flex: 1, fontWeight: pending ? 750 : 550 }}
                >
                  {thread.sender_name || t('support.userFallback', { id: thread.telegram_id })}
                </Typography>
                {pending && (
                  <Chip
                    color="warning"
                    size="small"
                    label={t('support.waiting') + ' · ' + thread.unanswered_count}
                  />
                )}
              </Stack>
              <Typography
                variant="caption"
                noWrap
                sx={{ color: pending ? 'text.primary' : 'text.secondary', display: 'block' }}
              >
                {thread.last_message ||
                  t('support.kind.' + thread.last_media_type, {
                    defaultValue: t('support.mediaPlaceholder'),
                  })}
              </Typography>
              <Typography variant="caption" sx={{ color: 'text.secondary' }}>
                {t('support.msgsCount', { count: thread.message_count })} ·{' '}
                {formatDateTime(thread.last_activity)}
              </Typography>
            </Box>
          );
        })}
        {!rows.length && (
          <Typography variant="body2" sx={{ color: 'text.secondary' }}>
            {t(waitingOnly ? 'support.caughtUp' : 'common.empty')}
          </Typography>
        )}
      </Stack>
    </>
  );
}
