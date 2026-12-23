import { useStudioForm, useFormField, z } from '../../hooks/useStudioForm';

import type { TFunction } from 'i18next';

import { useConnections } from '../../context/ConnectionsContext';
import React, { useState } from 'react';

import {
  Alert,
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  MenuItem,
  Stack,
  TextField,
  useMediaQuery,
  useTheme,
} from '@mui/material';

import { useTranslation } from 'react-i18next';
import { command } from '../../services/query';

import { localizedErrorMessage } from '../../utils/errors';
import { TEMPLATES, type MiniApp } from './catalog';

const nameSchema = z.object({
  name: z.string(),
  customSlug: z.string().nullable(),
  templateType: z.string(),
  profileChat: z.string(),
});

export function CreateMiniAppDialog({
  open,
  initialTemplate,
  botId,
  onClose,
  onCreated,
}: {
  open: boolean;
  initialTemplate: string;
  botId: string;
  onClose: () => void;
  onCreated: (id: string) => void;
}): React.ReactElement {
  const { t } = useTranslation();
  const nameFormState = useStudioForm(
    () => ({
      name: '',
      customSlug: null as string | null,
      templateType: initialTemplate,
      profileChat: '',
    }),
    nameSchema,
  );
  const [name, setName] = useFormField(nameFormState, 'name');
  const [customSlug, setSlug] = useFormField(nameFormState, 'customSlug');
  const suggestedSlug = name
    .toLowerCase()
    .replaceAll('ı', 'i')
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
  const [fallbackSlug, setFallbackSlug] = useState(() => Math.random().toString(36).slice(2, 10));
  const slug = customSlug ?? (suggestedSlug || (name.trim() ? 'app-' + fallbackSlug : ''));
  const [templateType, setTemplateType] = useFormField(nameFormState, 'templateType');
  const [profileChat, setProfileChat] = useFormField(nameFormState, 'profileChat');
  const { connections } = useConnections();
  const profileGroups = connections.filter(
    (row) =>
      String(row.bot_id ?? row.botId) === botId &&
      (row.type === 'supergroup' || row.type === 'group') &&
      (row.is_active ?? row.isActive),
  );
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const theme = useTheme();
  const compactDialogs = useMediaQuery(theme.breakpoints.down('sm'));

  /**
   * Creates the Mini App.
   * @returns {void}
   */
  function create(): void {
    setBusy(true);
    setError(null);
    const sampleConfig =
      templateType === 'profile' ? { chatId: profileChat } : sampleConfigFor(templateType, t);
    command<MiniApp>(`/api/bots/${botId}/mini-apps`, {
      method: 'POST',
      body: JSON.stringify({ name, slug, templateType, title: name, config: sampleConfig }),
    })
      .then((app) => {
        onCreated(app.id);
        onClose();
        setName('');
        setSlug(null);
        setFallbackSlug(Math.random().toString(36).slice(2, 10));
      })
      .catch((err: Error) => setError(localizedErrorMessage(err)))
      .finally(() => setBusy(false));
  }

  return (
    <Dialog
      open={open}
      onClose={onClose}
      maxWidth="sm"
      fullWidth
      fullScreen={compactDialogs}
      aria-labelledby="create-mini-app-title"
    >
      <DialogTitle id="create-mini-app-title">
        {t(initialTemplate === 'forms' ? 'features.form' : 'miniApps.addTitle')}
      </DialogTitle>
      <DialogContent>
        <Stack spacing={2} sx={{ pt: 1 }}>
          <TextField
            label={t('common.name')}
            error={Boolean(name && !name.trim())}
            helperText={name && !name.trim() ? t('errors.APP_NAME_REQUIRED') : undefined}
            value={name}
            onChange={(event) => setName(event.target.value)}
            fullWidth
            size="small"
          />
          <TextField
            label={t('miniApps.slug')}
            value={slug}
            onChange={(event) => setSlug(event.target.value)}
            helperText={t('miniApps.slugHint')}
            fullWidth
            size="small"
          />
          <TextField
            select
            label={t('miniApps.template')}
            value={templateType}
            onChange={(event) => setTemplateType(event.target.value)}
            fullWidth
            size="small"
          >
            {TEMPLATES.map((template) => (
              <MenuItem key={template.value} value={template.value}>
                {t(template.labelKey)}
              </MenuItem>
            ))}
          </TextField>
          {templateType === 'profile' && (
            <TextField
              select
              required
              value={profileChat}
              label={t('miniApps.profileGroup')}
              onChange={(event) => setProfileChat(event.target.value)}
            >
              {profileGroups.map((row) => (
                <MenuItem value={row.chat_id ?? row.chatId} key={row.id}>
                  {row.title}
                </MenuItem>
              ))}
            </TextField>
          )}
          {error && <Alert severity="error">{error}</Alert>}
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>{t('actions.cancel')}</Button>
        <Button
          variant="contained"
          disabled={
            !name.trim() || !slug.trim() || busy || (templateType === 'profile' && !profileChat)
          }
          onClick={create}
        >
          {t('actions.create')}
        </Button>
      </DialogActions>
    </Dialog>
  );
}

/**
 * Sample starter configuration for a template type.
 * @param {string} templateType - Template key.
 * @returns {Record<string, unknown>} Starter config object.
 */
function sampleConfigFor(templateType: string, t: TFunction): Record<string, unknown> {
  switch (templateType) {
    case 'ecommerce':
      return {
        products: [
          {
            id: 'p1',
            title: 'Sample Product',
            price: 25,
            category: 'All',
            description: 'Starter product entry',
          },
        ],
      };
    case 'loyalty':
      return {
        tiers: [
          { name: 'Bronze', minPoints: 0 },
          { name: 'Silver', minPoints: 500 },
        ],
        botUsername: '',
      };
    case 'forms':
      return {
        fields: [
          { label: t('guide.fullName'), type: 'text', required: true },
          { label: t('visual.typePhone'), type: 'phone', required: true },
        ],
      };
    case 'spin':
      return {
        prizes: [
          { label: '10 points', points: 10, weight: 50 },
          { label: '50 points', points: 50, weight: 10 },
          { label: 'Try again', points: 0, weight: 40 },
        ],
      };
    case 'webview':
      return { url: 'https://example.com' };
    case 'leaderboard':
      return {};
    case 'support':
      return { greeting: 'Describe your issue and our team will reply here or in the bot chat.' };
    default:
      return {};
  }
}
