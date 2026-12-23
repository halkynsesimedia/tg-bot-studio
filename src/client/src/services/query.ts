import { QueryClient, queryOptions, useQuery } from '@tanstack/react-query';
import { useCallback, useSyncExternalStore } from 'react';
import { localizedErrorMessage } from '../utils/errors';
import { apiFetch, apiDownload } from './api';

export { ApiError, getToken, setToken } from './api';
export const studioClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 15000,
      gcTime: 60000,
      retry: false,
      refetchOnWindowFocus: false,
      networkMode: 'always',
    },
    mutations: { retry: false, gcTime: 0, networkMode: 'always' },
  },
});
let epoch = 0;
let lifetime = new AbortController();

const listeners = new Set<() => void>();
function subscribeSession(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
// Rebind mounted observers after reauthentication without remounting dirty editors.
export function useSessionVersion() {
  return useSyncExternalStore(subscribeSession, () => epoch);
}
export function endSession() {
  epoch++;
  lifetime.abort();
  lifetime = new AbortController();
  studioClient.clear();
  listeners.forEach((notify) => notify());
}

// The URL path includes bot/connection identity. Query order is irrelevant to the cache.
export function resourceKey(path: string) {
  const url = new URL(path, 'http://studio.local');
  url.searchParams.sort();
  return [
    'session',
    epoch,
    ...url.pathname.split('/').slice(2),
    url.searchParams.toString(),
  ] as const;
}

export function readOptions<T>(path: string) {
  return queryOptions({
    queryKey: resourceKey(path),
    queryFn: ({ signal }) => apiFetch<T>(path, { signal }),
  });
}

export function useResource<T>(path: string | null) {
  useSessionVersion();
  const result = useQuery({ ...readOptions<T>(path ?? '/api/disabled'), enabled: !!path });
  const { refetch } = result;
  const reload = useCallback(() => {
    if (path) void refetch({ cancelRefetch: false });
  }, [refetch, path]);
  return {
    data: result.data ?? null,
    loading: result.isLoading,
    refreshing: result.isRefetching,
    error: result.error ? localizedErrorMessage(result.error) : null,
    reload,
  };
}

// Non-React commands (file transfers, background work, chained user actions)
// use the same mutation cache. Never retain credentials or blobs as variables.
export async function runCommand<T>(action: (signal: AbortSignal) => Promise<T>): Promise<T> {
  const signal = lifetime.signal;
  const cache = studioClient.getMutationCache();
  const task = cache.build<T, Error, void, unknown>(studioClient, {
    mutationFn: async () => {
      signal.throwIfAborted();
      const value = await action(signal);
      signal.throwIfAborted();
      return value;
    },
    retry: false,
    gcTime: 0,
  });
  try {
    return await task.execute(undefined);
  } finally {
    cache.remove(task);
  }
}

export function changedResources(path: string) {
  const [, , group, id, area, record, child] = new URL(path, 'http://studio.local').pathname.split(
    '/',
  );
  if (group !== 'bots' || record === 'copilot' || record === 'preview' || child === 'preview')
    return [];
  if (!area) return ['/api/bots'];
  const bot = '/api/bots/' + id;
  if (area === 'modules') return [bot + '/modules', '/api/bots'];
  if (area === 'settings') return [bot + '/settings', '/api/bots'];
  if (area === 'connections')
    return [bot + '/connections', ...(child === 'modules' ? [bot + '/modules'] : [])];
  if (area === 'support') return [bot + '/support'];
  if (area === 'broadcasts' && record === 'reviews') return [];
  return [bot + '/' + area];
}
export function invalidatePath(path: string) {
  const key = resourceKey(path);
  const exact = path === '/api/bots';
  return studioClient.invalidateQueries({ queryKey: exact ? key : key.slice(0, -1), exact });
}

export function command<T>(path: string, init: RequestInit) {
  return runCommand(() => performWrite<T>(path, init));
}
// Called only by mutation functions, including the imperative command adapter.
export async function performWrite<T>(path: string, init: RequestInit) {
  const signal = init.signal ? AbortSignal.any([lifetime.signal, init.signal]) : lifetime.signal;
  const data = await apiFetch<T>(path, { ...init, signal });
  signal.throwIfAborted();
  if (/^\/api\/bots\/[^/]+\/modules\//.test(path)) {
    const id = path.split('/')[3];
    void studioClient.invalidateQueries({
      predicate: ({ queryKey: k }) => k[3] === id && k[4] === 'connections' && k[6] === 'modules',
    });
  }
  for (const affected of changedResources(path)) void invalidatePath(affected);
  return data;
}

// A caller can abandon an imperative read without cancelling a second observer's request.
export async function read<T>(path: string, init?: RequestInit): Promise<T> {
  const owner = init?.signal;
  owner?.throwIfAborted();
  const options = readOptions<T>(path);
  const result = await studioClient.fetchQuery({
    ...options,
    staleTime: 0,
    queryFn: ({ signal }) => apiFetch<T>(path, { ...init, signal }),
  });
  owner?.throwIfAborted();
  return result;
}
export function download(path: string, filename: string) {
  return runCommand((signal) => apiDownload(path, filename, signal));
}
