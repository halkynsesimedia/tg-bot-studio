import { useStudioForm, useFormField, z } from '../hooks/useStudioForm';

import { Alert, Box, Button, Checkbox, Chip, Stack, TextField, Typography } from '@mui/material';
import { useTranslation } from 'react-i18next';
import { lockKeys, lockSelection, lockPresets } from '../registry/locks';

const querySchema = z.object({ query: z.string() });

export default function LockPicker({
  value,
  onChange,
  label,
  help,
}: {
  value: unknown;
  onChange: (v: string[]) => void;
  label: string;
  help?: string;
}) {
  const { t } = useTranslation();
  const queryFormState = useStudioForm(() => ({ query: '' }), querySchema);
  const [query, setQuery] = useFormField(queryFormState, 'query');
  const selected = lockSelection(value);
  const name = (key: string) => t('modules.locks.types.' + key, { defaultValue: key });
  const remove = (key: string) => onChange(selected.filter((item) => item !== key));
  const add = (items: readonly string[]) => onChange([...new Set([...selected, ...items])]);
  const normalize = (s: string) =>
    s.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replace(/ı/g, 'i');
  const visible = lockKeys.filter((key) =>
    normalize(key + ' ' + name(key)).includes(normalize(query.trim())),
  );
  return (
    <Stack component="fieldset" spacing={1.25} sx={{ border: 0, minWidth: 0, m: 0, p: 0 }}>
      <Typography component="legend" variant="subtitle2" sx={{ fontWeight: 650 }}>
        {label}
      </Typography>
      <Typography variant="body2" color="text.secondary">
        {help}
      </Typography>
      <Box sx={{ display: 'flex', gap: 0.75, flexWrap: 'wrap' }}>
        {Object.entries(lockPresets).map(([preset, keys]) => (
          <Button
            key={preset}
            variant="outlined"
            size="small"
            disabled={keys.every((k) => selected.includes(k))}
            onClick={() => add(keys)}
          >
            {t('modules.locks.picker.' + preset)}
          </Button>
        ))}
      </Box>
      <Stack direction="row" sx={{ alignItems: 'center', justifyContent: 'space-between' }}>
        <Typography role="status" variant="body2">
          {t('modules.locks.picker.selected', { n: selected.length })}
        </Typography>
        <Button size="small" disabled={!selected.length} onClick={() => onChange([])}>
          {t('modules.locks.picker.clear')}
        </Button>
      </Stack>
      {selected.length > 0 && (
        <Box sx={{ display: 'flex', gap: 0.5, flexWrap: 'wrap' }}>
          {selected.map((key) => (
            <Chip
              size="small"
              key={key}
              label={name(key)}
              title={name(key)}
              sx={{ maxWidth: '100%' }}
              onDelete={() => remove(key)}
            />
          ))}
        </Box>
      )}
      {selected.includes('all') ? (
        <Alert severity="warning">{t('modules.locks.picker.all')}</Alert>
      ) : (
        selected.some((k) => ['document', 'forward'].includes(k)) && (
          <Alert severity="warning">{t('modules.locks.picker.files')}</Alert>
        )
      )}
      <TextField
        size="small"
        label={t('modules.locks.picker.search')}
        value={query}
        onChange={(e) => setQuery(e.target.value)}
      />
      <Box
        sx={{
          maxHeight: 280,
          overflowY: 'auto',
          borderRadius: 1.5,
          border: 1,
          borderColor: 'divider',
          overscrollBehavior: 'contain',
        }}
      >
        {visible.map((key) => {
          const checked = selected.includes(key);
          return (
            <Box
              component="label"
              key={key}
              sx={{
                display: 'flex',
                alignItems: 'center',
                cursor: 'pointer',
                py: 0.5,
                pr: 1.25,
                gap: 0.25,
                bgcolor: checked ? 'action.selected' : 'transparent',
                '&:hover': { bgcolor: 'action.hover' },
                '&:focus-within': { outline: '2px solid currentColor', outlineOffset: -2 },
              }}
            >
              <Checkbox
                size="small"
                checked={checked}
                onChange={() => (checked ? remove(key) : add([key]))}
                slotProps={{ input: { 'aria-label': name(key) } }}
              />
              <Typography variant="body2" sx={{ flex: 1, overflowWrap: 'anywhere' }}>
                {name(key)}
              </Typography>
              <Typography
                component="code"
                variant="caption"
                color="text.secondary"
                sx={{ fontFamily: 'monospace' }}
              >
                {key}
              </Typography>
            </Box>
          );
        })}
        {!visible.length && (
          <Typography variant="body2" sx={{ p: 2 }}>
            {t('modules.locks.picker.empty')}
          </Typography>
        )}
      </Box>
    </Stack>
  );
}
