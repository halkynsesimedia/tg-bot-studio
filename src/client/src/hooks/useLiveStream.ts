import { useEffect, useRef } from 'react';
import { command, getToken, useSessionVersion } from '../services/query';

/**
 * Subscribes to a bot-scoped Server-Sent Events stream and invokes the
 * callback on every change ping (the client then refetches). Handles
 * reconnection with backoff, pauses while the tab is hidden, and falls back
 * to reconnect attempts when the stream drops — the pages keep their own
 * slow polling as a backstop.
 *
 * Authentication: when an in-memory bearer token exists, a short-lived
 * single-use ticket is minted via `POST /api/auth/sse-ticket` and appended
 * as `?sse_ticket=` (EventSource cannot send headers). Otherwise the
 * session cookie rides along with the EventSource request.
 * @param {'support' | 'broadcasts'} topic - Stream topic.
 * @param {number | string | undefined} botId - Active bot id.
 * @param {() => void} onData - Refetch callback.
 * @returns {void}
 */
export function useLiveStream(
  topic: 'support' | 'broadcasts',
  botId: string | undefined,
  onData: (id?: string) => void,
): void {
  const version = useSessionVersion();
  const dataRef = useRef(onData);
  useEffect(() => {
    dataRef.current = onData;
  }, [onData]);

  useEffect(() => {
    if (!botId) return;
    let source: EventSource | null = null;
    let reconnectTimer: number | null = null;
    let disposed = false;
    let connecting = false;
    let generation = 0;

    const scheduleReconnect = (): void => {
      if (disposed || document.hidden || reconnectTimer !== null) return;
      reconnectTimer = window.setTimeout(() => {
        reconnectTimer = null;
        connect();
      }, 5000);
    };

    const openSource = (url: string): void => {
      if (disposed) return;
      source = new EventSource(url, { withCredentials: true });
      source.onmessage = (event) => {
        let id: string | undefined;
        try {
          const message = JSON.parse(event.data);
          // Support both the Nest response envelope and a direct SSE payload.
          const payload = message?.data?.data ?? message?.data ?? message;
          if (typeof payload?.id === 'string') id = payload.id;
        } catch {
          /* Legacy streams sent an empty change ping. */
        }
        dataRef.current(id);
      };
      source.onerror = () => {
        source?.close();
        source = null;
        scheduleReconnect();
      };
    };

    const connect = (): void => {
      if (disposed || connecting || source || document.visibilityState !== 'visible') return;
      const request = ++generation;
      if (reconnectTimer !== null) {
        window.clearTimeout(reconnectTimer);
        reconnectTimer = null;
      }
      const token = getToken();
      const base = `/api/bots/${botId}/${topic}/stream`;
      if (token) {
        // Bearer session: mint a 30s single-use ticket for the EventSource
        // URL since streams cannot carry an Authorization header.
        connecting = true;
        void command<{ ticket: string }>('/api/auth/sse-ticket', { method: 'POST' })
          .then((result) => {
            if (request !== generation || document.hidden) return;
            openSource(`${base}?sse_ticket=${encodeURIComponent(result.ticket)}`);
          })
          .catch(() => {
            if (request === generation) scheduleReconnect();
          })
          .finally(() => {
            if (request === generation) connecting = false;
          });
      } else {
        // Cookie-authenticated: the HttpOnly session cookie is sent with the
        // same-origin EventSource request automatically.
        openSource(base);
      }
    };

    const onVisibility = (): void => {
      if (document.visibilityState === 'visible') {
        connect();
      } else {
        generation++;
        connecting = false;
        if (reconnectTimer !== null) window.clearTimeout(reconnectTimer);
        reconnectTimer = null;
        source?.close();
        source = null;
      }
    };

    connect();
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      generation++;
      disposed = true;
      source?.close();
      if (reconnectTimer !== null) window.clearTimeout(reconnectTimer);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [topic, botId, version]);
}
