import { runCommand, invalidatePath } from './query';
import { ApiError, read, command, getToken } from './query';

export const UPLOAD_LIMIT = 512 * 1024 * 1024;

export interface UploadedFile {
  id: string;
  fileName: string;
  size: number;
  mime: string;
  received: number;
  complete: boolean;
}

export interface UploadProgress {
  fileName: string;
  sent: number;
  total: number;
}

export function uploadReferenceId(value: string) {
  return /^upload:([a-f0-9-]{36})$/.exec(value)?.[1];
}

export function uploadFileUrl(id: string) {
  return `/api/uploads/${encodeURIComponent(id)}/file`;
}

function sendChunk(
  id: string,
  offset: number,
  chunk: Blob,
  signal: AbortSignal,
  progress: (bytes: number) => void,
): Promise<UploadedFile> {
  signal.throwIfAborted();
  return new Promise((resolve, reject) => {
    const request = new XMLHttpRequest();
    const abort = () => request.abort();
    request.open('PUT', `/api/uploads/${encodeURIComponent(id)}/chunk?offset=${offset}`);
    request.setRequestHeader('Content-Type', 'application/octet-stream');
    const token = getToken();
    if (token) request.setRequestHeader('Authorization', `Bearer ${token}`);
    request.responseType = 'json';
    request.timeout = 120_000;
    request.upload.onprogress = (event) => progress(Math.min(chunk.size, event.loaded));
    request.onload = () => {
      if (request.status === 401) window.dispatchEvent(new Event('studio-session-expired'));
      const body = request.response as { data?: UploadedFile; message?: string } | null;
      if (request.status >= 200 && request.status < 300 && body?.data) resolve(body.data);
      else reject(new ApiError(body?.message ?? 'Upload failed', request.status));
    };
    request.onerror = request.ontimeout = () => reject(new ApiError('Upload interrupted', 0));
    request.onabort = () => reject(signal.reason);
    request.onloadend = () => signal.removeEventListener('abort', abort);
    signal.addEventListener('abort', abort, { once: true });
    request.send(chunk);
  });
}

async function sendChunkWithRecovery(
  id: string,
  offset: number,
  chunk: Blob,
  signal: AbortSignal,
  progress: (bytes: number) => void,
) {
  try {
    return await sendChunk(id, offset, chunk, signal, progress);
  } catch (error) {
    signal.throwIfAborted();
    if (
      !(error instanceof ApiError) ||
      (error.status !== 0 && error.status !== 409 && error.status < 500)
    )
      throw error;
    const current = await read<UploadedFile>(`/api/uploads/${id}`, { signal });
    if (current.received === offset + chunk.size) return current;
    if (current.received !== offset) throw error;
    return sendChunk(id, offset, chunk, signal, progress);
  }
}

async function sendFiles(
  files: File[],
  signal: AbortSignal,
  onProgress: (progress: UploadProgress) => void,
  purpose: 'attachment' | 'import' = 'attachment',
  botId?: string,
) {
  if (purpose === 'attachment' && !botId) throw new Error('Missing bot');
  const total = files.reduce((sum, file) => sum + file.size, 0);
  if (total > UPLOAD_LIMIT)
    throw new ApiError('Upload exceeds the 512 MB limit', 413, 'PAYLOAD_TOO_LARGE');
  const transferred = [];
  const created: string[] = [];
  let sent = 0;
  try {
    for (const file of files) {
      const progress = (bytes: number) =>
        onProgress({ fileName: file.name, sent: sent + bytes, total });
      progress(0);
      const init = await command<UploadedFile & { chunkSize: number; telegramLimit: number }>(
        '/api/uploads',
        {
          method: 'POST',
          body: JSON.stringify({
            fileName: file.name,
            size: file.size,
            mime: file.type,
            purpose,
            botId,
          }),
        },
      );
      created.push(init.id);
      let upload: UploadedFile = init;
      while (!upload.complete) {
        const offset = upload.received;
        const chunk = file.slice(offset, offset + init.chunkSize);
        upload = await sendChunkWithRecovery(init.id, offset, chunk, signal, (bytes) =>
          progress(offset + bytes),
        );
        if (upload.received !== offset + chunk.size || !chunk.size) {
          throw new ApiError('Unexpected upload offset', 409);
        }
        progress(upload.received);
      }
      sent += upload.size;
      transferred.push({ ...upload, telegramLimit: init.telegramLimit });
    }
    return transferred;
  } catch (error) {
    void Promise.allSettled(
      created.map((id) => command(`/api/uploads/${id}`, { method: 'DELETE' })),
    );
    throw error;
  }
}

export function transferFiles(...args: Parameters<typeof sendFiles>) {
  const [files, signal, progress, purpose, botId] = args;
  return runCommand((session) =>
    sendFiles(files, AbortSignal.any([session, signal]), progress, purpose, botId).finally(() => {
      if (botId) void invalidatePath('/api/bots/' + botId + '/media');
    }),
  );
}
