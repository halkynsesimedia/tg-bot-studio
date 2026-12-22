import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Alert, Box, Button, Stack, TextField } from '@mui/material';
import MediaPicker from '../MediaPicker';
import { type Asset, attachment } from './model';
import { apiBlob } from '../../services/api';
import { runCommand } from '../../services/query';
import { webpPreview } from './webpPreview';

// The storefront must never need access to the administrator's private upload endpoint.
export default function ProductImage({
  botId,
  value,
  onChange,
}: {
  botId: string;
  value: string;
  onChange: (url: string) => void;
}) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false),
    [busy, setBusy] = useState(false),
    [failed, setFailed] = useState(false);
  const change = useRef<typeof onChange | null>(onChange);
  useEffect(() => {
    change.current = onChange;
    return () => {
      change.current = null;
    };
  }, [onChange]);
  async function choose(file: Asset) {
    setFailed(false);
    if (file.source === 'url') {
      onChange(file.value);
      return;
    }
    setBusy(true);
    try {
      const preview = await runCommand(async (signal) =>
        webpPreview(await apiBlob(attachment(file).src!, signal), 480),
      );
      change.current?.(preview);
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }
  return (
    <Stack spacing={1} sx={{ minWidth: 0, flex: 1 }}>
      {value.startsWith('data:image/webp;base64,') ? (
        <Stack direction="row" sx={{ alignItems: 'center', gap: 1 }}>
          <Box
            component="img"
            alt={t('visual.imageUrl')}
            src={value}
            sx={{ maxWidth: 100, maxHeight: 96, objectFit: 'contain' }}
          />
          <Button disabled={busy} onClick={() => onChange('')}>
            {t('actions.delete')}
          </Button>
        </Stack>
      ) : (
        <TextField
          size="small"
          label={t('visual.imageUrl')}
          placeholder="https://..."
          value={value}
          disabled={busy}
          onChange={(e) => onChange(e.target.value)}
        />
      )}
      <Button loading={busy} size="small" variant="outlined" onClick={() => setOpen(true)}>
        {t('mediaLibrary.pickerTitle')}
      </Button>
      {failed && <Alert severity="error">{t('files.product')}</Alert>}
      {open && (
        <MediaPicker
          botId={botId}
          open
          onClose={() => setOpen(false)}
          hint={t('files.product')}
          allowed={(f) =>
            f.kind === 'photo' &&
            (f.source === 'url' ||
              (f.source === 'upload' &&
                ['image/jpeg', 'image/webp', 'image/png'].includes(f.mimeType ?? '') &&
                (f.fileSize ?? 0) <= 10000000))
          }
          onPick={(files) => void choose(files[0])}
        />
      )}
    </Stack>
  );
}
