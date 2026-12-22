import { Link as RouterLink } from 'react-router-dom';
import {
  Box,
  Card,
  CardContent,
  Grid,
  LinearProgress,
  Stack,
  Typography,
  alpha,
  useTheme,
} from '@mui/material';

import PeopleAltOutlinedIcon from '@mui/icons-material/PeopleAltOutlined';
import ForumOutlinedIcon from '@mui/icons-material/ForumOutlined';
import WidgetsOutlinedIcon from '@mui/icons-material/WidgetsOutlined';
import RocketLaunchOutlinedIcon from '@mui/icons-material/RocketLaunchOutlined';

import { useTranslation } from 'react-i18next';

import { formatNumber } from '../../utils/format';
import type { BotSummary } from '../../context/BotContext';
export function BotMetrics({ bot, totalModules }: { bot: BotSummary; totalModules?: number }) {
  const { t } = useTranslation();

  const { palette } = useTheme();
  const currentBot = bot;
  const kpiStats = [
    {
      label: t('bots.subscribers'),
      value: formatNumber(bot.subscribers),
      icon: PeopleAltOutlinedIcon,
      color: palette.info.main,
      link: `/bots/${currentBot.id}/m/crm`,
    },
    {
      label: t('bots.volume24h'),
      value: formatNumber(bot.dailyVolume),
      icon: ForumOutlinedIcon,
      color: palette.success.main,
    },
    {
      label: t('bots.activeModules'),
      value: `${bot.activeModules} / ${totalModules ?? '…'}`,
      icon: WidgetsOutlinedIcon,
      color: palette.primary.main,
      progress: totalModules ? (bot.activeModules / totalModules) * 100 : 0,
      link: `/bots/${currentBot.id}/modules`,
    },
    {
      label: t('bots.miniApps'),
      value: bot.miniApps,
      icon: RocketLaunchOutlinedIcon,
      color: palette.warning.main,
      link: `/bots/${currentBot.id}/mini-apps`,
    },
  ];

  return (
    <Grid container spacing={2.5} sx={{ mb: 3 }}>
      {kpiStats.map((stat) => {
        const Icon = stat.icon;
        const isClickable = Boolean(stat.link);
        return (
          <Grid size={{ xs: 12, sm: 6, lg: 3 }} key={stat.label}>
            <Card
              sx={{
                height: '100%',
                display: 'flex',
                flexDirection: 'column',
                justifyContent: 'space-between',
                transition: 'border-color 150ms',
                '&:hover': isClickable
                  ? {
                      borderColor: stat.color,
                      cursor: 'pointer',
                    }
                  : undefined,
              }}
              component={stat.link ? RouterLink : 'div'}
              to={stat.link}
              style={{ display: 'block', textDecoration: 'none', color: 'inherit' }}
            >
              <CardContent sx={{ p: 2.5, pb: '20px !important' }}>
                <Stack
                  direction="row"
                  sx={{ justifyContent: 'space-between', alignItems: 'flex-start', mb: 2 }}
                >
                  <Box>
                    <Typography
                      variant="caption"
                      sx={{
                        color: 'text.secondary',
                        fontWeight: 600,
                        fontSize: '0.85rem',
                        display: 'block',
                      }}
                    >
                      {stat.label}
                    </Typography>
                    <Typography
                      variant="h4"
                      sx={{
                        fontVariantNumeric: 'tabular-nums',
                        mt: 0.5,
                      }}
                    >
                      {stat.value}
                    </Typography>
                  </Box>

                  <Box
                    sx={{
                      p: 1.25,
                      borderRadius: 1.5,
                      bgcolor: alpha(stat.color, 0.1),
                      color: stat.color,
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                  >
                    <Icon fontSize="medium" />
                  </Box>
                </Stack>

                {stat.progress !== undefined ? (
                  <Box sx={{ mt: 1 }}>
                    <LinearProgress
                      aria-label={stat.label}
                      variant="determinate"
                      value={stat.progress}
                      sx={{
                        height: 6,
                        borderRadius: 3,
                        bgcolor: alpha(stat.color, 0.15),
                        '& .MuiLinearProgress-bar': {
                          bgcolor: stat.color,
                          borderRadius: 3,
                        },
                      }}
                    />
                  </Box>
                ) : null}
              </CardContent>
            </Card>
          </Grid>
        );
      })}
    </Grid>
  );
}
