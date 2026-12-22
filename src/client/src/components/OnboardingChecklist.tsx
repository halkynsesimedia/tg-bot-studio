import CloseRounded from '@mui/icons-material/CloseRounded';
import AutoAwesomeOutlined from '@mui/icons-material/AutoAwesomeOutlined';
import React, { useState } from 'react';
import { Box, Alert, Button, Card, IconButton, Tooltip, Stack, Typography } from '@mui/material';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useBots } from '../context/BotContext';
import { useApi } from '../hooks/useApi';

export default function OnboardingChecklist({ onAdd }: { onAdd: () => void }) {
  const { t } = useTranslation();
  const { activeBot } = useBots();
  const security = useApi<{ isDefaultMasterKey: boolean }>('/api/auth/security-status');
  const dismissKey = activeBot ? 'studio-guide-dismissed-' + activeBot.id : 'onboarding_dismissed';
  const [dismissedKey, setDismissedKey] = useState('');
  const dismissed = dismissedKey === dismissKey || localStorage.getItem(dismissKey) === '1';
  const rule = activeBot && localStorage.getItem('studio-first-rule-' + activeBot.id);
  const finished = activeBot && localStorage.getItem('studio-first-reply-tested-' + activeBot.id);
  return (
    <Stack spacing={1.5} sx={{ mb: 2 }}>
      {security.data?.isDefaultMasterKey && (
        <Alert
          severity="warning"
          action={
            <Button component={Link} to="/security">
              {t('onboarding.actionRotate')}
            </Button>
          }
        >
          {t('onboarding.stepKey')}
        </Alert>
      )}
      {!finished && !dismissed && (
        <Card
          component="section"
          variant="outlined"
          aria-label={t('onboarding.title')}
          sx={{ position: 'relative', borderRadius: '14px' }}
        >
          <Stack
            direction={{ xs: 'column', md: 'row' }}
            sx={{
              p: 2,
              pr: { xs: 4.5, md: 6 },
              gap: 2,
              alignItems: { xs: 'flex-start', md: 'center' },
            }}
          >
            <AutoAwesomeOutlined
              sx={{ display: { xs: 'none', sm: 'block' }, color: 'text.secondary', fontSize: 22 }}
            />
            <Box sx={{ flex: 1, minWidth: 0, overflowWrap: 'anywhere' }}>
              <Typography variant="subtitle2" component="h2" sx={{ fontWeight: 650, mb: 0.35 }}>
                {t('onboarding.title')}
              </Typography>
              <Typography variant="body2" color="text.secondary">
                {activeBot ? t('guide.connected', { name: activeBot.name }) : t('guide.firstStep')}
              </Typography>
            </Box>
            <Tooltip title={t('onboarding.dismiss')}>
              <IconButton
                aria-label={t('onboarding.dismiss')}
                size="small"
                sx={{
                  position: 'absolute',
                  right: 8,
                  top: { xs: 8, md: '50%' },
                  transform: { md: 'translateY(-50%)' },
                }}
                onClick={() => {
                  localStorage.setItem(dismissKey, '1');
                  setDismissedKey(dismissKey);
                }}
              >
                <CloseRounded fontSize="small" />
              </IconButton>
            </Tooltip>
            {activeBot ? (
              <Button
                component={Link}
                to={`/bots/${activeBot.id}/reply${rule ? '?rule=' + encodeURIComponent(rule) : ''}`}
                variant="outlined"
              >
                {t(rule ? 'guide.retest' : 'guide.reply')}
              </Button>
            ) : (
              <Button variant="contained" onClick={onAdd}>
                {t('bots.addTitle')}
              </Button>
            )}
          </Stack>
        </Card>
      )}
    </Stack>
  );
}
