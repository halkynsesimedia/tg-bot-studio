import React, { useState } from 'react';
import {
  Box,
  Chip,
  FormControlLabel,
  MenuItem,
  Stack,
  Switch,
  TextField,
  Typography,
} from '@mui/material';

import { useTranslation } from 'react-i18next';

import { ConnectionSelect, ConnectionMultiSelect } from '../../components/ConnectionSelect';

import MediaUploadField from '../../components/MediaUploadField';
import { AttachmentPreview, AttachmentPreviewList } from '../../components/AttachmentPreview';
import VisualButtonBuilder from '../../components/VisualButtonBuilder';
import TelegramRichTextField from '../../components/TelegramRichTextField';
import VisualDripStepsBuilder from '../../components/VisualDripStepsBuilder';

import type { CrudField } from '../../registry/modules';

import { uploadFileUrl, uploadReferenceId } from '../../services/upload';
import type { Attachment } from '../../utils/mediaAttachment';

export function albumAttachments(
  fileNames: unknown,
  uploadIds: unknown,
  previewBase?: string,
): Attachment[] {
  return Array.isArray(fileNames)
    ? fileNames.map((fileName, index) => ({
        fileName: String(fileName),
        src:
          Array.isArray(uploadIds) && typeof uploadIds[index] === 'string'
            ? uploadFileUrl(uploadIds[index])
            : previewBase
              ? `${previewBase}/${index}/preview`
              : undefined,
      }))
    : [];
}

/**
 * Form fields that support "Create with AI", mapped to the generation kind.
 */
/**
 * Renders a table cell value with light formatting.
 * @param {object} props - Component props.
 * @param {unknown} props.value - Raw cell value.
 * @param {'bool'|'text'|'number'} [props.type] - Rendering hint.
 * @returns {React.ReactElement} The cell content.
 */
export function CellValue({
  value,
  type,
  mediaMime,
  mediaFileName,
  albumFiles,
}: {
  value: unknown;
  type?: 'bool' | 'text' | 'number' | 'media';
  mediaMime: string;
  mediaFileName: string;
  albumFiles: Attachment[];
}): React.ReactElement {
  const { t } = useTranslation();
  if (type === 'media') {
    if (albumFiles.length) return <AttachmentPreviewList files={albumFiles} compact />;
    if (!value) {
      return (
        <Typography variant="body2" color="text.secondary">
          —
        </Typography>
      );
    }
    const reference = String(value);
    const id = uploadReferenceId(reference);
    return (
      <Box sx={{ minWidth: 144, maxWidth: 256 }}>
        <AttachmentPreview
          attachment={{
            src: id ? uploadFileUrl(id) : reference,
            fileName: mediaFileName,
            mime: mediaMime,
          }}
          compact
        />
      </Box>
    );
  }
  if (type === 'bool') {
    return (
      <Typography variant="body2" color={value ? 'success.main' : 'text.secondary'}>
        {value ? t('status.active') : t('common.off')}
      </Typography>
    );
  }
  const text =
    typeof value === 'string' && value.length > 60
      ? `${value.slice(0, 60)}...`
      : String(value ?? '');
  return <Typography variant="body2">{text}</Typography>;
}

/**
 * Renders a CRUD form field widget.
 * @param {object} props - Component props.
 * @param {CrudField} props.field - Field descriptor.
 * @param {unknown} props.value - Current value.
 * @param {(value: unknown) => void} props.onChange - Change callback.
 * @returns {React.ReactElement} The widget.
 */
