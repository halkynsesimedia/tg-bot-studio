import { useState } from 'react';
import {
  Alert,
  Box,
  Button,
  Dialog,
  DialogContent,
  DialogTitle,
  DialogActions,
  Stack,
  TextField,
  MenuItem,
  Typography,
  Autocomplete,
} from '@mui/material';
import { useTranslation } from 'react-i18next';
import { useFormField, useStudioForm, z } from '../../hooks/useStudioForm';
import { command } from '../../services/query';
import { localizedErrorMessage } from '../../utils/errors';
import { formatDateTime } from '../../utils/format';
import { fileKinds } from '../../pages/modules/composer/files';
import { libraryUrl, type Asset, type Changes, attachment, localId } from './model';
import { AttachmentPreview } from '../AttachmentPreview';

export function AssetDialog({
  botId,
  assets,
  folders,
  mode,
  close,
  done,
}: {
  botId: string;
  assets: Asset[];
  folders: string[];
  mode: 'new' | 'edit' | 'move' | 'tags';
  close: () => void;
  done: (asset?: Asset) => void;
}) {
  const { t } = useTranslation();
  const file = assets[0];
  const create = mode === 'new',
    edit = mode === 'edit';
  const form = useStudioForm(
    () => ({
      entry: {
        name: edit ? file.name : '',
        source: 'url',
        kind: 'photo',
        value: '',
        folder: edit ? (file.folder ?? '') : '',
        tags: edit ? (file.tags ?? '') : '',
      },
    }),
    z.object({ entry: z.record(z.string(), z.string()) }),
  );
  const [v, set] = useFormField(form, 'entry');
  const [error, setError] = useState(''),
    [busy, setBusy] = useState(false);
  const path = libraryUrl(botId);
  const field = (k: keyof typeof v) => ({
    value: v[k],
    onChange: (e: { target: { value: string } }) => set((old) => ({ ...old, [k]: e.target.value })),
    size: 'small' as const,
    fullWidth: true,
  });
  async function save() {
    setBusy(true);
    setError('');
    try {
      if (create) {
        const { name, source, kind, value, tags } = v;
        const saved = await command<Asset>(path, {
          method: 'POST',
          body: JSON.stringify({
            name: name.trim(),
            source,
            kind,
            value: value.trim(),
            tags: tags.trim(),
          }),
        });
        done(saved);
      } else {
        const patch: Changes = {
          ...(edit && { name: v.name.trim() }),
          ...(mode !== 'tags' && { folder: v.folder.trim() || null }),
          ...(mode !== 'move' && { tags: v.tags.trim() || null }),
        };
        await command(path, {
          method: 'PATCH',
          body: JSON.stringify({ ids: assets.map((a) => a.id), patch }),
        });
        done();
      }
    } catch (e) {
      setError(localizedErrorMessage(e));
    } finally {
      setBusy(false);
    }
  }
  const preview = edit && localId(file) ? attachment(file) : null;
  return (
    <Dialog open maxWidth="sm" fullWidth onClose={busy ? undefined : close}>
      <DialogTitle>{t('files.' + mode)}</DialogTitle>
      <DialogContent>
        <Stack spacing={2} sx={{ pt: 1 }}>
          {error && <Alert severity="error">{error}</Alert>}
          {preview && (
            <>
              <AttachmentPreview attachment={preview} />
              {preview.mime?.startsWith('audio/') && (
                <Box
                  component="audio"
                  controls
                  preload="none"
                  src={preview.src}
                  sx={{ width: '100%' }}
                />
              )}
              <Button component="a" href={preview.src} download={file.name}>
                {t('files.download')}
              </Button>
            </>
          )}
          {edit && (
            <Typography variant="body2" color="text.secondary" sx={{ overflowWrap: 'anywhere' }}>
              {formatDateTime(file.createdAt)} · {file.mimeType ?? file.kind}
            </Typography>
          )}
          {(create || edit) && (
            <TextField
              {...field('name')}
              label={t('mediaLibrary.name')}
              slotProps={{ htmlInput: { maxLength: create ? 120 : 255 } }}
            />
          )}
          {create && (
            <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5}>
              <TextField {...field('source')} select label={t('mediaLibrary.source')}>
                <MenuItem value="url">URL</MenuItem>
                <MenuItem value="file_id">Telegram file_id</MenuItem>
              </TextField>
              <TextField {...field('kind')} select label={t('mediaLibrary.kind')}>
                {fileKinds
                  .filter((k) => k !== 'live_photo')
                  .map((k) => (
                    <MenuItem key={k} value={k}>
                      {t('support.kind.' + k)}
                    </MenuItem>
                  ))}
              </TextField>
            </Stack>
          )}
          {create && (
            <TextField
              {...field('value')}
              label={t(v.source === 'url' ? 'mediaLibrary.url' : 'mediaLibrary.fileId')}
            />
          )}
          {edit && !preview && (
            <TextField
              size="small"
              label={t(file.source === 'url' ? 'mediaLibrary.url' : 'mediaLibrary.fileId')}
              value={file.value}
              slotProps={{ input: { readOnly: true } }}
            />
          )}
          {!create && mode !== 'tags' && (
            <Autocomplete
              freeSolo
              options={folders}
              inputValue={v.folder}
              onInputChange={(_, text) => set((old) => ({ ...old, folder: text }))}
              renderInput={(props) => (
                <TextField
                  {...props}
                  size="small"
                  label={t('files.folder')}
                  helperText={t('files.folderHelp')}
                />
              )}
            />
          )}
          {mode !== 'move' && (
            <TextField
              {...field('tags')}
              label={t('mediaLibrary.tags')}
              helperText={t(mode === 'tags' ? 'files.replaceTags' : 'mediaLibrary.tagsHelp')}
              slotProps={{ htmlInput: { maxLength: 300 } }}
            />
          )}
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button disabled={busy} onClick={close}>
          {t('actions.cancel')}
        </Button>
        <Button
          variant="contained"
          loading={busy}
          disabled={
            ((create || edit) && !v.name.trim()) ||
            (create && !v.value.trim()) ||
            v.folder.length > 80
          }
          onClick={() => void save()}
        >
          {t('actions.save')}
        </Button>
      </DialogActions>
    </Dialog>
  );
}
