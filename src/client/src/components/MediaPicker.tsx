import { lazy, Suspense } from 'react';
import { Dialog, DialogTitle, IconButton, LinearProgress, useMediaQuery } from '@mui/material';
import Close from '@mui/icons-material/Close';
import { useTranslation } from 'react-i18next';
import type { Asset, PickerOptions } from './media/model';
export type MediaAssetRow = Asset;
const Library = lazy(() => import('./media/Library'));
export default function MediaPicker({
  open,
  onClose,
  onSelect,
  onPick,
  ...props
}: PickerOptions & {
  open: boolean;
  onClose: () => void;
  onSelect?: (value: string, kind: string, asset: Asset) => void;
}) {
  const { t } = useTranslation();
  const mobile = useMediaQuery('(max-width:650px)');
  if (!open) return null;
  return (
    <Dialog
      open
      fullScreen={mobile}
      fullWidth
      maxWidth="md"
      onClose={onClose}
      aria-labelledby="file-library-heading"
      slotProps={{ paper: { sx: { height: mobile ? '100%' : 'min(850px,92dvh)' } } }}
      onPaste={(e) => e.stopPropagation()}
      onDrop={(e) => e.stopPropagation()}
    >
      <DialogTitle
        id="file-library-heading"
        sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', pb: 0 }}
      >
        {t('mediaLibrary.pickerTitle')}
        <IconButton aria-label={t('actions.close')} onClick={onClose}>
          <Close />
        </IconButton>
      </DialogTitle>
      <Suspense fallback={<LinearProgress />}>
        <Library
          key={props.botId}
          {...props}
          onPick={(items) => {
            if (onPick) onPick(items);
            else onSelect?.(items[0].value, items[0].kind, items[0]);
            onClose();
          }}
        />
      </Suspense>
    </Dialog>
  );
}
