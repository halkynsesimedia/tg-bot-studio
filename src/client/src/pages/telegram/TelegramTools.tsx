import { lazy, Suspense, useState } from 'react';
import { Button, IconButton, LinearProgress, Tooltip } from '@mui/material';
import Telegram from '@mui/icons-material/Telegram';
import { useTranslation } from 'react-i18next';
const Workspace = lazy(() => import('./Workspace'));
export type Target = {
  botId: string;
  target: string;
  title: string;
  type: string;
  support?: boolean;
};
export function TelegramTools({ compact, ...target }: Target & { compact?: boolean }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const name = t('tg.open');
  if (!/^-?[1-9]\d+$/.test(target.target)) return null;
  return (
    <>
      {compact ? (
        <Tooltip title={name}>
          <IconButton
            size="small"
            color="primary"
            aria-label={name + ' · ' + target.title}
            onClick={() => setOpen(true)}
          >
            <Telegram fontSize="small" />
          </IconButton>
        </Tooltip>
      ) : (
        <Button variant="contained" startIcon={<Telegram />} onClick={() => setOpen(true)}>
          {name}
        </Button>
      )}
      {open && (
        <Suspense fallback={<LinearProgress />}>
          <Workspace
            key={target.botId + '/' + target.target}
            {...target}
            close={() => setOpen(false)}
          />
        </Suspense>
      )}
    </>
  );
}
