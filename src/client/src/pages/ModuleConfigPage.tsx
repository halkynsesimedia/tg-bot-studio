import ModuleGuide from '../components/ModuleGuide';
import React from 'react';
import {
  Alert,
  Box,
  Button,
  Card,
  CardContent,
  Chip,
  Divider,
  Stack,
  Switch,
  Typography,
} from '@mui/material';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';

import PageHeader from '../components/ui/PageHeader';
import AiKnowledgeDocsManager from '../components/AiKnowledgeDocsManager';
import FederationManager from '../components/FederationManager';
import BlockedUsersManager from '../components/BlockedUsersManager';
import FileIndexSection from '../components/FileIndexSection';
import BackfillSection from '../components/BackfillSection';
import { LoadingState } from '../components/ui/Feedback';
import { ConfigFieldInput, ConfigSwitchGroup } from '../components/ConfigFieldInput';
import { ChatModuleConfigsSection } from '../components/ChatModuleConfigsSection';

import type { ModuleEntry } from '../registry/modules';

import { useModuleEditor } from '../hooks/useModuleEditor';
/**
 * The module's enable toggle with a clear status chip — shared by the
 * embedded and standalone page headers.
 */
function EnabledToggle({
  pending,
  enabled,
  onChange,
  label,
}: {
  pending: boolean;
  enabled: boolean;
  onChange: (next: boolean) => void;
  label: string;
}): React.ReactElement {
  const { t } = useTranslation();
  return (
    <Stack
      direction="row"
      spacing={1.5}
      sx={{
        alignItems: 'center',
      }}
    >
      <Chip
        size="small"
        color={enabled ? 'success' : 'default'}
        variant={enabled ? 'filled' : 'outlined'}
        label={enabled ? t('status.enabled') : t('status.disabled')}
      />
      <Switch
        disabled={pending}
        checked={enabled}
        onChange={(event) => onChange(event.target.checked)}
        slotProps={{
          input: { 'aria-label': `${label} ${t('status.enabled')}` },
        }}
      />
    </Stack>
  );
}

/**
 * Generic configuration page rendered for `config`-type modules. Switch
 * fields render as a shared settings list, editor widgets below it, and a
 * sticky-feeling action bar tracks unsaved changes with explicit
 * save/discard. Chat-scoped modules show the per-chat master-detail editor
 * instead of bot-level fields. Documentation dialog stays in the header.
 * @param {object} props - Component props.
 * @param {number} props.botId - Active bot id.
 * @param {ModuleEntry} props.module - Module catalog entry.
 * @param {boolean} [props.embedded] - If true, omits outer PageHeader.
 * @returns {React.ReactElement} The configuration page.
 */
