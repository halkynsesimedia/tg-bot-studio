import { useSyncExternalStore } from 'react';

const changed = 'studio-workspace-pins-change';
// The desktop rail and the mounted mobile drawer share one snapshot.
const fallback = new Map<string, string>();

export function pinStorageKey(botId: string, connectionId?: string) {
  return (
    'studio-workspace-pins:v1:' +
    encodeURIComponent(botId) +
    (connectionId ? ':chat:' + encodeURIComponent(connectionId) : '')
  );
}

/** Only catalog keys are persisted. Labels and routes come from the current workspace. */
export function readPins(raw: string | null, available: ReadonlySet<string>): string[] {
  if (!raw) return [];
  try {
    const values: unknown = JSON.parse(raw);
    return Array.isArray(values)
      ? Array.from(
          new Set(
            values
              .map((value) => (value === 'quick-reply' ? 'autoresponder' : value))
              .filter(
                (value): value is string => typeof value === 'string' && available.has(value),
              ),
          ),
        )
      : [];
  } catch {
    return [];
  }
}

export function togglePin(pins: readonly string[], key: string, available: ReadonlySet<string>) {
  if (!available.has(key)) return pins;
  return pins.includes(key) ? pins.filter((item) => item !== key) : [...pins, key];
}

function subscribe(notify: () => void) {
  window.addEventListener('storage', notify);
  window.addEventListener(changed, notify);
  return () => {
    window.removeEventListener('storage', notify);
    window.removeEventListener(changed, notify);
  };
}

export function useWorkspacePins(
  botId: string | undefined,
  connectionId: string | undefined,
  available: ReadonlySet<string>,
) {
  const storageKey = botId ? pinStorageKey(botId, connectionId) : null;
  function snapshot() {
    if (!storageKey) return null;
    if (fallback.has(storageKey)) return fallback.get(storageKey)!;
    try {
      return window.localStorage.getItem(storageKey);
    } catch {
      return null;
    }
  }
  const raw = useSyncExternalStore(subscribe, snapshot, () => null);
  const keys = readPins(raw, available);
  function toggle(key: string) {
    if (!storageKey || !available.has(key)) return;
    const value = JSON.stringify(togglePin(readPins(snapshot(), available), key, available));
    try {
      window.localStorage.setItem(storageKey, value);
      fallback.delete(storageKey);
    } catch {
      fallback.set(storageKey, value);
    }
    window.dispatchEvent(new Event(changed));
  }
  return { keys, toggle };
}
