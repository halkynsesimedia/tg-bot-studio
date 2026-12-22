import { useState } from 'react';
import { Box, Typography } from '@mui/material';
import { useTranslation } from 'react-i18next';
import type { ModuleEntry } from '../registry/modules';

function Guide({ name, children }: { name: string; children: React.ReactNode }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  return (
    <Box
      component="details"
      onToggle={(event) => setOpen(event.currentTarget.open)}
      sx={{
        mb: 2,
        border: 1,
        borderColor: 'divider',
        borderRadius: 2,
        overflowWrap: 'anywhere',
        '& summary': { cursor: 'pointer', px: 2, py: 1.25, fontSize: '0.875rem', fontWeight: 600 },
        '& summary:focus-visible': { outline: '2px solid currentColor', outlineOffset: -2 },
        '& li': { mb: 0.5 },
        '& h3': { mt: 1.75, mb: 0.5, fontWeight: 650 },
      }}
    >
      <summary>{t('help.howTo', { name })}</summary>
      {open && (
        <Box sx={{ px: 2, pb: 2, typography: 'body2', color: 'text.secondary' }}>{children}</Box>
      )}
    </Box>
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
  const steps: unknown = t('help.screens.' + topic, { returnObjects: true });
  return (
    <Guide name={name}>
      <Box component="ol" sx={{ pl: 2.5, my: 0 }}>
        {Array.isArray(steps) && steps.map((step: string, i: number) => <li key={i}>{step}</li>)}
      </Box>
    </Guide>
  );
}

/** Visible on every feature route, including a group editor opened directly. */
export default function ModuleGuide({ entry }: { entry: ModuleEntry }) {
  const { t } = useTranslation();
  const fields = [...(entry.configFields ?? []), ...(entry.crud?.formFields ?? [])];
  const sections = ['overview', 'setup', 'troubleshooting'] as const;
  return (
    <Guide name={entry.name}>
      {sections.map((section) => (
        <Box key={section}>
          <Typography component="h3" variant="subtitle2" color="text.primary">
            {t('help.' + section)}
          </Typography>
          <Box component={section === 'setup' ? 'ol' : 'ul'} sx={{ pl: 2.5, my: 0.5 }}>
            {entry.docs[section].map((line, i) => (
              <li key={i}>{line}</li>
            ))}
          </Box>
          {section === 'setup' && fields.length > 0 && (
            <>
              <Typography component="h3" variant="subtitle2" color="text.primary">
                {t('help.fieldGuide')}
              </Typography>
              <Box component="dl" sx={{ m: 0 }}>
                {fields.map((field) => (
                  <Box
                    key={field.key}
                    sx={{
                      py: 0.75,
                      display: 'grid',
                      gridTemplateColumns: { xs: '1fr', sm: 'minmax(130px,1fr) 2fr' },
                      gap: 0.5,
                      borderBottom: 1,
                      borderColor: 'divider',
                    }}
                  >
                    <Box component="dt" sx={{ color: 'text.primary', fontWeight: 500 }}>
                      {field.label}
                    </Box>
                    <Box component="dd" sx={{ m: 0 }}>
                      {field.help}
                    </Box>
                  </Box>
                ))}
              </Box>
            </>
          )}
        </Box>
      ))}
    </Guide>
  );
}
