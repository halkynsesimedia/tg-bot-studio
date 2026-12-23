import { useStudioForm, useFormField, z } from '../../hooks/useStudioForm';

import React, { useEffect } from 'react';

import { Box, Stack, TextField, Typography } from '@mui/material';

import { useTranslation } from 'react-i18next';

const draftSchema = z.object({ draft: z.record(z.string(), z.unknown()) });

export function ThemeEditor({
  theme,
  onChange,
}: {
  theme: Record<string, unknown>;
  onChange: (theme: Record<string, unknown>) => void;
}): React.ReactElement {
  const { t } = useTranslation();
  const draftFormState = useStudioForm(
    () => ({ draft: {} as Record<string, string> }),
    draftSchema,
  );
  const [draft, setDraft] = useFormField(draftFormState, 'draft');

  useEffect(() => {
    setDraft({
      primaryColor: String(theme.primaryColor ?? ''),
      backgroundColor: String(theme.backgroundColor ?? ''),
      textColor: String(theme.textColor ?? ''),
      logoUrl: String(theme.logoUrl ?? ''),
    });
    // Re-seed when switching between apps (object identity changes).
  }, [setDraft, theme]);

  /**
   * Saves one theme key, dropping empty values.
   * @param {string} key - Theme key.
   * @param {string} value - New value ('' clears the override).
   * @returns {void}
   */
  function persist(key: string, value: string): void {
    const next = { ...theme, [key]: value };
    if (!value) delete next[key];
    onChange(next);
  }

  const colorFields: Array<{ key: string; label: string }> = [
    { key: 'primaryColor', label: t('miniApps.themePrimary') },
    { key: 'backgroundColor', label: t('miniApps.themeBackground') },
    { key: 'textColor', label: t('miniApps.themeText') },
  ];

  return (
    <Box>
      <Typography variant="subtitle2" sx={{ mb: 1 }}>
        {t('miniApps.themeEditor')}
      </Typography>
      <Stack direction="row" spacing={2} sx={{ flexWrap: 'wrap', gap: 1 }}>
        {colorFields.map((field) => (
          <TextField
            key={field.key}
            label={field.label}
            size="small"
            type="color"
            value={draft[field.key] || '#000000'}
            sx={{ width: 140 }}
            onChange={(event) => setDraft({ ...draft, [field.key]: event.target.value })}
            onBlur={() => persist(field.key, draft[field.key] ?? '')}
          />
        ))}
        <TextField
          label={t('miniApps.themeLogo')}
          size="small"
          fullWidth
          placeholder="https://…/logo.webp"
          value={draft.logoUrl ?? ''}
          onChange={(event) => setDraft({ ...draft, logoUrl: event.target.value })}
          onBlur={(event) => persist('logoUrl', event.target.value.trim())}
          helperText={t('miniApps.themeHelp')}
        />
      </Stack>
    </Box>
  );
}

/**
 * Orders and form submissions viewer for one Mini App.
 * @param {object} props - Component props.
 * @param {number} props.botId - Active bot id.
 * @param {MiniApp} props.app - Selected Mini App.
 * @returns {React.ReactElement} The viewer.
 */
