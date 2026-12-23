import { useMutation } from '@tanstack/react-query';
import { performWrite, resourceKey, studioClient, useResource } from './query';

export interface ModuleState {
  key: string;
  isEnabled: boolean;
  config: Record<string, unknown>;
}

export function useBotModules(botId: string) {
  return useResource<ModuleState[]>(`/api/bots/${botId}/modules`);
}

export type ModuleChange = { isEnabled: boolean; config?: Record<string, unknown> };
export function useChangeModule(botId: string, key: string) {
  const base = `/api/bots/${botId}/modules`;
  return useMutation({
    mutationKey: ['changeModule', botId, key],
    mutationFn: (change: ModuleChange) =>
      performWrite<ModuleState>(base + '/' + key, { method: 'PUT', body: JSON.stringify(change) }),
    onSuccess: (saved, change) => {
      studioClient.setQueryData<ModuleState[]>(resourceKey(base), (rows) =>
        rows?.map((row) =>
          row.key === key
            ? {
                ...row,
                ...(change.config ? { config: change.config } : {}),
                isEnabled: change.isEnabled,
                ...(saved?.key === key ? saved : {}),
              }
            : row,
        ),
      );
    },
  });
}
