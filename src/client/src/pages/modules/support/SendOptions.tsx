import { Box, Stack, TextField, Checkbox, FormControlLabel, MenuItem } from '@mui/material';
import { useTranslation } from 'react-i18next';
import { canSpoil, extraKinds, type Options } from './draft';

const fields = {
  contact: ['name', 'phone'],
  location: ['latitude', 'longitude'],
  venue: ['title', 'address', 'latitude', 'longitude'],
  poll: ['question', 'options'],
  dice: ['emoji'],
};
export function SendOptions({
  options,
  update,
  disabled,
}: {
  options: Options;
  update: (patch: Partial<Options>) => void;
  disabled: boolean;
}) {
  const { t } = useTranslation();
  const { extra, link, files } = options;
  return (
    <Stack spacing={1.5} sx={{ mb: 1.5 }}>
      <Stack direction="row" sx={{ flexWrap: 'wrap' }}>
        <FormControlLabel
          label={t('support.silent')}
          control={
            <Checkbox
              size="small"
              disabled={disabled}
              checked={!!options.silent}
              onChange={(_, silent) => update({ silent })}
            />
          }
        />
        {canSpoil(files) && (
          <FormControlLabel
            label={t('support.spoiler')}
            control={
              <Checkbox
                size="small"
                disabled={disabled}
                checked={!!options.spoiler}
                onChange={(_, spoiler) => update({ spoiler })}
              />
            }
          />
        )}
        {(link || files.length < 2 || files[0]?.kind === 'live_photo') && (
          <FormControlLabel
            label={t('support.button')}
            control={
              <Checkbox
                size="small"
                disabled={disabled}
                checked={!!link}
                onChange={(_, checked) =>
                  update({ link: checked ? { label: '', url: '' } : undefined })
                }
              />
            }
          />
        )}
      </Stack>
      {link && (
        <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1}>
          {(['label', 'url'] as const).map((k) => (
            <TextField
              key={k}
              size="small"
              fullWidth
              label={t('support.' + k)}
              disabled={disabled}
              value={link[k]}
              onChange={(e) => update({ link: { ...link, [k]: e.target.value } })}
            />
          ))}
        </Stack>
      )}
      {!files.length && (
        <TextField
          select
          size="small"
          disabled={disabled}
          label={t('support.sendAs')}
          value={extra?.kind ?? 'text'}
          onChange={(e) => {
            const kind = extraKinds.find((k) => k === e.target.value);
            update({ extra: kind ? { kind, fields: {} } : undefined });
          }}
        >
          <MenuItem value="text">{t('support.kind.text')}</MenuItem>
          {extraKinds.map((k) => (
            <MenuItem key={k} value={k}>
              {t('support.kind.' + k)}
            </MenuItem>
          ))}
        </TextField>
      )}
      {extra && (
        <Box
          sx={{ display: 'grid', gap: 1.5, gridTemplateColumns: { sm: 'repeat(2,minmax(0,1fr))' } }}
        >
          {fields[extra.kind].map((k) => (
            <TextField
              key={k}
              size="small"
              disabled={disabled}
              label={t('support.' + k)}
              multiline={k === 'options'}
              minRows={k === 'options' ? 2 : undefined}
              select={k === 'emoji'}
              value={extra.fields[k] ?? (k === 'emoji' ? '🎲' : '')}
              onChange={(e) =>
                update({ extra: { ...extra, fields: { ...extra.fields, [k]: e.target.value } } })
              }
            >
              {k === 'emoji'
                ? ['🎲', '🎯', '🏀', '⚽', '🎳', '🎰'].map((emoji) => (
                    <MenuItem key={emoji} value={emoji}>
                      {emoji}
                    </MenuItem>
                  ))
                : null}
            </TextField>
          ))}
        </Box>
      )}
    </Stack>
  );
}
