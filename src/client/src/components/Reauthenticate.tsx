import {
  Dialog,
  DialogTitle,
  DialogContent,
  DialogActions,
  TextField,
  Button,
  Alert,
} from '@mui/material';
import { useTranslation } from 'react-i18next';
import { useState } from 'react';
import { useCredentials } from '../hooks/useCredentials';
export default function Reauthenticate({
  login,
  done,
}: {
  login: (key: string) => Promise<void>;
  done: () => void;
}) {
  const { t } = useTranslation();
  const {
    register,
    handleSubmit,
    formState: { isSubmitting: pending },
  } = useCredentials();
  const { ref, ...field } = register('masterKey');
  const [rejected, setRejected] = useState(false);
  return (
    <Dialog open aria-labelledby="reauth-title">
      <form
        onSubmit={handleSubmit(async ({ masterKey: key }) => {
          if (pending) return;

          try {
            await login(key);
            done();

            setRejected(false);
          } catch {
            setRejected(true);
          }
        })}
      >
        <DialogTitle id="reauth-title">{t('errors.SESSION_EXPIRED')}</DialogTitle>
        <DialogContent>
          <TextField autoFocus type="password" label={t('ux.adminKey')} {...field} inputRef={ref} />
          {rejected && <Alert severity="error">{t('ux.tryKey')}</Alert>}
        </DialogContent>
        <DialogActions>
          <Button type="submit" disabled={pending}>
            {t('ux.reauth')}
          </Button>
        </DialogActions>
      </form>
    </Dialog>
  );
}
