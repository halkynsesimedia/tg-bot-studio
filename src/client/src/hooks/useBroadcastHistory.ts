import { useCallback, useEffect, useState } from 'react';
import type { BroadcastRow } from '../../../server/modules/broadcast/broadcast.entity';
import { useQuery } from '@tanstack/react-query';
import { read, readOptions, resourceKey, studioClient, useSessionVersion } from '../services/query';
import { useLiveStream } from './useLiveStream';
import { localizedErrorMessage } from '../utils/errors';

interface Page {
  items: BroadcastRow[];
  nextCursor: string | null;
}

// Both SSE detail reads and whole-page reloads must respect the same ordering.
export function mergeProgress(previous: Page | undefined, next: Page): Page {
  if (!previous) return next;
  const rows = new Map(previous.items.map((row) => [row.id, row]));
  const total = (row: BroadcastRow) => row.success_count + row.failed_count + row.unconfirmedCount;
  return {
    ...next,
    items: next.items.map((row) => {
      const older = rows.get(row.id);
      if (!older) return row;
      if (['done', 'cancelled', 'failed'].includes(older.status) && older.status !== row.status)
        return older;
      if (older.status === 'running' && row.status === 'queued') return older;
      return total(older) > total(row) ? older : row;
    }),
  };
}
/** A cursor navigates whole experiments. Progress refreshes only the affected record. */
export function useBroadcastHistory(botId: string) {
  useSessionVersion();
  const [cursors, setCursors] = useState<string[]>([]);

  const [error, setError] = useState('');

  const [changed, setChanged] = useState(false);
  const before = cursors.at(-1);
  const base = `/api/bots/${botId}/broadcasts`;
  const path = base + '?page=1' + (before ? '&before=' + encodeURIComponent(before) : '');
  const {
    data: page,
    isLoading: loading,
    error: loadError,
    refetch,
  } = useQuery({
    ...readOptions<Page>(path),
    staleTime: 0,
    structuralSharing: (prev, next) => mergeProgress(prev as Page | undefined, next as Page),
  });
  const reload = useCallback(() => {
    setChanged(false);
    setError('');
    if (before) setCursors([]);
    else void refetch({ cancelRefetch: false });
  }, [before, refetch]);
  const refresh = useCallback(
    (id: string) => {
      const key = resourceKey(path);
      void read<BroadcastRow>(base + '/' + encodeURIComponent(id))
        .then((latest) => {
          studioClient.setQueryData<Page>(
            key,
            (old) =>
              old && {
                ...old,
                items: old.items.map((row) => (row.id === latest.id ? latest : row)),
              },
          );
        })
        .catch((err) => setError(localizedErrorMessage(err)));
    },
    [base, path],
  );
  useEffect(() => {
    setChanged(false);
    setError('');
  }, [path]);
  useLiveStream('broadcasts', botId, (id) => {
    if (id && page?.items.some((row) => row.id === id)) refresh(id);
    else setChanged(true);
  });
  const activeIds = page?.items
    .filter((row) => ['scheduled', 'queued', 'running'].includes(row.status))
    .map((row) => row.id)
    .join(',');
  useEffect(() => {
    if (!activeIds) return;
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') activeIds.split(',').forEach(refresh);
    }, 15000);
    return () => window.clearInterval(timer);
  }, [activeIds, refresh]);
  return {
    rows: page?.items ?? null,
    loading,
    error: error || (loadError ? localizedErrorMessage(loadError) : ''),
    reload,
    refresh,
    changed,
    next: page?.nextCursor ? () => setCursors((prev) => [...prev, page.nextCursor!]) : null,
    previous: before ? () => setCursors((prev) => prev.slice(0, -1)) : null,
  };
}
