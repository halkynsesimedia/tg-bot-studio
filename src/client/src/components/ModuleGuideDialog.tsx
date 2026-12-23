import React, { createElement, useId, useState } from 'react';
import {
  Box,
  Dialog,
  IconButton,
  Stack,
  Tab,
  Tabs,
  Typography,
  useMediaQuery,
} from '@mui/material';
import { alpha, useTheme, type Theme } from '@mui/material/styles';
import CloseIcon from '@mui/icons-material/Close';
import CheckIcon from '@mui/icons-material/Check';
import CheckCircleRoundedIcon from '@mui/icons-material/CheckCircleRounded';
import WarningAmberRoundedIcon from '@mui/icons-material/WarningAmberRounded';
import InfoOutlinedIcon from '@mui/icons-material/InfoOutlined';
import ChecklistIcon from '@mui/icons-material/Checklist';
import DataObjectIcon from '@mui/icons-material/DataObject';
import TuneIcon from '@mui/icons-material/Tune';
import LiveHelpOutlinedIcon from '@mui/icons-material/LiveHelpOutlined';
import ContentCopyOutlinedIcon from '@mui/icons-material/ContentCopyOutlined';
import { useTranslation } from 'react-i18next';
import { PLACEHOLDERS, type ModuleEntry } from '../registry/modules';
import { moduleIcon } from './ModuleIcons';

const MONO_FONT = "ui-monospace, SFMono-Regular, 'Cascadia Mono', Menlo, monospace";

