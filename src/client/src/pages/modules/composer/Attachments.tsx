import { useState, useRef, useEffect } from 'react';
import { Box, IconButton, MenuItem, Stack, TextField, Typography, Alert } from '@mui/material';

import Close from '@mui/icons-material/Close';
import { useTranslation } from 'react-i18next';
import { transferFiles, uploadFileUrl, type UploadProgress } from '../../../services/upload';
import { command } from '../../../services/query';
import { localizedErrorMessage } from '../../../utils/errors';
import UploadStatus from '../../../components/UploadStatus';
import { formatFileSize } from '../../../utils/mediaAttachment';
import { fileKinds, detectKind, type ComposerFile, type Kind } from './files';

export function discardUploads(files: ComposerFile[]) {
  for (const file of files)
    if (!file.library && !file.saved)
      void command('/api/uploads/' + encodeURIComponent(file.id), { method: 'DELETE' }).catch(
        () => undefined,
      );
}

export function useAttachments(
  botId: string,
  files: ComposerFile[],
  change: (files: ComposerFile[]) => void,
) {
  const { t } = useTranslation();
  const controller = useRef<AbortController | null>(null);
  const [progress, setProgress] = useState<UploadProgress | null>(null);
  const [error, setError] = useState('');
  useEffect(() => () => controller.current?.abort(), []);
  async function add(input: File[]) {
    if (!input.length || controller.current) return;
    setError('');
    if (input.length + files.length > 10) {
      setError(t('support.albumHint'));
      return;
    }
    const op = new AbortController();
    controller.current = op;
    try {
      const uploads = await transferFiles(input, op.signal, setProgress, 'attachment', botId);
      const next = uploads.map((u, i) => ({
        id: u.id,
        saved: true,
        name: u.fileName,
        size: u.size,
        mime: u.mime,
        kind: detectKind(input[i]),
      }));
      const overLimit = uploads.some((u) => u.size > u.telegramLimit);
      if (op.signal.aborted || overLimit) {
        discardUploads(next);
        if (overLimit) setError(t('support.fileLimit'));
        return;
      }
      change([...files, ...next]);
    } catch (err) {
      if (!op.signal.aborted) setError(localizedErrorMessage(err));
    } finally {
      controller.current = null;
      setProgress(null);
    }
  }
  return {
    add,
    progress,
    cancel: () => controller.current?.abort(),
    error,
    clearError: () => setError(''),
  };
}

export function Attachments({
  files,
  onChange,
  upload,
  disabled,
}: {
  files: ComposerFile[];
  onChange: (files: ComposerFile[]) => void;
  upload: ReturnType<typeof useAttachments>;
  disabled: boolean;
}) {
  const { t, i18n } = useTranslation();
  return (
    <>
      {upload.error && (
        <Alert severity="error" onClose={upload.clearError}>
          {upload.error}
        </Alert>
      )}
      {upload.progress && <UploadStatus progress={upload.progress} onCancel={upload.cancel} />}
      {files.map((file, i) => (
        <Stack key={file.id} direction="row" sx={{ alignItems: 'center', gap: 1, py: 0.5 }}>
          {['image/jpeg', 'image/png', 'image/webp', 'image/gif'].includes(file.mime) &&
            file.size <= 10_000_000 && (
              <Box
                component="img"
                loading="lazy"
                src={uploadFileUrl(file.id)}
                alt=""
                sx={{ width: 36, height: 36, borderRadius: 1, objectFit: 'cover' }}
              />
            )}
          <Box sx={{ minWidth: 0, flex: 1 }}>
            <Typography variant="body2" noWrap title={file.name}>
              {file.name}
            </Typography>
            <Typography variant="caption" sx={{ color: 'text.secondary' }}>
              {file.library
                ? t('mediaLibrary.pickerTitle')
                : formatFileSize(file.size, i18n.resolvedLanguage)}
            </Typography>
          </Box>
          <TextField
            select
            size="small"
            disabled={disabled || file.library}
            label={t('support.sendAs')}
            value={file.kind}
            sx={{ width: { xs: 110, sm: 166 } }}
            onChange={(e) =>
              onChange(
                files.map((item, idx) =>
                  idx === i ? { ...item, kind: e.target.value as Kind } : item,
                ),
              )
            }
          >
            {fileKinds.map((k) => (
              <MenuItem key={k} value={k}>
                {t('support.kind.' + k)}
              </MenuItem>
            ))}
          </TextField>
          <IconButton
            size="small"
            disabled={disabled}
            aria-label={t('support.remove') + ' ' + file.name}
            onClick={() => {
              discardUploads([file]);
              onChange(files.filter((x) => x !== file));
            }}
          >
            <Close fontSize="small" />
          </IconButton>
        </Stack>
      ))}
    </>
  );
}
