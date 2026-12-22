import React from 'react';
import {
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogContentText,
  DialogTitle,
} from '@mui/material';
import { useTranslation } from 'react-i18next';

/** Unique ids for dialog accessibility wiring. */

/**
 * Confirmation dialog for destructive actions, fully described by
 * `aria-labelledby` / `aria-describedby`.
 * @param {object} props - Component props.
 * @param {boolean} props.open - Visibility.
 * @param {string} props.title - Dialog title.
 * @param {string} props.message - Explanatory body text.
 * @param {() => void} props.onConfirm - Invoked when the user confirms.
 * @param {() => void} props.onCancel - Invoked when the user dismisses.
 * @returns {React.ReactElement} The dialog.
 */
export default function ConfirmDialog({
  open,
  title,
  message,
  onConfirm,
  onCancel,
  pending = false,
  confirmLabel,
  cancelLabel,
}: {
  pending?: boolean;
  confirmLabel?: string;
  cancelLabel?: string;
  open: boolean;
  title: string;
  message: string;
  onConfirm: () => void;
  onCancel: () => void;
}): React.ReactElement {
  const TITLE_ID = React.useId();
  const DESCRIPTION_ID = React.useId();
  const { t } = useTranslation();
  return (
    <Dialog
      open={open}
      onClose={pending ? undefined : onCancel}
      aria-busy={pending}
      maxWidth="xs"
      fullWidth
      aria-labelledby={TITLE_ID}
      aria-describedby={DESCRIPTION_ID}
    >
      <DialogTitle id={TITLE_ID}>{title}</DialogTitle>
      <DialogContent>
        <DialogContentText id={DESCRIPTION_ID}>{message}</DialogContentText>
      </DialogContent>
      <DialogActions>
        <Button disabled={pending} onClick={onCancel} autoFocus>
          {cancelLabel ?? t('actions.cancel')}
        </Button>
        <Button
          color="error"
          variant="contained"
          loading={pending}
          disabled={pending}
          onClick={onConfirm}
        >
          {confirmLabel ?? t('actions.confirm')}
        </Button>
      </DialogActions>
    </Dialog>
  );
}