export function CrudFormField({
  botId,
  field,
  value,
  form,
  albumPreviewBase,
  onFormChange,
  onChange,
  onUploadBusyChange,
}: {
  botId: string;
  field: CrudField;
  value: unknown;
  form?: Record<string, unknown> | null;
  albumPreviewBase?: string;
  onFormChange?: (updates: Record<string, unknown>) => void;
  onChange: (value: unknown) => void;
  onUploadBusyChange: (busy: boolean) => void;
}): React.ReactElement {
  const { t } = useTranslation();
  const [openedAt] = useState(() => Date.now());
  const common = {
    label: field.label,
    fullWidth: true,
    size: 'small' as const,
    helperText: field.help,
  };
  switch (field.type) {
    case 'switch':
      return (
        <Stack spacing={0.5}>
          <FormControlLabel
            control={
              <Switch
                checked={Boolean(value)}
                onChange={(event) => onChange(event.target.checked)}
              />
            }
            label={field.label}
          />
          {field.help && (
            <Typography variant="caption" color="text.secondary" sx={{ pl: 1 }}>
              {field.help}
            </Typography>
          )}
        </Stack>
      );
    case 'chatSelect':
      return (
        <ConnectionSelect
          label={field.label}
          value={value === undefined || value === null || value === 0 ? '' : String(value)}
          onChange={(next) => onChange(next)}
          types={field.connectionTypes}
          helperText={field.help}
          botId={botId}
        />
      );
    case 'chatMultiSelect':
      return (
        <ConnectionMultiSelect
          label={field.label}
          value={Array.isArray(value) ? (value as string[]).map(String) : []}
          onChange={(next) => onChange(next)}
          types={field.connectionTypes}
          helperText={field.help}
          botId={botId}
        />
      );
    case 'number':
      return (
        <TextField
          {...common}
          type="number"
          value={value === undefined || value === null ? '' : String(value)}
          onChange={(event) => onChange(Number(event.target.value))}
        />
      );
    case 'textarea': {
      const rawTargets = form?.targetChatId ?? form?.chatId;
      const selectedChatIds = Array.isArray(rawTargets)
        ? rawTargets.map(String).filter(Boolean)
        : rawTargets
          ? [String(rawTargets)]
          : [];
      return (
        <TelegramRichTextField
          label={field.label}
          minRows={4}
          value={String(value ?? '')}
          onChange={(nextValue) => onChange(nextValue)}
          helperText={field.help}
          selectedChatIds={selectedChatIds}
          fullWidth
        />
      );
    }
    case 'json':
      if (field.key === 'buttons') {
        return (
          <VisualButtonBuilder
            label={field.label}
            value={String(value ?? '')}
            onChange={(v) => onChange(v)}
            helperText={field.help}
          />
        );
      }
      if (field.key === 'steps') {
        return (
          <VisualDripStepsBuilder
            label={field.label}
            value={String(value ?? '')}
            onChange={(v) => onChange(v)}
            helperText={field.help}
          />
        );
      }
      return (
        <TextField
          {...common}
          multiline
          minRows={3}
          value={String(value ?? '')}
          onChange={(event) => onChange(event.target.value)}
        />
      );
    case 'datetime': {
      /**
       * Formats an ISO timestamp (or any Date-parseable value) as the local
       * `YYYY-MM-DDTHH:mm` string a datetime-local input expects.
       * @param {unknown} iso - Stored value.
       * @returns {string} Local input value ('' when absent/invalid).
       */
      const toLocalInput = (iso: unknown): string => {
        if (typeof iso !== 'string' || iso === '') return '';
        const parsed = new Date(iso);
        if (Number.isNaN(parsed.getTime())) return '';
        const pad = (part: number): string => String(part).padStart(2, '0');
        return `${parsed.getFullYear()}-${pad(parsed.getMonth() + 1)}-${pad(parsed.getDate())}T${pad(parsed.getHours())}:${pad(parsed.getMinutes())}`;
      };
      const setOffset = (minutes: number) => {
        onChange(new Date(Date.now() + minutes * 60000).toISOString());
      };
      const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
      return (
        <Stack spacing={0.5}>
          <TextField
            {...common}
            type="datetime-local"
            value={toLocalInput(value)}
            error={
              field.key === 'scheduledAt' &&
              Boolean(value) &&
              !(Date.parse(String(value)) > openedAt)
            }
            helperText={
              field.key === 'scheduledAt' && value && !(Date.parse(String(value)) > openedAt)
                ? t('errors.SCHEDULE_FUTURE')
                : t('common.datetimeTzHint', { tz: timezone })
            }
            onChange={(event) => {
              const input = event.target.value;
              if (!input) {
                onChange('');
                return;
              }
              // datetime-local values are interpreted in the operator's local
              // timezone; persist ISO-8601 UTC like the API expects.
              const parsed = new Date(input);
              onChange(Number.isNaN(parsed.getTime()) ? input : parsed.toISOString());
            }}
          />
          <Stack direction="row" spacing={0.5} sx={{ pt: 0.5 }}>
            {field.key !== 'scheduledAt' && (
              <Chip size="small" label={t('common.now')} onClick={() => setOffset(0)} />
            )}
            <Chip size="small" label={t('common.plus1h')} onClick={() => setOffset(60)} />
            <Chip size="small" label={t('common.plus24h')} onClick={() => setOffset(1440)} />
            <Chip size="small" label={t('common.plus7d')} onClick={() => setOffset(10080)} />
          </Stack>
        </Stack>
      );
    }
    case 'select':
      return (
        <TextField
          {...common}
          select
          value={String(value ?? field.options?.[0] ?? '')}
          onChange={(event) => onChange(event.target.value)}
        >
          {(field.options ?? []).map((option) => (
            <MenuItem key={option} value={option}>
              {t('guide.options.' + field.key + '.' + option, { defaultValue: option })}
            </MenuItem>
          ))}
        </TextField>
      );
    case 'mediaUpload':
      return (
        <MediaUploadField
          label={field.label}
          help={field.help}
          botId={botId}
          allowDocuments={field.allowDocuments}
          savedPreviewSrc={typeof form?.mediaPreviewUrl === 'string' ? form.mediaPreviewUrl : null}
          albumFiles={
            Array.isArray(form?.albumFiles)
              ? (
                  form.albumFiles as Array<{
                    fileName: string;
                    data?: string;
                    uploadId?: string;
                    size?: number;
                  }>
                ).map((file) => ({
                  fileName: file.fileName,
                  src: file.uploadId ? uploadFileUrl(file.uploadId) : file.data,
                  size: file.size,
                }))
              : albumAttachments(form?.albumFileNames, form?.albumUploadIds, albumPreviewBase)
          }
          onAlbumChange={
            field.allowDocuments
              ? (files) =>
                  onFormChange?.({
                    albumFiles: files.map(({ data, fileName, uploadId, size }) => ({
                      data,
                      fileName,
                      uploadId,
                      size,
                    })),
                    albumFileNames: files.map(({ fileName }) => fileName),
                  })
              : undefined
          }
          onUploadBusyChange={onUploadBusyChange}
          value={String(value ?? '')}
          onChange={(next) => onChange(next)}
          meta={{
            data: (form?.mediaData as string | null) ?? null,
            uploadId: typeof form?.mediaUploadId === 'string' ? form.mediaUploadId : undefined,
            size: typeof form?.mediaSize === 'number' ? form.mediaSize : undefined,
            mime: (form?.mediaMime as string | null) ?? null,
            fileName: (form?.mediaFileName as string | null) ?? null,
          }}
          onMetaChange={(meta) =>
            onFormChange?.({
              mediaData: meta.data,
              mediaUploadId: meta.uploadId,
              mediaSize: meta.size,
              mediaMime: meta.mime,
              mediaFileName: meta.fileName,
              mediaPreviewUrl: undefined,
              ...(meta.data || meta.uploadId ? { mediaUrl: '' } : {}),
            })
          }
        />
      );
    default:
      return (
        <TextField
          {...common}
          value={String(value ?? '')}
          onChange={(event) => onChange(event.target.value)}
        />
      );
  }
}
