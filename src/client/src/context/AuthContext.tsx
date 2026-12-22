import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { endSession, command, read, getToken, setToken } from '../services/query';
import { getOperatorWebApp } from '../telegram/operator-webapp';

/**
 * Authentication context value.
 * @interface AuthContextValue
 * @property {boolean} authenticated - Whether a session is active.
 * @property {boolean} checking - Boot-time session validation in flight.
 * @property {(masterKey: string) => Promise<void>} login - Exchanges the master key for a session.
 * @property {() => void} logout - Revokes the session locally and remotely.
 */
const Reauthenticate = React.lazy(() => import('../components/Reauthenticate'));
let restoring: Promise<unknown> | undefined;
interface AuthContextValue {
  authenticated: boolean;
  checking: boolean;
  login: (masterKey: string) => Promise<void>;
  logout: () => void;
}

const AuthContext = createContext<AuthContextValue>({
  authenticated: false,
  checking: true,
  login: async () => undefined,
  logout: () => undefined,
});

/**
 * Provides dashboard session state and actions to the app tree. The JWT is
 * kept in memory only (the server also sets an HttpOnly session cookie), so
 * after a reload the session is re-validated against `/api/auth/me` — the
 * cookie authenticates that check, and a 401 means signed out.
 * @param {object} props - Component props.
 * @param {React.ReactNode} props.children - Wrapped application tree.
 * @returns {React.ReactElement} The provider element.
 */
export function AuthProvider({ children }: { children: React.ReactNode }): React.ReactElement {
  const [authenticated, setAuthenticated] = useState<boolean>(Boolean(getToken()));

  const [expired, setExpired] = useState(false);
  useEffect(() => {
    if (!authenticated) return;
    const expire = () => setExpired(true);
    window.addEventListener('studio-session-expired', expire);
    return () => window.removeEventListener('studio-session-expired', expire);
  }, [authenticated]);
  const [checking, setChecking] = useState<boolean>(!getToken());

  useEffect(() => {
    if (getToken()) {
      // Bearer token already restored in memory this session; no /me needed.
      setChecking(false);
      return;
    }
    let cancelled = false;
    const telegram = getOperatorWebApp();
    const launchedFromOperatorBot =
      new URLSearchParams(window.location.search).get('tg_admin') === '1';

    const restoreSession = async (): Promise<void> => {
      try {
        if (launchedFromOperatorBot) {
          // A Telegram launch MUST authenticate the currently signed user,
          // even if a cookie for another Studio session already exists.
          if (!telegram?.initData) throw new Error('Missing signed Telegram launch');
          await (restoring ??= command<{ authenticated: boolean }>('/api/auth/telegram-login', {
            method: 'POST',
            headers: { 'X-Telegram-Init-Data': telegram.initData },
          }).finally(() => {
            restoring = undefined;
          }));
          if (!cancelled) {
            setToken(null);
            setAuthenticated(true);
          }
          return;
        }
        await read('/api/auth/me');
        if (!cancelled) setAuthenticated(true);
      } catch {
        if (!cancelled) {
          setToken(null);
          setAuthenticated(false);
        }
      } finally {
        if (!cancelled) setChecking(false);
      }
    };
    void restoreSession();
    return () => {
      cancelled = true;
    };
  }, []);

  const login = useCallback(async (masterKey: string) => {
    const result = await command<{ token: string }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ masterKey }),
    });
    setToken(result.token);
    endSession();
    setAuthenticated(true);
  }, []);

  const logout = useCallback(() => {
    endSession();
    void command('/api/auth/logout', { method: 'POST', keepalive: true }).catch(() => undefined);
    setToken(null);
    setAuthenticated(false);
    for (const key of Object.keys(sessionStorage))
      if (
        key.startsWith('studio-delivery/') ||
        key.startsWith('studio-broadcast-review-') ||
        key.startsWith('studio-support-drafts/') ||
        key.startsWith('studio-group-draft/')
      )
        sessionStorage.removeItem(key);
    window.setTimeout(() => window.location.replace('/login'), 0);
  }, []);

  const value = useMemo(
    () => ({ authenticated, checking, login, logout }),
    [authenticated, checking, login, logout],
  );

  return (
    <AuthContext.Provider value={value}>
      {children}
      {authenticated && expired && (
        <React.Suspense fallback={null}>
          <Reauthenticate login={login} done={() => setExpired(false)} />
        </React.Suspense>
      )}
    </AuthContext.Provider>
  );
}

/**
 * Accesses the authentication context.
 * @returns {AuthContextValue} Session state and actions.
 */
export function useAuth(): AuthContextValue {
  return useContext(AuthContext);
}