export default function ModuleGuideDialog({
  module,
  onClose,
}: {
  module: ModuleEntry;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const id = useId();
  const theme = useTheme();
  const compact = useMediaQuery(theme.breakpoints.down('md'));
  const fullScreen = useMediaQuery(theme.breakpoints.down('sm'));
  const [tab, setTab] = useState(0);
  const title = t('help.howTo', { name: module.name });
  const fieldCount = (module.configFields?.length ?? 0) + (module.crud?.formFields.length ?? 0);
  const sections = [
    {
      label: t('help.overview'),
      icon: InfoOutlinedIcon,
      content: (
        <>
          <OverviewSection lines={module.docs.overview} />
          <Box sx={{ mt: 2.5, p: 2, bgcolor: 'action.hover', borderRadius: 2 }}>
            <Typography component="h3" variant="subtitle2" sx={{ mb: 0.75 }}>
              {t('help.example')}
            </Typography>
            <Typography variant="body2" sx={{ lineHeight: 1.7 }}>
              {t('modules.' + module.key + '.docs.example')}
            </Typography>
          </Box>
        </>
      ),
    },
    {
      label: t('help.setup'),
      icon: ChecklistIcon,
      content: (
        <>
          {module.chatScoped && (
            <Typography
              variant="body2"
              sx={{ mb: 2, p: 1.5, bgcolor: 'action.hover', borderRadius: 2 }}
            >
              {t('help.chatScope')}
            </Typography>
          )}
          <SetupSection lines={module.docs.setup} />
        </>
      ),
    },
    ...(fieldCount
      ? [{ label: t('help.fieldGuide'), icon: TuneIcon, content: <FieldGuide module={module} /> }]
      : []),
    { label: t('help.placeholders'), icon: DataObjectIcon, content: <PlaceholdersSection /> },
    {
      label: t('help.troubleshooting'),
      icon: LiveHelpOutlinedIcon,
      content: <TroubleshootingSection lines={module.docs.troubleshooting} />,
    },
  ];
  return (
    <Dialog
      open
      onClose={onClose}
      fullWidth
      maxWidth="md"
      fullScreen={fullScreen}
      aria-labelledby={id + '-title'}
      slotProps={{
        paper: {
          sx: {
            height: { xs: '100%', sm: 'min(84dvh, 760px)' },
            overflow: 'hidden',
            borderRadius: { xs: 0, sm: 3 },
            border: 1,
            borderColor: 'divider',
          },
        },
      }}
    >
      <Box
        component="header"
        sx={{
          display: 'flex',
          alignItems: 'center',
          gap: 1.5,
          px: { xs: 2, sm: 3 },
          py: 2,
          borderBottom: 1,
          borderColor: 'divider',
        }}
      >
        {createElement(moduleIcon(module.key), {
          sx: { display: { xs: 'none', sm: 'block' }, fontSize: 26 },
        })}
        <Box sx={{ flex: 1, minWidth: 0, overflowWrap: 'anywhere' }}>
          <Typography
            component="h2"
            id={id + '-title'}
            variant="subtitle1"
            sx={{ fontWeight: 700, lineHeight: 1.4 }}
          >
            {title}
          </Typography>
          <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5 }}>
            {module.description}
          </Typography>
        </Box>
        <IconButton aria-label={t('actions.close')} onClick={onClose}>
          <CloseIcon />
        </IconButton>
      </Box>
      <Box
        sx={{ display: 'flex', flexDirection: { xs: 'column', md: 'row' }, flex: 1, minHeight: 0 }}
      >
        <Tabs
          value={tab}
          onChange={(_, value: number) => setTab(value)}
          orientation={compact ? 'horizontal' : 'vertical'}
          variant="scrollable"
          scrollButtons="auto"
          allowScrollButtonsMobile
          aria-label={t('help.open')}
          selectionFollowsFocus
          sx={{
            flexShrink: 0,
            width: { md: 238 },
            borderBottom: { xs: 1, md: 0 },
            borderRight: { md: 1 },
            borderColor: { xs: 'divider', md: 'divider' },
            '& .MuiTab-root': {
              minHeight: 48,
              px: 2,
              justifyContent: { md: 'flex-start' },
              textTransform: 'none',
              textAlign: 'left',
              fontSize: 13,
              fontWeight: 600,
            },
          }}
        >
          {sections.map(({ label, icon: Icon }, index) => (
            <Tab
              key={label}
              id={id + '-tab-' + index}
              aria-controls={id + '-panel-' + index}
              label={label}
              icon={compact ? undefined : <Icon fontSize="small" />}
              iconPosition="start"
            />
          ))}
        </Tabs>
        {sections.map(({ label, content }, index) => (
          <Box
            key={label}
            role="tabpanel"
            hidden={tab !== index}
            tabIndex={0}
            id={id + '-panel-' + index}
            aria-labelledby={id + '-tab-' + index}
            sx={{
              flex: 1,
              minWidth: 0,
              overflowY: 'auto',
              overflowWrap: 'anywhere',
              overscrollBehavior: 'contain',
              p: { xs: 2, sm: 3 },
              '&:focus-visible': { outline: '2px solid currentColor', outlineOffset: -2 },
            }}
          >
            {tab === index && content}
          </Box>
        ))}
      </Box>
      <Box
        component="footer"
        sx={{
          display: { xs: 'none', sm: 'flex' },
          justifyContent: 'flex-end',
          alignItems: 'center',
          gap: 1,
          px: 3,
          py: 1,
          borderTop: 1,
          borderColor: 'divider',
        }}
      >
        <Box
          component="kbd"
          sx={{
            fontFamily: MONO_FONT,
            fontSize: 12,
            px: 0.75,
            border: 1,
            borderColor: 'divider',
            borderRadius: 1,
          }}
        >
          Esc
        </Box>
        <Typography variant="caption" color="text.secondary">
          {t('help.escHint')}
        </Typography>
      </Box>
    </Dialog>
  );
}

