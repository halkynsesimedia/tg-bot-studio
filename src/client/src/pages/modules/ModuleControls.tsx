import React from 'react';

import { Box, CircularProgress, Switch } from '@mui/material';
import { alpha } from '@mui/material/styles';
import { useTranslation } from 'react-i18next';

/**
 * Switch with an inline spinner while the toggle request is in flight, kept
 * at a fixed footprint so pending swaps never shift the card layout.
 * @param {object} props - Component props.
 * @param {boolean} props.checked - Current (optimistic) toggle state.
 * @param {boolean} props.pending - True while the PUT request is in flight.
 * @param {string} props.ariaLabel - Accessible name for the switch.
 * @param {(checked: boolean) => void} props.onChange - Requests the new state.
 * @returns {React.ReactElement} The toggle control.
 */
export function ToggleControl({
  checked,
  pending,
  ariaLabel,
  onChange,
}: {
  checked: boolean;
  pending: boolean;
  ariaLabel: string;
  onChange: (checked: boolean) => void;
}): React.ReactElement {
  const { t } = useTranslation();
  return (
    <Box
      sx={{
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center',
        width: 46,
        height: 34,
        flexShrink: 0,
      }}
    >
      {pending ? (
        <CircularProgress size={18} aria-label={t('common.saving')} />
      ) : (
        <Switch
          size="small"
          checked={checked}
          onChange={(event) => onChange(event.target.checked)}
          slotProps={{ input: { 'aria-label': ariaLabel } }}
        />
      )}
    </Box>
  );
}

/**
 * Module icon inside a rounded, tinted tile whose color reflects the module's
 * enabled state. The icon component is resolved by the caller (outside this
 * component's render) and passed in.
 * @param {object} props - Component props.
 * @param {React.ElementType} props.icon - Icon component to render.
 * @param {boolean} props.enabled - Tints the tile with the accent color.
 * @param {number} [props.size=40] - Tile edge length in pixels.
 * @returns {React.ReactElement} The icon tile.
 */
export function ModuleAvatar({
  icon: Icon,
  enabled,
  size = 40,
}: {
  icon: React.ElementType;
  enabled: boolean;
  size?: number;
}): React.ReactElement {
  return (
    <Box
      aria-hidden="true"
      sx={(theme) => ({
        width: size,
        height: size,
        borderRadius: 2,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        flexShrink: 0,
        color: enabled ? 'primary.main' : 'text.secondary',
        bgcolor: enabled
          ? alpha(theme.palette.primary.main, 0.12)
          : alpha(theme.palette.text.primary, 0.06),
        transition: theme.transitions.create(['color', 'background-color'], {
          duration: theme.transitions.duration.shortest,
        }),
      })}
    >
      <Icon fontSize={size >= 40 ? 'small' : 'inherit'} sx={{ fontSize: size >= 40 ? 22 : 18 }} />
    </Box>
  );
}

/** Small glowing status dot marking an enabled module. */
export function EnabledDot(): React.ReactElement {
  return (
    <Box
      aria-hidden="true"
      sx={(theme) => ({
        width: 7,
        height: 7,
        borderRadius: '50%',
        flexShrink: 0,
        bgcolor: 'success.main',
        boxShadow: `0 0 0 3px ${alpha(theme.palette.success.main, 0.18)}`,
      })}
    />
  );
}
