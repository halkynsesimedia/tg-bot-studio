import { useCallback, useEffect, useId, useState } from 'react';
import {
  Alert,
  Badge,
  Box,
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Stack,
  Typography,
} from '@mui/material';
import SystemUpdateAltIcon from '@mui/icons-material/SystemUpdateAltOutlined';
import OpenInNewIcon from '@mui/icons-material/OpenInNew';
import { useTranslation } from 'react-i18next';
import { read } from '../../services/query';
import { NavItem } from './ModuleNav';

interface UpdateStatus {
  currentVersion: string;
  latestVersion: string | null;
  releaseUrl: string | null;
  status: 'current' | 'available' | 'unavailable';
  checkedAt: string;
}

const releases = 'https://github.com/sametcn99/tg-bot-studio/releases';

export function StudioUpdates({ collapsed }: { collapsed: boolean }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [result, setResult] = useState<UpdateStatus | null>(null);
  const [busy, setBusy] = useState(true);
  const [failed, setFailed] = useState(false);
  const dialogTitle = useId();

  const check = useCallback((signal?: AbortSignal, refresh = false) => {
    void read<UpdateStatus>(refresh ? '/api/updates?refresh=true' : '/api/updates', { signal })
      .then((updates) => {
        if (!signal?.aborted) {
          setResult(updates);
          setFailed(false);
        }
      })
      .catch(() => {
        if (!signal?.aborted) setFailed(true);
      })
      .finally(() => {
        if (!signal?.aborted) setBusy(false);
      });
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    check(controller.signal);
    return () => controller.abort();
  }, [check]);

  const available = !failed && result?.status === 'available';
  const label = available
    ? t('updates.available', { version: result.latestVersion })
    : result
      ? t('updates.version', { version: result.currentVersion })
      : t('updates.title');
  const icon = (
    <Badge color="info" variant="dot" invisible={!available}>
      <SystemUpdateAltIcon fontSize="small" />
    </Badge>
  );

  return (
    <>
      <NavItem
        icon={icon}
        label={label}
        selected={false}
        collapsed={collapsed}
        onNavigate={() => setOpen(true)}
      />
      <Dialog
        open={open}
        onClose={() => setOpen(false)}
        aria-labelledby={dialogTitle}
        fullWidth
        maxWidth="xs"
      >
        <DialogTitle id={dialogTitle}>{t('updates.title')}</DialogTitle>
        <DialogContent>
          <Stack spacing={1.5}>
            {result && (
              <Box
                component="dl"
                sx={{
                  display: 'grid',
                  gridTemplateColumns: '1fr auto',
                  rowGap: 0.75,
                  columnGap: 2,
                  m: 0,
                  '& dt': { color: 'text.secondary' },
                  '& dd': { m: 0, fontWeight: 600 },
                }}
              >
                <Typography component="dt" variant="body2">
                  {t('updates.installed')}
                </Typography>
                <Typography component="dd" variant="body2">
                  v{result.currentVersion}
                </Typography>
                {result.latestVersion && (
                  <>
                    <Typography component="dt" variant="body2">
                      {t('updates.latest')}
                    </Typography>
                    <Typography component="dd" variant="body2">
                      v{result.latestVersion}
                    </Typography>
                  </>
                )}
              </Box>
            )}
            {busy ? (
              <Typography variant="body2" role="status">
                {t('updates.checking')}
              </Typography>
            ) : failed || result?.status === 'unavailable' ? (
              <Alert severity="warning">{t('updates.unavailable')}</Alert>
            ) : (
              <Alert severity={available ? 'info' : 'success'}>
                {available ? label : t('updates.current')}
              </Alert>
            )}
          </Stack>
        </DialogContent>
        <DialogActions sx={{ flexWrap: 'wrap', gap: 0.5 }}>
          <Button
            href={result?.releaseUrl ?? releases}
            target="_blank"
            rel="noopener noreferrer"
            endIcon={<OpenInNewIcon fontSize="small" />}
          >
            {t('updates.release')}
          </Button>
          <Button
            variant="outlined"
            disabled={busy}
            onClick={() => {
              setBusy(true);
              check(undefined, true);
            }}
          >
            {t('updates.check')}
          </Button>
        </DialogActions>
      </Dialog>
    </>
  );
}
