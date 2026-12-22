import { useId, useState } from 'react';
import { Box, Button, Dialog, DialogContent, DialogTitle, IconButton } from '@mui/material';
import CloseIcon from '@mui/icons-material/Close';
import MenuBookOutlinedIcon from '@mui/icons-material/MenuBookOutlined';
import { useTranslation } from 'react-i18next';
import { useModuleDocs } from '../context/ModuleDocsContext';
import type { ModuleEntry } from '../registry/modules';

function GuideButton({ title, onClick }: { title: string; onClick: () => void }) {
  return (
    <Button
      type="button"
      variant="text"
      size="small"
      aria-haspopup="dialog"
      onClick={onClick}
      startIcon={<MenuBookOutlinedIcon />}
      sx={{
        mb: 2,
        ml: -1,
        px: 1,
        textAlign: 'left',
        overflowWrap: 'anywhere',
      }}
    >
      {title}
    </Button>
  );
}

export function ScreenGuide({
  topic,
  name,
}: {
  topic: 'bots' | 'dashboard' | 'features' | 'chat' | 'security';
  name: string;
}) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const id = useId();
  const title = t('help.howTo', { name });
  const steps: unknown = t('help.screens.' + topic, { returnObjects: true });
  return (
    <>
      <GuideButton title={title} onClick={() => setOpen(true)} />
      <Dialog
        open={open}
        onClose={() => setOpen(false)}
        aria-labelledby={id}
        fullWidth
        maxWidth="sm"
      >
        <Box sx={{ display: 'flex', alignItems: 'center', pr: 2 }}>
          <DialogTitle id={id} sx={{ flex: 1, overflowWrap: 'anywhere' }}>
            {title}
          </DialogTitle>
          <IconButton aria-label={t('actions.close')} onClick={() => setOpen(false)}>
            <CloseIcon />
          </IconButton>
        </Box>
        <DialogContent dividers>
          <Box
            component="ol"
            sx={{ pl: 2.5, my: 0, typography: 'body2', '& li + li': { mt: 1.25 } }}
          >
            {Array.isArray(steps) &&
              steps.map((step: string, i: number) => <li key={i}>{step}</li>)}
          </Box>
        </DialogContent>
      </Dialog>
    </>
  );
}

/** The catalog and every editor open the same guide, including chat-specific editors. */
export default function ModuleGuide({ entry }: { entry: ModuleEntry }) {
  const { t } = useTranslation();
  const { openDocs } = useModuleDocs();
  return (
    <GuideButton title={t('help.howTo', { name: entry.name })} onClick={() => openDocs(entry)} />
  );
}