function FieldGuide({ module }: { module: ModuleEntry }) {
  const { t } = useTranslation();
  const groups = [
    { title: t('modules.settings'), fields: module.configFields },
    { title: t('help.recordFields'), fields: module.crud?.formFields },
  ];
  return (
    <Stack spacing={3}>
      {groups.map(({ title, fields }) =>
        fields?.length ? (
          <Box key={title}>
            <Typography component="h3" variant="subtitle2" sx={{ fontWeight: 700 }}>
              {title}
            </Typography>
            <Box component="dl" sx={{ m: 0 }}>
              {fields.map((field) => (
                <Box
                  key={field.key}
                  sx={{
                    py: 1.5,
                    display: 'grid',
                    gridTemplateColumns: { xs: '1fr', sm: 'minmax(124px,1fr) 2fr' },
                    gap: { xs: 0.5, sm: 2 },
                    borderBottom: 1,
                    borderColor: 'divider',
                    typography: 'body2',
                  }}
                >
                  <Box component="dt" sx={{ fontWeight: 600 }}>
                    {field.label}
                  </Box>
                  <Box component="dd" sx={{ m: 0, color: 'text.secondary', lineHeight: 1.6 }}>
                    {field.help}
                    {field.options?.length ? (
                      <Typography
                        component="div"
                        variant="caption"
                        sx={{ mt: 0.5, color: 'text.primary' }}
                      >
                        {field.options
                          .map((option) =>
                            t('guide.options.' + field.key + '.' + option, {
                              defaultValue: option,
                            }),
                          )
                          .join(' · ')}
                      </Typography>
                    ) : null}
                  </Box>
                </Box>
              ))}
            </Box>
          </Box>
        ) : null,
      )}
    </Stack>
  );
}

function OverviewSection({ lines }: { lines: string[] }): React.ReactElement {
  const { t } = useTranslation();
  return (
    <Stack spacing={2.25} aria-label={t('help.overview')}>
      {lines[0] !== undefined && (
        <Typography sx={{ fontSize: 15.5, lineHeight: 1.65, fontWeight: 500 }}>
          {lines[0]}
        </Typography>
      )}
      <Stack spacing={1.25}>
        {lines.slice(1).map((line) => (
          <Box key={line} sx={{ display: 'flex', gap: 1.5, alignItems: 'flex-start' }}>
            <CheckCircleRoundedIcon
              color="primary"
              sx={{ fontSize: 19, mt: '2px', flexShrink: 0 }}
            />
            <Typography variant="body2" sx={{ lineHeight: 1.65 }}>
              {line}
            </Typography>
          </Box>
        ))}
      </Stack>
    </Stack>
  );
}

/**
 * Setup section rendered as a numbered vertical stepper with connector lines.
 * @param {object} props - Component props.
 * @param {string[]} props.lines - Localized setup steps in order.
 * @returns {React.ReactElement} The section.
 */
function SetupSection({ lines }: { lines: string[] }): React.ReactElement {
  const { t } = useTranslation();
  return (
    <Stack spacing={0} aria-label={t('help.setup')}>
      {lines.map((line, index) => {
        const last = index === lines.length - 1;
        return (
          <Box key={line} sx={{ display: 'flex', gap: 2, alignItems: 'stretch' }}>
            <Box sx={{ display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
              <Box
                aria-hidden="true"
                sx={(theme: Theme) => ({
                  width: 30,
                  height: 30,
                  borderRadius: '50%',
                  flexShrink: 0,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  bgcolor: alpha(theme.palette.primary.main, 0.14),
                  color: 'primary.main',
                  fontWeight: 700,
                  fontSize: 13,
                })}
              >
                {index + 1}
              </Box>
              {!last && (
                <Box
                  aria-hidden="true"
                  sx={{ width: '2px', flex: 1, my: 0.5, borderRadius: 1, bgcolor: 'divider' }}
                />
              )}
            </Box>
            <Typography
              variant="body2"
              sx={{ pt: '4px', pb: last ? 0 : 3.25, lineHeight: 1.65, fontWeight: 500 }}
            >
              {line}
            </Typography>
          </Box>
        );
      })}
    </Stack>
  );
}

/**
 * Placeholders section: hint paragraph plus a responsive grid of copyable
 * variable cards with their descriptions always visible. Cards use the
 * native `title` hint instead of MUI Tooltips — nine Tooltip mounts made the
 * Placeholders tab the slowest section to open.
 * @returns {React.ReactElement} The section.
 */
function PlaceholdersSection(): React.ReactElement {
  const { t } = useTranslation();
  return (
    <Box aria-label={t('help.placeholders')}>
      <Typography
        variant="body2"
        sx={{
          color: 'text.secondary',
          mb: 2.25,
          lineHeight: 1.65,
        }}
      >
        {t('help.placeholdersHint')}
      </Typography>
      <Box
        sx={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fill, minmax(min(100%, 215px), 1fr))',
          gap: 1.25,
        }}
      >
        {PLACEHOLDERS.map((placeholder) => (
          <PlaceholderCard
            key={placeholder.tag}
            tag={placeholder.tag}
            description={t(`placeholders.${placeholder.tag.replace(/[{}]/g, '')}`, {
              defaultValue: placeholder.description,
            })}
          />
        ))}
      </Box>
    </Box>
  );
}

