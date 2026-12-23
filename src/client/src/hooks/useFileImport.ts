import { useEffect, useRef, useState } from 'react';
import { command } from '../services/query';
import { transferFiles, type UploadProgress } from '../services/upload';

export function useFileImport() {
  const request = useRef<AbortController | null>(null);
  const [progress, setProgress] = useState<UploadProgress | null>(null);
  const [processing, setProcessing] = useState(false);
  useEffect(() => () => request.current?.abort(), []);

  async function importFile<T>(file: File, endpoint: string): Promise<T | undefined> {
    if (request.current) return;
    const controller = new AbortController();
    request.current = controller;
    let uploadId: string | undefined;
    try {
      const [upload] = await transferFiles([file], controller.signal, setProgress, 'import');
      uploadId = upload.id;
      setProcessing(true);
      return await command<T>(endpoint, {
        method: 'POST',
        body: JSON.stringify({ importUploadId: uploadId }),
      });
    } catch (error) {
      if (uploadId) void command(`/api/uploads/${uploadId}`, { method: 'DELETE' }).catch(() => {});
      if (!controller.signal.aborted) throw error;
    } finally {
      request.current = null;
      setProgress(null);
      setProcessing(false);
    }
  }

  return { importFile, progress, processing, cancel: () => request.current?.abort() };
}
