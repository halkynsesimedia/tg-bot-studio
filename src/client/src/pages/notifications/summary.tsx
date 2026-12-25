import { useEffect, createContext, useContext, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Badge } from '@mui/material';
import {
  readOptions,
  useSessionVersion,
  command,
  studioClient,
  resourceKey,
} from '../../services/query';
import type { Summary } from '../../../../server/notifications/contract';

const endpoint = '/api/notifications/summary';
const SummaryContext = createContext<Summary | undefined>(undefined);
export function NotificationProvider({ children }: { children: ReactNode }) {
  const version = useSessionVersion();
  useEffect(() => {
    if (
      'serviceWorker' in navigator &&
      'Notification' in window &&
      Notification.permission === 'granted'
    )
      void import('./push').then((m) => m.resume()).catch(() => undefined);
  }, [version]);
  const { data } = useQuery({
    ...readOptions<Summary>(endpoint),
    refetchInterval: 10000,
    refetchOnWindowFocus: 'always',
    refetchOnMount: 'always',
  });
  return <SummaryContext.Provider value={data}>{children}</SummaryContext.Provider>;
}
export const useNotificationSummary = () => useContext(SummaryContext);
export function MenuIndicator({ children }: { children: ReactNode }) {
  const summary = useNotificationSummary();
  return (
    <Badge variant="dot" color="warning" invisible={!summary?.unread}>
      {children}
    </Badge>
  );
}
export async function acknowledge(through: number) {
  const queryKey = resourceKey(endpoint);
  const result = await command<Summary>('/api/notifications/seen', {
    method: 'POST',
    body: JSON.stringify({ through }),
  });
  await studioClient.cancelQueries({ queryKey });
  studioClient.setQueryData<Summary>(queryKey, (prev) =>
    prev && prev.seen > result.seen ? prev : result,
  );
  void studioClient.invalidateQueries({ queryKey });
}
