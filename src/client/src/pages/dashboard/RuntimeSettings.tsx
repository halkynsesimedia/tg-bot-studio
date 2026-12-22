import { Link as RouterLink } from 'react-router-dom';
import {
  Box,
  Button,
  Card,
  Divider,
  Grid,
  MenuItem,
  Stack,
  TextField,
  Typography,
  alpha,
} from '@mui/material';

import SmartToyIcon from '@mui/icons-material/SmartToy';
import OpenInNewIcon from '@mui/icons-material/OpenInNew';

import AccessTimeIcon from '@mui/icons-material/AccessTime';

import { useTranslation } from 'react-i18next';

import StatusDot from '../../components/StatusDot';

import HealthAlertsCard from '../../components/HealthAlertsCard';

import { openSimulatorWith } from '../../utils/simulatorBus';

import type { BotSummary } from '../../context/BotContext';
const TIMEZONE_OPTIONS = [
  'UTC',
  'Europe/Istanbul',
  'Europe/London',
  'Europe/Berlin',
  'Europe/Moscow',
  'Asia/Dubai',
  'Asia/Tbilisi',
  'Asia/Singapore',
  'Asia/Tokyo',
  'America/New_York',
  'America/Chicago',
  'America/Los_Angeles',
  'Australia/Sydney',
];

export function RuntimeSettings({
  bot,
  timezone,
  handleTimezoneChange,
}: {
  bot: BotSummary;
  timezone: string;
  handleTimezoneChange: (next: string) => void;
}) {
  const { t } = useTranslation();
  const currentBot = bot;
  return (
    <Grid size={{ xs: 12, md: 4 }}>
      <Box sx={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
        {/* Health & Alerts Card */}
        <HealthAlertsCard botId={currentBot.id} />

        {/* Operational Settings Card */}
        <Card sx={{ p: 2.5, borderRadius: 3 }}>
          <Stack spacing={2.5}>
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.25 }}>
              <Box
                sx={{
                  p: 0.75,
                  borderRadius: 1.5,
                  bgcolor: (th) => alpha(th.palette.primary.main, 0.1),
                  color: 'primary.main',
                  display: 'flex',
                }}
              >
                <AccessTimeIcon fontSize="small" />
              </Box>
              <Box>
                <Typography variant="subtitle2" sx={{ fontWeight: 700, lineHeight: 1.2 }}>
                  {t('bots.timezoneLabel')}
                </Typography>
                <Typography variant="caption" sx={{ color: 'text.secondary' }}>
                  {timezone}
                </Typography>
              </Box>
            </Box>

            <Typography variant="caption" sx={{ color: 'text.secondary', lineHeight: 1.4 }}>
              {t('bots.timezoneDesc')}
            </Typography>

            <TextField
              select
              size="small"
              fullWidth
              value={timezone}
              onChange={(event) => handleTimezoneChange(event.target.value)}
              label={t('bots.timezoneLabel')}
              slotProps={{
                input: { sx: { borderRadius: 2 } },
              }}
            >
              {TIMEZONE_OPTIONS.map((zone) => (
                <MenuItem key={zone} value={zone}>
                  {zone}
                </MenuItem>
              ))}
            </TextField>

            <Button component={RouterLink} to={`/bots/${currentBot.id}/m/connections`} size="small">
              {t('nav.chatConnections')}
            </Button>
            <Divider />

            <Typography variant="subtitle2" sx={{ fontWeight: 700 }}>
              {t('bots.runtimeInfo')}
            </Typography>

            <Stack spacing={1.25}>
              <Box
                sx={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                }}
              >
                <Typography variant="caption" sx={{ color: 'text.secondary' }}>
                  Bot ID
                </Typography>
                <Typography variant="caption" sx={{ fontWeight: 700, fontFamily: 'monospace' }}>
                  #{bot.id}
                </Typography>
              </Box>

              <Box
                sx={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                }}
              >
                <Typography variant="caption" sx={{ color: 'text.secondary' }}>
                  Telegram
                </Typography>
                <Typography variant="caption" sx={{ fontWeight: 600 }}>
                  {bot.username ? `@${bot.username}` : '-'}
                </Typography>
              </Box>

              <Box
                sx={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                }}
              >
                <Typography variant="caption" sx={{ color: 'text.secondary' }}>
                  {t('common.status')}
                </Typography>
                <StatusDot status={bot.status} />
              </Box>

              <Box
                sx={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                }}
              >
                <Typography variant="caption" sx={{ color: 'text.secondary' }}>
                  {t('status.active')}
                </Typography>
                <Typography
                  variant="caption"
                  sx={{
                    fontWeight: 700,
                    color: bot.is_active === 1 ? 'success.main' : 'text.disabled',
                  }}
                >
                  {bot.is_active === 1 ? t('status.active') : t('status.inactive')}
                </Typography>
              </Box>
            </Stack>

            {bot.username && (
              <Button
                variant="outlined"
                size="small"
                fullWidth
                startIcon={<OpenInNewIcon />}
                href={`https://t.me/${bot.username}`}
                target="_blank"
                rel="noopener noreferrer"
                sx={{ borderRadius: 2 }}
              >
                {t('bots.openTelegram')}
              </Button>
            )}
          </Stack>
        </Card>

        {/* Sandbox Simulator Card */}
        <Card
          sx={{
            p: 2.5,
            borderRadius: 3,
          }}
        >
          <Stack spacing={2}>
            <Stack direction="row" spacing={1.5} sx={{ alignItems: 'center' }}>
              <Box
                sx={{
                  p: 1,
                  borderRadius: 2,
                  bgcolor: 'primary.main',
                  color: 'primary.contrastText',
                  display: 'flex',
                }}
              >
                <SmartToyIcon fontSize="small" />
              </Box>
              <Box>
                <Typography variant="subtitle2" sx={{ fontWeight: 700, lineHeight: 1.2 }}>
                  {t('bots.launchSimulator')}
                </Typography>
                <Typography variant="caption" sx={{ color: 'text.secondary' }}>
                  {t('simulator.title')}
                </Typography>
              </Box>
            </Stack>

            <Typography variant="body2" sx={{ color: 'text.secondary', fontSize: '0.85rem' }}>
              {t('bots.launchSimulatorDesc')}
            </Typography>

            <Button
              variant="contained"
              size="small"
              fullWidth
              startIcon={<SmartToyIcon />}
              onClick={() => openSimulatorWith('/start')}
              sx={{ borderRadius: 2 }}
            >
              {t('simulator.title')}
            </Button>
          </Stack>
        </Card>
      </Box>
    </Grid>
  );
}
