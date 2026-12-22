import { localId, type Asset } from './media/model';
import React, { useState } from 'react';
import {
  Alert,
  Box,
  Button,
  IconButton,
  Paper,
  Stack,
  TextField,
  Tooltip,
  Typography,
} from '@mui/material';
import CloudUploadIcon from '@mui/icons-material/CloudUpload';
import DeleteIcon from '@mui/icons-material/DeleteOutlined';
import LinkIcon from '@mui/icons-material/Link';
import LibraryIcon from '@mui/icons-material/PhotoLibraryOutlined';
import { useTranslation } from 'react-i18next';
import type { Attachment } from '../utils/mediaAttachment';
import { AttachmentPreview, AttachmentPreviewList } from './AttachmentPreview';
import MediaPicker from './MediaPicker';

import { read } from '../services/query';
import {
  UPLOAD_LIMIT,
  transferFiles,
  uploadFileUrl,
  uploadReferenceId,
  type UploadedFile,
  type UploadProgress,
} from '../services/upload';
import UploadStatus from './UploadStatus';

export interface MediaUploadMeta {
  data: string | null;
  mime: string | null;
  fileName: string | null;
  uploadId?: string;
  size?: number;
}

export default function MediaUploadField({
  label,
  help,
  value,
  onChange,
  botId,

  meta,
  onMetaChange,
  savedPreviewSrc,
  albumFiles = [],
  onAlbumChange,
  onUploadBusyChange,
}: {
  label: string;
  help?: string;
  value: string;
  onChange: (value: string) => void;
  botId: string;
  allowDocuments?: boolean;
  meta?: MediaUploadMeta;
  onMetaChange?: (meta: MediaUploadMeta) => void;
  savedPreviewSrc?: string | null;
  albumFiles?: Attachment[];
  onAlbumChange?: (files: MediaUploadMeta[]) => void;
  onUploadBusyChange?: (busy: boolean) => void;
}): React.ReactElement {
  const { t } = useTranslation();

  const [pickerOpen, setPickerOpen] = useState(false);
  const [urlMode, setUrlMode] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const uploadRequest = React.useRef<AbortController | null>(null);
  const [progress, setProgress] = useState<UploadProgress | null>(null);
  const [uploadError, setUploadError] = useState('');
  const [singleDrop, setSingleDrop] = useState(false);
  const [telegramLimited, setTelegramLimited] = useState(false);
  const [stored, setStored] = useState<UploadedFile | null>(null);
  const storedId =
    meta?.uploadId ??
    uploadReferenceId(value) ??
    /^\/api\/uploads\/([a-f0-9-]{36})\/file$/.exec(savedPreviewSrc ?? '')?.[1];
  const reading = Boolean(progress);
  React.useEffect(() => () => uploadRequest.current?.abort(), []);
  React.useEffect(() => {
    if (!storedId) return;
    const request = new AbortController();
    void read<UploadedFile>(`/api/uploads/${storedId}`, { signal: request.signal })
      .then(setStored)
      .catch(() => {});
    return () => request.abort();
  }, [storedId]);

  const uploadedData = meta?.data ?? (value.startsWith('data:') ? value : null);
  const urlValue = uploadedData || storedId ? '' : value.trim();
  const displaySrc = storedId
    ? uploadFileUrl(storedId)
    : uploadedData || urlValue || savedPreviewSrc;
  const hasAttachment = Boolean(displaySrc || albumFiles.length);
  const storedMeta = stored?.id === storedId ? stored : null;

  function apply(uploaded: Pick<UploadedFile, 'id' | 'fileName' | 'mime' | 'size'>[]) {
    const attachments = uploaded.map((file) => ({
      data: null,
      mime: file.mime,
      fileName: file.fileName,
      uploadId: file.id,
      size: file.size,
    }));
    const [single] = attachments;
    if (attachments.length > 1) {
      onMetaChange?.({ data: null, mime: null, fileName: null });
      onChange('');
      onAlbumChange?.(attachments);
    } else {
      onAlbumChange?.([]);
      if (onMetaChange) onMetaChange(single);
      else onChange(`upload:${single.uploadId}`);
    }
  }
  function picked(assets: Asset[]) {
    setTelegramLimited(false);
    setSingleDrop(false);
    setUploadError('');
    setUrlMode(false);
    if (assets.every((f) => localId(f))) {
      apply(
        assets.map((f) => ({
          id: localId(f)!,
          fileName: f.name,
          mime: f.mimeType ?? '',
          size: f.fileSize ?? 0,
        })),
      );
    } else {
      onAlbumChange?.([]);
      onMetaChange?.({ data: null, mime: null, fileName: null });
      onChange(assets[0].value);
    }
  }
  async function acceptFiles(selection: FileList | null): Promise<void> {
    if (!selection?.length || uploadRequest.current || !botId) return;
    const files = Array.from(selection);
    if (files.length > 10) {
      setUploadError(t('mediaLibrary.albumLimit'));
      return;
    }
    const total = files.reduce((sum, file) => sum + file.size, 0);
    if (total > UPLOAD_LIMIT) {
      setUploadError(t('mediaLibrary.uploadSizeLimit'));
      return;
    }
    if (files.some((file) => !file.size)) {
      setUploadError(t('mediaLibrary.emptyUpload'));
      return;
    }
    setSingleDrop(false);
    setUploadError('');
    const request = new AbortController();
    uploadRequest.current = request;
    setProgress({ fileName: files[0].name, sent: 0, total });
    onUploadBusyChange?.(true);
    try {
      const uploaded = await transferFiles(files, request.signal, setProgress, 'attachment', botId);
      setTelegramLimited(uploaded.some((file) => file.size > file.telegramLimit));
      apply(onAlbumChange ? uploaded : uploaded.slice(0, 1));
      if (!onAlbumChange && uploaded.length > 1) setSingleDrop(true);
      setUrlMode(false);
    } catch {
      if (!request.signal.aborted) setUploadError(t('mediaLibrary.readError'));
    } finally {
      uploadRequest.current = null;
      setProgress(null);
      onUploadBusyChange?.(false);
    }
  }

  /**
   * Clears the current media (both the value and CRUD side fields).
   * @returns {void}
   */
  function clear(): void {
    setSingleDrop(false);
    setUploadError('');
    setTelegramLimited(false);
    onAlbumChange?.([]);
    onMetaChange?.({ data: null, mime: null, fileName: null });
    onChange('');
    setUrlMode(false);
  }

  return (
    <Paper variant="outlined" sx={{ p: 1.5 }}>
      <Stack spacing={1.25}>
        <Stack
          direction="row"
          sx={{ alignItems: 'center', justifyContent: 'space-between', gap: 1 }}
        >
          <Typography variant="subtitle2" noWrap sx={{ fontWeight: 600 }}>
            {label}
          </Typography>
          {hasAttachment && (
            <Tooltip title={t('actions.delete')}>
              <IconButton
                size="small"
                color="error"
                onClick={clear}
                disabled={reading}
                aria-label={t('actions.delete')}
              >
                <DeleteIcon fontSize="small" />
              </IconButton>
            </Tooltip>
          )}
        </Stack>

        {help && (
          <Typography variant="caption" sx={{ color: 'text.secondary' }}>
            {help}
          </Typography>
        )}

        {progress && (
          <UploadStatus progress={progress} onCancel={() => uploadRequest.current?.abort()} />
        )}
        {hasAttachment && telegramLimited && (
          <Alert severity="warning">{t('mediaLibrary.telegramLimit')}</Alert>
        )}
        {singleDrop && <Alert severity="info">{t('files.singleDrop')}</Alert>}
        {uploadError && <Alert severity="error">{uploadError}</Alert>}
        {albumFiles.length > 0 && <AttachmentPreviewList files={albumFiles} />}
        {displaySrc && (
          <AttachmentPreview
            attachment={{
              src: displaySrc,
              fileName: meta?.fileName ?? storedMeta?.fileName,
              mime: meta?.mime ?? storedMeta?.mime,
              size: meta?.size ?? storedMeta?.size,
            }}
          />
        )}

        <Box
          role="button"
          tabIndex={reading ? -1 : 0}
          aria-disabled={reading}
          onKeyDown={(event) => {
            if (!reading && (event.key === 'Enter' || event.key === ' ')) {
              event.preventDefault();
              setPickerOpen(true);
            }
          }}
          onClick={() => {
            if (!reading) setPickerOpen(true);
          }}
          onDragOver={(event) => {
            event.preventDefault();
            setDragOver(true);
          }}
          onDragLeave={() => setDragOver(false)}
          onDrop={(event) => {
            event.preventDefault();
            setDragOver(false);
            void acceptFiles(event.dataTransfer.files);
          }}
          sx={{
            py: hasAttachment ? 1.25 : 2.5,
            px: 1.5,
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            gap: 0.5,
            border: '1.5px dashed',
            borderColor: dragOver ? 'primary.main' : 'divider',
            bgcolor: dragOver ? 'action.hover' : 'transparent',
            borderRadius: 1.5,
            cursor: 'pointer',
            textAlign: 'center',
            transition: 'border-color 120ms ease, background-color 120ms ease',
          }}
        >
          <CloudUploadIcon sx={{ color: dragOver ? 'primary.main' : 'action.active' }} />
          <Typography variant="body2">
            {hasAttachment
              ? t('mediaLibrary.dragReplace')
              : t(onAlbumChange ? 'mediaLibrary.dropAlbum' : 'mediaLibrary.dropHere')}
          </Typography>
          <Typography variant="caption" color="text.secondary">
            {t('mediaLibrary.maxUploadSize')}
          </Typography>
        </Box>

        <Stack
          direction="row"
          spacing={1}
          sx={{ alignItems: 'center', flexWrap: 'wrap', gap: 0.5 }}
        >
          <Button
            size="small"
            variant="text"
            startIcon={<LinkIcon />}
            disabled={reading}
            onClick={() => setUrlMode(!urlMode)}
          >
            {t('common.orEnterUrl')}
          </Button>
          {botId && (
            <Button
              size="small"
              variant="text"
              startIcon={<LibraryIcon />}
              disabled={reading}
              onClick={() => setPickerOpen(true)}
            >
              {t('mediaLibrary.select')}
            </Button>
          )}
        </Stack>

        {urlMode && (
          <TextField
            size="small"
            fullWidth
            label={t('mediaLibrary.url')}
            value={urlValue}
            disabled={reading}
            onChange={(event) => {
              const url = event.target.value;
              onAlbumChange?.([]);
              onMetaChange?.({ data: null, mime: null, fileName: null });
              setTelegramLimited(false);
              onChange(url);
            }}
            placeholder="https://example.com/image.webp"
          />
        )}

        {botId && (
          <MediaPicker
            botId={botId}
            open={pickerOpen}
            onClose={() => setPickerOpen(false)}
            max={onAlbumChange ? 10 : 1}
            album={!!onAlbumChange}
            hint={onAlbumChange ? t('files.albumHint') : undefined}
            onPick={picked}
          />
        )}
      </Stack>
    </Paper>
  );
}
