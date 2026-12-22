import { useMatch } from 'react-router-dom';
import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { useResource } from '../services/query';
import { useAuth } from './AuthContext';

/**
 * Enriched bot record returned by `GET /api/bots`.
 * @interface BotSummary
 * @property {number} id - Studio bot identifier.
 * @property {string} name - Display name.
 * @property {string} username - Bot @username.
 * @property {number} is_active - Enabled flag (1/0).
 * @property {string} status - Runtime health state.
 * @property {number} activeModules - Enabled module count.
 * @property {number} miniApps - Hosted Mini App count.
 * @property {number} subscribers - Audience size.
 * @property {number} dailyVolume - Messages in the current UTC day.
 */
export interface BotSummary {
  id: string;
  name: string;
  username: string | null;
  is_active: number;
  status: string;
  activeModules: number;
  miniApps: number;
  subscribers: number;
  dailyVolume: number;
}

/**
 * Bot context value (Cloudflare-style zone switcher state).
 * @interface BotContextValue
 * @property {BotSummary[]} bots - All registered bots (empty until loaded).
 * @property {boolean} loading - True while the initial bot list loads.
 * @property {string | null} error - Localized load error, or null.
 * @property {BotSummary | null} activeBot - Currently selected bot.
 * @property {() => void} refresh - Reloads the bot list from the API.
 */
interface BotContextValue {
  bots: BotSummary[];
  loading: boolean;
  error: string | null;
  activeBot: BotSummary | null;
  refresh: () => void;
}

const BotContext = createContext<BotContextValue>({
  bots: [],
  loading: false,
  error: null,
  activeBot: null,
  refresh: () => undefined,
});

/**
 * Provides the bot list and the active bot selection. The active bot id is
 * persisted to localStorage so the zone survives reloads. Load failures are
 * surfaced through `error` instead of masquerading as an empty account.
 * @param {object} props - Component props.
 * @param {React.ReactNode} props.children - Wrapped application tree.
 * @returns {React.ReactElement} The provider element.
 */
export function BotProvider({ children }: { children: React.ReactNode }): React.ReactElement {
  const { authenticated } = useAuth();
  const routeId = useMatch('/bots/:botId/*')?.params.botId;
  const {
    data,
    loading,
    error,
    reload: refresh,
  } = useResource<BotSummary[]>(authenticated ? '/api/bots' : null);
  const bots = useMemo(() => data ?? [], [data]);
  const [activeBotId, setActiveBotIdState] = useState<string | null>(() => {
    if (typeof window !== 'undefined') {
      const stored = window.localStorage.getItem('studio-active-bot');
      if (stored) return stored;
    }
    return null;
  });

  const setActiveBotId = useCallback((botId: string) => {
    setActiveBotIdState(botId);
    window.localStorage.setItem('studio-active-bot', String(botId));
  }, []);

  const activeBot = useMemo(
    () =>
      bots.find((bot) => bot.id === (routeId ?? activeBotId)) ??
      (routeId ? null : (bots[0] ?? null)),
    [bots, routeId, activeBotId],
  );
  useEffect(() => {
    if (routeId && activeBot) setActiveBotId(routeId);
  }, [routeId, activeBot, setActiveBotId]);
  const value = useMemo(
    () => ({ bots, loading, error, activeBot, refresh }),
    [bots, loading, error, activeBot, refresh],
  );

  return <BotContext.Provider value={value}>{children}</BotContext.Provider>;
}

/**
 * Accesses the bot context.
 * @returns {BotContextValue} Bot list, load state, and active selection.
 */
export function useBots(): BotContextValue {
  return useContext(BotContext);
}