/**
 * Copyable placeholder card: monospace tag row with a copy affordance and the
 * description beneath it. Clicking anywhere on the card copies the tag; the
 * copy hint is a native `title` so the section stays cheap to mount.
 * @param {object} props - Component props.
 * @param {string} props.tag - Placeholder tag (e.g. `{first_name}`).
 * @param {string} props.description - Explanation shown under the tag.
 * @returns {React.ReactElement} The card.
 */
function PlaceholderCard({
  tag,
  description,
}: {
  tag: string;
  description: string;
}): React.ReactElement {
  const { t } = useTranslation();
  const theme = useTheme();
  const [copied, setCopied] = useState(false);

  /**
   * Copies the tag and flashes the confirmation icon.
   * @returns {void}
   */
  function copy(): void {
    navigator.clipboard
      ?.writeText(tag)
      .then(() => {
        setCopied(true);
        window.setTimeout(() => setCopied(false), 1500);
      })
      .catch(() => undefined);
  }

  return (
    <Box
      component="button"
      type="button"
      title={copied ? t('actions.copied') : t('actions.copy')}
      onClick={copy}
      sx={{
        display: 'flex',
        flexDirection: 'column',
        gap: 0.75,
        textAlign: 'left',
        p: 1.5,
        borderRadius: 2,
        border: '1px solid',
        borderColor: 'divider',
        bgcolor: 'background.paper',
        cursor: 'pointer',
        font: 'inherit',
        transition: 'border-color 150ms ease, background-color 150ms ease',
        '&:hover': {
          borderColor: 'primary.main',
          bgcolor: () => alpha(theme.palette.primary.main, 0.04),
        },
        '&:focus-visible': { outline: '2px solid', outlineColor: 'primary.main' },
      }}
    >
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75, minWidth: 0 }}>
        <Typography
          component="code"
          sx={{
            fontFamily: MONO_FONT,
            fontSize: 13,
            fontWeight: 600,
            color: 'primary.main',
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            whiteSpace: 'nowrap',
          }}
        >
          {tag}
        </Typography>
        <Box sx={{ flexGrow: 1 }} />
        {copied ? (
          <CheckIcon sx={{ fontSize: 16, color: 'success.main' }} />
        ) : (
          <ContentCopyOutlinedIcon sx={{ fontSize: 15, color: 'text.disabled' }} />
        )}
      </Box>
      <Typography
        variant="caption"
        sx={{
          color: 'text.secondary',
          lineHeight: 1.5,
        }}
      >
        {description}
      </Typography>
    </Box>
  );
}

/**
 * Troubleshooting section rendered as amber icon bullets.
 * @param {object} props - Component props.
 * @param {string[]} props.lines - Localized troubleshooting notes.
 * @returns {React.ReactElement} The section.
 */
function TroubleshootingSection({ lines }: { lines: string[] }): React.ReactElement {
  const { t } = useTranslation();
  return (
    <Stack spacing={1.5} aria-label={t('help.troubleshooting')}>
      {lines.map((line) => (
        <Box key={line} sx={{ display: 'flex', gap: 1.5, alignItems: 'flex-start' }}>
          <WarningAmberRoundedIcon
            color="warning"
            sx={{ fontSize: 19, mt: '2px', flexShrink: 0 }}
          />
          <Typography variant="body2" sx={{ lineHeight: 1.65 }}>
            {line}
          </Typography>
        </Box>
      ))}
    </Stack>
  );
}
