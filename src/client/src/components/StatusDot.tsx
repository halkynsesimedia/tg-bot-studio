import type { Palette } from '@mui/material/styles';
import { useTranslation } from 'react-i18next';
import React from 'react';
import Box from '@mui/material/Box';
import Typography from '@mui/material/Typography';

/**
 * Maps a runtime status to a semantic color (green active, amber
 * synchronizing, crimson failed, gray inactive/off).
 * @param {string} status - Runtime status string.
 * @param {Palette} palette - Active theme colors.
 * @returns {string} CSS color.
 */
export function colorFor(status: string, palette: Palette): string {
  switch (status) {
    case 'active':
      return palette.success.main;
    case 'starting':
    case 'retrying':
      return palette.warning.main;
    case 'failed':
      return palette.error.main;
    default:
      return palette.text.secondary;
  }
}

/**
 * Compact status indicator: colored dot plus capitalized label. The dot is
 * decorative; the label text carries the meaning for screen readers.
 * @param {object} props - Component props.
 * @param {string} props.status - Runtime status string.
 * @returns {React.ReactElement} The indicator.
 */
export default function StatusDot({ status }: { status: string }): React.ReactElement {
  const { t } = useTranslation();
  const label = t('status.' + status, { defaultValue: status });
  return (
    <Box component="span" sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.75 }}>
      <Box
        aria-hidden="true"
        sx={{
          width: 8,
          height: 8,
          borderRadius: '50%',
          bgcolor: (theme) => colorFor(status, theme.palette),
          flexShrink: 0,
        }}
      />
      <Typography
        component="span"
        variant="body2"
        sx={{
          color: 'text.secondary',
        }}
      >
        {label}
      </Typography>
    </Box>
  );
}
