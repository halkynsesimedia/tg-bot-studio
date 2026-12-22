import { useCredentials } from '../hooks/useCredentials';
import React, { useState } from 'react';
import { Alert, Box, Button, Card, CardContent, Stack, TextField, Typography } from '@mui/material';
import HubIcon from '@mui/icons-material/Hub';
import { useTranslation } from 'react-i18next';
import { loadDashboard, loadLandingPage } from '../dashboard-loader';
import { useAuth } from '../context/AuthContext';

/**
 * Master key sign-in page for the studio dashboard.
 * @returns {React.ReactElement} The login form.
 */
export default function LoginPage({ returnTo = '/' }: { returnTo?: string }): React.ReactElement {
  const { t } = useTranslation();
  const { login } = useAuth();
  const { register, handleSubmit } = useCredentials();
  const { ref, ...keyInput } = register('masterKey');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const warming = React.useRef(false);
  function preload() {
    if (warming.current) return;
    warming.current = true;
    void Promise.all([loadDashboard(), loadLandingPage(returnTo)]).catch(() => {
      warming.current = false;
    });
  }

  async function submit({ masterKey }: { masterKey: string }): Promise<void> {
    if (busy) return;
    setBusy(true);
    preload();
    setError(null);
    try {
      await login(masterKey);
    } catch {
      setError(t('login.invalid'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Box
      sx={{
        minHeight: '100vh',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        bgcolor: 'background.default',
        p: 2,
      }}
    >
      <Card sx={{ width: '100%', maxWidth: 400 }}>
        <CardContent sx={{ p: 4 }}>
          <Stack
            spacing={1}
            sx={{
              alignItems: 'center',
              mb: 3,
            }}
          >
            <HubIcon color="primary" sx={{ fontSize: 40 }} aria-hidden="true" />
            <Typography
              variant="h6"
              component="h1"
              sx={{
                fontWeight: 700,
              }}
            >
              {t('login.title')}
            </Typography>
          </Stack>
          <form onSubmit={(event) => void handleSubmit(submit)(event)}>
            <Stack spacing={2}>
              <TextField
                label={t('login.masterKey')}
                helperText={t('guide.signInHint')}
                type="password"
                {...keyInput}
                inputRef={ref}
                onChange={(event) => {
                  void keyInput.onChange(event);
                  if (event.target.value) preload();
                }}
                autoComplete="current-password"
                autoFocus
                fullWidth
                required
              />
              {error && <Alert severity="error">{error}</Alert>}
              <Button type="submit" variant="contained" disabled={busy} fullWidth>
                {busy ? '...' : t('login.submit')}
              </Button>
            </Stack>
          </form>
        </CardContent>
      </Card>
    </Box>
  );
}
