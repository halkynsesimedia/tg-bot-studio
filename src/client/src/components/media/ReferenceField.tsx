import { useState } from 'react';
import { Button, Stack, TextField, IconButton, LinearProgress, Alert } from '@mui/material';
import Clear from '@mui/icons-material/Close';
import { useTranslation } from 'react-i18next';
import { AttachmentPreview } from '../AttachmentPreview';
import MediaPicker from '../MediaPicker';
import { useResource } from '../../services/query';
import { uploadFileUrl, uploadReferenceId, type UploadedFile } from '../../services/upload';
import type { PickerOptions } from './model';

export function ReferenceField({
  value,
  label,
  onChange,
  ...options
}: Pick<PickerOptions, 'botId' | 'allowed' | 'hint'> & {
  value: string;
  label: string;
  onChange: (value: string, kind?: string) => void;
}) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const id = uploadReferenceId(value);
  const { data, loading, error } = useResource<UploadedFile>(id ? '/api/uploads/' + id : null);
  return (
    <Stack spacing={1}>
      {id ? (
        <Stack direction="row" sx={{ alignItems: 'center', gap: 1 }}>
          <Stack sx={{ minWidth: 0, flex: 1 }}>
            {loading && <LinearProgress />}
            {error && <Alert severity="warning">{t('mediaLibrary.readError')}</Alert>}
            {data && (
              <AttachmentPreview
                compact
                attachment={{
                  src: uploadFileUrl(id),
                  fileName: data.fileName,
                  mime: data.mime,
                  size: data.size,
                }}
              />
            )}
          </Stack>
          <IconButton aria-label={t('actions.delete')} onClick={() => onChange('')}>
            <Clear />
          </IconButton>
        </Stack>
      ) : (
        <TextField
          size="small"
          fullWidth
          label={label}
          value={value}
          onChange={(e) => onChange(e.target.value)}
        />
      )}
      <Button variant="outlined" onClick={() => setOpen(true)}>
        {t('mediaLibrary.pickerTitle')}
      </Button>
      <MediaPicker
        {...options}
        open={open}
        onClose={() => setOpen(false)}
        onSelect={(url, kind) => onChange(url, kind)}
      />
    </Stack>
  );
}
