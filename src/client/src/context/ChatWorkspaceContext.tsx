import React, { createContext, useContext } from 'react';
import { useMatch } from 'react-router-dom';
import { useConnections } from './ConnectionsContext';
import { useResource } from '../services/query';

interface ChatModule {
  key: string;
  active: boolean;
  available: boolean;
  enabledForBot: boolean;
}

const ChatWorkspace = createContext<ReturnType<typeof useWorkspace> | null>(null);

function useWorkspace() {
  const match = useMatch('/bots/:botId/chats/:connectionId/:moduleKey?');
  const { botId, connectionId, moduleKey } = match?.params ?? {};
  const { connections, loading: connectionsLoading } = useConnections();
  const connection = connections.find(
    (row) => row.id === connectionId && String(row.botId ?? row.bot_id) === botId,
  );
  const endpoint =
    botId && connectionId ? `/api/bots/${botId}/connections/${connectionId}/modules` : undefined;
  const { data, error, reload: refresh } = useResource<ChatModule[]>(endpoint ?? null);
  return {
    botId,
    connectionId,
    moduleKey,
    connection,
    connectionsLoading,
    modules: data ?? undefined,
    error: !!error,
    refresh,
  };
}

export function ChatWorkspaceProvider({ children }: { children: React.ReactNode }) {
  return <ChatWorkspace.Provider value={useWorkspace()}>{children}</ChatWorkspace.Provider>;
}

export function useChatWorkspace() {
  return useContext(ChatWorkspace)!;
}
