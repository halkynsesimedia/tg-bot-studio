import { useCallback, useEffect, useState } from 'react';
import type { BroadcastRow } from '../../../server/modules/broadcast/broadcast.entity';
import { apiFetch } from '../services/api';
import { useLiveStream } from './useLiveStream';
import { localizedErrorMessage } from '../utils/errors';

interface Page {
  items: BroadcastRow[];
  nextCursor: string | null;
}

/** A cursor navigates whole experiments. Progress refreshes only the affected record. */
export function useBroadcastHistory(botId: string) {
  const [cursors, setCursors] = useState<string[]>([]);
  const [page, setPage] = useState<Page | null>(null);
  const [tick, setTick] = useState(0);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [changed, setChanged] = useState(false);
  const before = cursors.at(-1);
  const base = `/api/bots/${botId}/broadcasts`;
  const reload = useCallback(() => {
    setCursors([]);
    setTick((v) => v + 1);
  }, []);
  const refresh = useCallback(
    (id: string) => {
      void apiFetch<BroadcastRow>(base + '/' + encodeURIComponent(id))
        .then((latest) => {
          setPage((old) => {
            if (!old) return old;
            return {
              ...old,
              items: old.items.map((row) => {
                if (row.id !== latest.id) return row;
                if (
                  ['done', 'cancelled', 'failed'].includes(row.status) &&
                  row.status !== latest.status
                )
                  return row;
                if (
                  row.success_count + row.failed_count + row.unconfirmedCount >
                  latest.success_count + latest.failed_count + latest.unconfirmedCount
                )
                  return row;
                return latest;
              }),
            };
          });
        })
        .catch((err) => setError(localizedErrorMessage(err)));
    },
    [base],
  );

  useEffect(() => {
    let active = true;
    setLoading(true);
    setChanged(false);
    setError('');
    apiFetch<Page>(base + '?page=1' + (before ? '&before=' + encodeURIComponent(before) : ''))
      .then((result) => {
        if (active) setPage(result);
      })
      .catch((err) => {
        if (active) setError(localizedErrorMessage(err));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [base, before, tick]);

  useLiveStream('broadcasts', botId, (id) => {
    if (id && page?.items.some((row) => row.id === id)) refresh(id);
    else setChanged(true);
  });
  const activeIds = page?.items
    .filter((row) => ['queued', 'running'].includes(row.status))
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
    error,
    reload,
    refresh,
    changed,
    next: page?.nextCursor ? () => setCursors((prev) => [...prev, page.nextCursor!]) : null,
    previous: before ? () => setCursors((prev) => prev.slice(0, -1)) : null,
  };
}