export default function ModuleConfigPage({
  botId,
  module,
  embedded = false,
}: {
  botId: string;
  module: ModuleEntry;
  embedded?: boolean;
}): React.ReactElement {
  const { t } = useTranslation();
  const {
    state,
    status,
    error,
    pending,
    dirty,
    pendingUploads,
    setPendingUploads,
    reload,
    setConfig,
    handleToggle,
    save,
    discard,
  } = useModuleEditor(botId, module.key);
  if (!state) {
    return (
      <Box>
        {!embedded && (
          <PageHeader
            title={module.name}
            guide={module && <ModuleGuide entry={module} key={module.key} />}
          />
        )}
        {error ? (
          <Alert action={<Button onClick={reload}>{t('actions.refresh')}</Button>} severity="error">
            {error}
          </Alert>
        ) : (
          <LoadingState label={t('common.loading')} />
        )}
      </Box>
    );
  }

  const allFields = module.configFields ?? [];
  const primaryAI = [
    'provider',
    'apiKey',
    'model',
    'groupMentions',
    'targetChats',
    'spontaneousReplies',
    'memberMemory',
  ];
  const fields =
    module.key === 'ai-assistant' ? allFields.filter((f) => primaryAI.includes(f.key)) : allFields;
  const switchFields = fields.filter((field) => field.type === 'switch');
  const contentFields = fields.filter((field) => field.type !== 'switch');
  const actionBar = (
    <Stack
      direction="row"
      spacing={1}
      sx={{
        alignItems: 'center',
        flexWrap: 'wrap',
        gap: 1,
      }}
    >
      {dirty && <Chip size="small" color="warning" label={t('modules.unsavedChanges')} />}
      <Button
        variant="contained"
        onClick={() => void save()}
        loading={pending}
        disabled={pending || !dirty || pendingUploads > 0}
      >
        {t('actions.save')}
      </Button>
      {dirty && (
        <Button variant="text" disabled={pending} onClick={discard}>
          {t('actions.discard')}
        </Button>
      )}
    </Stack>
  );

  return (
    <Box>
      {embedded ? (
        <Stack
          direction="row"
          spacing={1.5}
          sx={{
            alignItems: 'center',
            justifyContent: 'space-between',
            mb: 1.5,
            flexWrap: 'wrap',
            gap: 1,
          }}
        >
          <Box sx={{ minWidth: 0 }}>
            <Typography variant="subtitle1" noWrap sx={{ fontWeight: 700 }}>
              {module.name}
            </Typography>
            <Typography variant="caption" sx={{ color: 'text.secondary' }} noWrap>
              {module.description}
            </Typography>
          </Box>
          <EnabledToggle
            pending={pending}
            enabled={state.isEnabled}
            onChange={handleToggle}
            label={module.name}
          />
        </Stack>
      ) : (
        <PageHeader
          title={module.name}
          subtitle={module.description}
          guide={module && <ModuleGuide entry={module} key={module.key} />}
          actions={
            <EnabledToggle
              pending={pending}
              enabled={state.isEnabled}
              onChange={handleToggle}
              label={module.name}
            />
          }
        />
      )}

      {dirty && (
        <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
          {t('studio.switchHint')}
        </Typography>
      )}
      {status && (
        <Alert severity="success" sx={{ mb: 2 }}>
          {status}
        </Alert>
      )}
      {error && (
        <Alert
          action={<Button onClick={reload}>{t('actions.refresh')}</Button>}
          severity="error"
          sx={{ mb: 2 }}
        >
          {error}
        </Alert>
      )}

      {module.chatScoped ? (
        <>
          <Alert
            severity={
              ['moderation', 'night-mode'].includes(module.key) && !state.isEnabled
                ? 'warning'
                : 'info'
            }
            sx={{ mb: 2 }}
            action={
              module.key === 'welcome' && !state.isEnabled ? (
                <Button disabled={pending} onClick={() => handleToggle(true)}>
                  {t('guide.enableWelcome')}
                </Button>
              ) : undefined
            }
          >
            {module.key === 'night-mode'
              ? t(state.isEnabled ? 'nightMode.hint' : 'nightMode.off')
              : module.key === 'moderation'
                ? t(state.isEnabled ? 'moderation.hint' : 'moderation.off')
                : module.key === 'welcome' && !state.isEnabled
                  ? t('guide.welcomeOff')
                  : t('modules.chatScopedNote')}
          </Alert>
          <ChatModuleConfigsSection botId={botId} module={module} />
        </>
      ) : (
        <Card>
          <CardContent>
            <Stack spacing={2.5}>
              {module.key === 'business' && <Typography>{module.docs.setup[0]}</Typography>}
              <ConfigSwitchGroup
                botId={botId}
                fields={switchFields}
                values={state.config}
                onChange={setConfig}
              />

              {module.key === 'ai-assistant' && (
                <details>
                  <summary>{t('guide.moreSettings')}</summary>
                  <Stack spacing={2}>
                    {allFields
                      .filter((f) => !primaryAI.includes(f.key))
                      .map((field) => (
                        <ConfigFieldInput
                          key={field.key}
                          botId={botId}
                          field={field}
                          value={state.config[field.key]}
                          onChange={(value) => setConfig(field.key, value)}
                        />
                      ))}
                  </Stack>
                </details>
              )}
              {contentFields.length > 0 && (
                <Stack spacing={2.5}>
                  {contentFields.map((field) => (
                    <ConfigFieldInput
                      key={field.key}
                      botId={botId}
                      field={field}
                      value={state.config[field.key]}
                      onChange={(value) => setConfig(field.key, value)}
                      onUploadBusyChange={(busy) =>
                        setPendingUploads((count) => count + (busy ? 1 : -1))
                      }
                    />
                  ))}
                </Stack>
              )}

              {fields.length === 0 && (
                <Typography
                  variant="body2"
                  sx={{
                    color: 'text.secondary',
                  }}
                >
                  {t('modules.noOptions')}
                </Typography>
              )}

              <Divider />

              {actionBar}
            </Stack>
          </CardContent>
        </Card>
      )}

      {module.key === 'ai-assistant' && (
        <>
          <Button component={Link} to={`/bots/${botId}/m/ai-member-profiles`} sx={{ mb: 2 }}>
            {t('modules.ai-member-profiles.name')}
          </Button>
          <AiKnowledgeDocsManager botId={botId} />
        </>
      )}
      {module.key === 'federation' && <FederationManager botId={botId} />}
      {module.key === 'moderation' && <BlockedUsersManager botId={botId} />}
      {module.key === 'file-search' && <BackfillSection botId={botId} />}
      {module.key === 'file-search' && <FileIndexSection botId={botId} />}
    </Box>
  );
}
