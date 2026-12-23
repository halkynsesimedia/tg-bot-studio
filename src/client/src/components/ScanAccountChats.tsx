import { useEffect, useState } from 'react';
import { Alert, Button, Divider, Stack, Typography } from '@mui/material';
import { useTranslation } from 'react-i18next';
import { useResource } from '../services/query';
import { TelegramProfileSummary, type TelegramProfile } from './TelegramProfileSummary';

interface ScanChatsPage {
  page: number;
  hasMore: boolean;
  chats: Array<TelegramProfile & { id: string; type: string }>;
}

export default function ScanAccountChats({
  botId,
  accountId,
  panelId,
}: {
  botId: string;
  accountId: string;
  panelId: string;
}) {
  const { t } = useTranslation();
  const [page, setPage] = useState(0);
  const { data, loading, error, reload } = useResource<ScanChatsPage>(
    `/api/bots/${botId}/scan-accounts/${accountId}/chats?page=${page}`,
  );
  const current = !error && data?.page === page ? data : null;

  useEffect(() => {
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') reload();
    }, 60_000);
    return () => window.clearInterval(timer);
  }, [reload]);

  return (
    <Stack id={panelId} spacing={1.5} sx={{ p: 1.25 }} aria-busy={loading}>
      <Typography variant="subtitle2">{t('scanAccounts.tabChats')}</Typography>
      {error && (
        <Alert
          severity="warning"
          action={
            <Button color="inherit" size="small" onClick={reload}>
              {t('actions.refresh')}
            </Button>
          }
        >
          {t('scanAccounts.chatsUnavailable')}
        </Alert>
      )}
      {current ? (
        current.chats.length ? (
          <Stack divider={<Divider flexItem />} spacing={1}>
            {current.chats.map((chat) => (
              <Stack
                key={chat.id}
                direction="row"
                spacing={1}
                sx={{ justifyContent: 'space-between', alignItems: 'flex-start' }}
              >
                <TelegramProfileSummary title={chat.title} kind={chat.type} profile={chat} />
                <Typography variant="caption" color="text.secondary">
                  {t(
                    chat.type === 'channel'
                      ? 'connections.typeChannel'
                      : chat.type === 'supergroup'
                        ? 'connections.typeSupergroup'
                        : 'connections.typeGroup',
                  )}
                </Typography>
              </Stack>
            ))}
          </Stack>
        ) : (
          <Typography variant="body2" color="text.secondary">
            {t('scanAccounts.noChats')}
          </Typography>
        )
      ) : (
        loading && (
          <Typography variant="body2" role="status">
            {t('common.loading')}
          </Typography>
        )
      )}
      {(page > 0 || current?.hasMore) && (
        <Stack direction="row" spacing={1}>
          <Button size="small" disabled={!page || loading} onClick={() => setPage(page - 1)}>
            {t('actions.previous')}
          </Button>
          <Button
            size="small"
            disabled={!current?.hasMore || loading}
            onClick={() => setPage(page + 1)}
          >
            {t('actions.next')}
          </Button>
        </Stack>
      )}
    </Stack>
  );
}
