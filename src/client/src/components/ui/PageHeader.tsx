import { useTranslation } from 'react-i18next';

import React from 'react';
import { Box, IconButton, Stack, Typography } from '@mui/material';
import ArrowBackIcon from '@mui/icons-material/ArrowBack';

/**
 * Standard page header with title, subtitle, action slot, and an optional usage guide.
 * @param {object} props - Component props.
 * @param {string} props.title - Page title.
 * @param {string} [props.subtitle] - Muted subtitle line.
 * @param {React.ReactNode} [props.guide] - Localized module guide.
 * @param {React.ReactNode} [props.actions] - Additional action elements.
 * @param {() => void} [props.onBack] - Optional back navigation action.
 * @param {React.ReactNode} [props.backIcon] - Back icon override.
 * @returns {React.ReactElement} The header row.
 */
export default function PageHeader({
  title,
  subtitle,
  guide,
  actions,
  onBack,
  backIcon,
}: {
  title: string;
  subtitle?: string;
  guide?: React.ReactNode;
  actions?: React.ReactNode;
  onBack?: () => void;
  backIcon?: React.ReactNode;
}): React.ReactElement {
  const { t } = useTranslation();
  return (
    <>
      <Stack
        direction={{ xs: 'column', sm: 'row' }}
        sx={{
          alignItems: { xs: 'stretch', sm: 'flex-start' },
          justifyContent: 'space-between',
          mb: guide ? 0.75 : 3,
          gap: 2,
        }}
      >
        <Box sx={{ minWidth: 0, display: 'flex', alignItems: 'flex-start', gap: 0.5 }}>
          {onBack ? (
            <IconButton
              size="small"
              onClick={onBack}
              aria-label={t('actions.back')}
              sx={{ mt: 0.25 }}
            >
              {backIcon ?? <ArrowBackIcon fontSize="small" />}
            </IconButton>
          ) : null}
          <Box sx={{ minWidth: 0 }}>
            <Typography variant="h5" component="h1">
              {title}
            </Typography>
            {subtitle ? (
              <Typography
                variant="body2"
                sx={{
                  color: 'text.secondary',
                  mt: 0.5,
                }}
              >
                {subtitle}
              </Typography>
            ) : null}
          </Box>
        </Box>
        {actions && (
          <Stack
            direction="row"
            sx={{
              alignItems: 'center',
              minWidth: 0,
              maxWidth: '100%',
              flexWrap: 'wrap',
              gap: 1,
            }}
          >
            {actions}
          </Stack>
        )}
      </Stack>
      {guide}
    </>
  );
}
