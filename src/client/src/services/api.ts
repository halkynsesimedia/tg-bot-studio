/**
 * Typed fetch wrapper for the Studio REST API. Attaches the in-memory JWT
 * session token when present (same-origin requests are otherwise covered by
 * the HttpOnly `studio_session` cookie), unwraps the `{success, data}`
 * envelope, and surfaces a normalized error with server-provided messages.
 * The token is deliberately never persisted to storage: a page reload falls
 * back to cookie authentication and re-validates via `/api/auth/me`.
 * @module services/api
 */

/** Module-scoped session token — memory only, never written to storage. */
let memoryToken: string | null = null;

/**
 * Reads the in-memory session token.
 * @returns {string | null} JWT or null when signed out / cookie-only.
 */
export function getToken(): string | null {
  return memoryToken;
}

/**
 * Sets or clears the in-memory session token.
 * @param {string | null} token - JWT to keep for bearer requests, or null.
 * @returns {void}
 */
export function setToken(token: string | null): void {
  memoryToken = token;
}

/**
 * Normalized API error carrying the HTTP status.
 * @extends Error
 */
export class ApiError extends Error {
  /** HTTP status code (0 for network failures). */
  public readonly status: number;
  /** Machine-readable error code from the API (`VALIDATION_ERROR`, `NOT_FOUND`, ...). */
  public readonly code?: string;

  /**
   * @param {string} message - Human-readable error text.
   * @param {number} status - HTTP status code.
   * @param {string} [code] - Machine-readable code for localized messages.
   */
  constructor(message: string, status: number, code?: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

/**
 * Performs an authenticated JSON request and unwraps the envelope.
 * @template T - Expected response data shape.
 * @param {string} path - API path beginning with `/api/`.
 * @param {RequestInit} [init] - Optional fetch options (`method`, `body`).
 * @returns {Promise<T>} Unwrapped response data.
 * @throws {ApiError} When authentication fails, the server rejects, or the
 * network is unreachable.
 */
export async function apiFetch<T>(path: string, init?: RequestInit): Promise<T> {
  const token = getToken();
  const response = await fetch(path, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(init?.headers ?? {}),
    },
  });

  init?.signal?.throwIfAborted();
  if (response.status === 401) {
    if (!path.startsWith('/api/auth/')) window.dispatchEvent(new Event('studio-session-expired'));
    throw new ApiError('Session expired', 401, 'SESSION_EXPIRED');
  }

  if (
    response.ok &&
    (response.status === 204 ||
      response.status === 205 ||
      response.headers.get('content-length') === '0')
  )
    return null as T;
  const payload = (await response.json().catch(() => {
    throw new ApiError(
      'Invalid server response',
      response.status,
      response.status === 403
        ? 'FORBIDDEN'
        : response.status === 413
          ? 'PAYLOAD_TOO_LARGE'
          : 'INVALID_RESPONSE',
    );
  })) as {
    success?: boolean;
    data?: T;
    message?: string | string[];
    code?: string;
  };
  if (response.ok && (payload === null || typeof payload !== 'object')) return payload as T;
  if (!response.ok || payload.success === false) {
    const message = Array.isArray(payload?.message)
      ? payload.message.join(', ')
      : (payload?.message ?? `Request failed (${response.status})`);
    const code =
      payload?.code ??
      (response.status === 403
        ? 'FORBIDDEN'
        : response.status === 413
          ? 'PAYLOAD_TOO_LARGE'
          : undefined);
    throw new ApiError(message, response.status, code);
  }
  return (Object.hasOwn(payload, 'data') ? payload.data : payload) as T;
}

/**
 * Performs a raw download (CSV/JSON export) and saves it as a file.
 * @param {string} path - API path beginning with `/api/`.
 * @param {string} filename - Download file name.
 * @returns {Promise<void>} Resolves once the browser download started.
 * @throws {ApiError} When the request fails.
 */
export async function apiDownload(
  path: string,
  filename: string,
  signal?: AbortSignal,
): Promise<void> {
  const blob = await apiBlob(path, signal);
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  URL.revokeObjectURL(url);
}

export async function apiBlob(path: string, signal?: AbortSignal) {
  const token = getToken();
  const response = await fetch(path, {
    signal,
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
  if (response.status === 401) window.dispatchEvent(new Event('studio-session-expired'));
  if (!response.ok) throw new ApiError(`Download failed (${response.status})`, response.status);
  const blob = await response.blob();
  signal?.throwIfAborted();
  return blob;
}
