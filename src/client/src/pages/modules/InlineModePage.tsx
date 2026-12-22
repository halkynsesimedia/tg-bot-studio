import { useBotModules, useChangeModule } from '../../services/modules';
import { useUnsavedGuard } from '../../hooks/useUnsavedGuard';
import ModuleGuide from '../../components/ModuleGuide';
import { useStudioForm, useFormField, z } from '../../hooks/useStudioForm';
import React, { useEffect } from 'react';
import {
  Alert,
  Box,
  Button,
  Card,
  CardContent,
  IconButton,
  MenuItem,
  Stack,
  Switch,
  TextField,
  Typography,
} from '@mui/material';
import AddIcon from '@mui/icons-material/Add';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutlined';
import InfoOutlinedIcon from '@mui/icons-material/InfoOutlined';
import { useTranslation } from 'react-i18next';

import PageHeader from '../../components/ui/PageHeader';
import { useSnackbar } from '../../context/SnackbarContext';
import type { ModuleEntry } from '../../registry/modules';
import { localizedErrorMessage } from '../../utils/errors';

const suggestionsSchema = z.object({
  suggestions: z.array(
    z.object({ title: z.string(), description: z.string().optional(), content: z.string() }),
  ),
  isEnabled: z.boolean(),
  enableAi: z.boolean(),
  cacheSeconds: z.number().finite(),
});

/** One inline quick-answer suggestion. */
interface InlineSuggestion {
  title: string;
  description?: string;
  content: string;
}

/**
 * Inline Mode page: saves quick answers served for @bot queries in any chat
 * and optionally routes unmatched queries through the AI assistant.
 * @param {object} props - Component props.
 * @param {number} props.botId - Active bot id.
 * @param {ModuleEntry} props.module - Inline mode catalog entry.
 * @returns {React.ReactElement} The page.
 */
export default function InlineModePage({
  botId,
  module,
}: {
  botId: string;
  module: ModuleEntry;
}): React.ReactElement {
  const { t } = useTranslation();
  const { showSuccess, showError } = useSnackbar();
  const modules = useBotModules(botId);
  const state = modules.data?.find((m) => m.key === module.key);
  const change = useChangeModule(botId, module.key);
  const suggestionsFormState = useStudioForm(
    () => ({
      suggestions: [] as InlineSuggestion[],
      enableAi: false,
      isEnabled: false,
      cacheSeconds: 30,
    }),
    suggestionsSchema,
  );
  const [suggestions, setSuggestions] = useFormField(suggestionsFormState, 'suggestions');
  const [enableAi, setEnableAi] = useFormField(suggestionsFormState, 'enableAi');
  const [cacheSeconds, setCacheSeconds] = useFormField(suggestionsFormState, 'cacheSeconds');
  const [isEnabled, setEnabled] = useFormField(suggestionsFormState, 'isEnabled');
  const {
    reset,
    formState: { isDirty },
  } = suggestionsFormState;
  useUnsavedGuard(isDirty);
  const error = modules.error;
  useEffect(() => {
    if (!state || isDirty) return;
    const raw = Array.isArray(state.config.suggestions) ? state.config.suggestions : [];
    reset({
      isEnabled: state.isEnabled,
      enableAi: state.config.enableAi === true,
      cacheSeconds: Number(state.config.cacheSeconds) || 30,
      suggestions: raw.map((entry) => ({
        title: String(entry?.title ?? ''),
        description: entry?.description ? String(entry.description) : undefined,
        content: String(entry?.content ?? ''),
      })),
    });
  }, [state, isDirty, reset]);
  /**
   * Updates one suggestion field locally.
   */
  function updateSuggestion(index: number, patch: Partial<InlineSuggestion>): void {
    setSuggestions((current) =>
      current.map((item, i) => (i === index ? { ...item, ...patch } : item)),
    );
  }

  /**
   * Persists the module config and hot-reloads the bot.
   * @returns {void}
   */
  const save = suggestionsFormState.handleSubmit(async (values) => {
    if (change.isPending) return;
    const cleaned = values.suggestions
      .map((item) => ({
        title: item.title.trim(),
        description: item.description?.trim() || undefined,
        content: item.content.trim(),
      }))
      .filter((item) => item.title && item.content);
    try {
      await change.mutateAsync({
        isEnabled: values.isEnabled,
        config: {
          suggestions: cleaned,
          enableAi: values.enableAi,
          cacheSeconds: values.cacheSeconds,
        },
      });
      if (JSON.stringify(values) === JSON.stringify(suggestionsFormState.getValues()))
        reset({ ...values, suggestions: cleaned });
      showSuccess(t('modules.configSaved'));
    } catch (err) {
      showError(localizedErrorMessage(err));
    }
  });
  if (!state) {
    return (
      <Box>
        <PageHeader
          title={module.name}
          guide={module && <ModuleGuide entry={module} key={module.key} />}
        />
        {error && <Alert severity="error">{error}</Alert>}
      </Box>
    );
  }

  return (
    <Box>
      <PageHeader
        title={module.name}
        subtitle={module.description}
        guide={module && <ModuleGuide entry={module} key={module.key} />}
        actions={
          <Stack
            direction="row"
            spacing={1}
            sx={{
              alignItems: 'center',
            }}
          >
            <Typography
              variant="caption"
              sx={{
                color: 'text.secondary',
              }}
            >
              {isEnabled ? t('status.enabled') : t('status.disabled')}
            </Typography>
            <Switch
              checked={isEnabled}
              onChange={(event) => setEnabled(event.target.checked)}
              slotProps={{
                input: { 'aria-label': `${module.name} ${t('status.enabled')}` },
              }}
            />
          </Stack>
        }
      />

      <Alert severity="info" icon={<InfoOutlinedIcon />} sx={{ mb: 2 }}>
        {t('inlineMode.botFatherHint')}
      </Alert>

      <Card sx={{ mb: 3 }}>
        <CardContent>
          <Stack spacing={2}>
            <Stack
              direction="row"
              sx={{
                justifyContent: 'space-between',
                alignItems: 'center',
              }}
            >
              <Typography variant="subtitle2" component="h3">
                {t('inlineMode.quickAnswers')}
              </Typography>
              <Button
                size="small"
                startIcon={<AddIcon />}
                onClick={() =>
                  setSuggestions((current) => [
                    ...current,
                    { title: '', content: '', description: undefined },
                  ])
                }
              >
                {t('inlineMode.addAnswer')}
              </Button>
            </Stack>

            {suggestions.map((suggestion, index) => (
              <Stack
                key={index}
                spacing={1}
                sx={{
                  border: '1px solid',
                  borderColor: 'divider',
                  borderRadius: 1,
                  p: 1.5,
                  position: 'relative',
                }}
              >
                <IconButton
                  size="small"
                  color="error"
                  sx={{ position: 'absolute', top: 6, right: 6 }}
                  aria-label={t('actions.delete')}
                  onClick={() => setSuggestions((current) => current.filter((_, i) => i !== index))}
                >
                  <DeleteOutlineIcon fontSize="small" />
                </IconButton>
                <TextField
                  size="small"
                  fullWidth
                  label={t('inlineMode.title')}
                  value={suggestion.title}
                  onChange={(event) => updateSuggestion(index, { title: event.target.value })}
                />
                <TextField
                  size="small"
                  fullWidth
                  label={t('inlineMode.description')}
                  value={suggestion.description ?? ''}
                  onChange={(event) => updateSuggestion(index, { description: event.target.value })}
                />
                <TextField
                  size="small"
                  fullWidth
                  multiline
                  minRows={2}
                  label={t('inlineMode.content')}
                  value={suggestion.content}
                  onChange={(event) => updateSuggestion(index, { content: event.target.value })}
                  helperText={t('inlineMode.contentHelp')}
                />
              </Stack>
            ))}
            {suggestions.length === 0 && (
              <Typography
                variant="body2"
                sx={{
                  color: 'text.secondary',
                }}
              >
                {t('inlineMode.noAnswers')}
              </Typography>
            )}
          </Stack>
        </CardContent>
      </Card>

      <Card>
        <CardContent>
          <Stack spacing={2}>
            <Stack
              direction="row"
              sx={{
                justifyContent: 'space-between',
                alignItems: 'center',
              }}
            >
              <Box>
                <Typography variant="body2">{t('inlineMode.enableAi')}</Typography>
                <Typography
                  variant="caption"
                  sx={{
                    color: 'text.secondary',
                  }}
                >
                  {t('inlineMode.enableAiHelp')}
                </Typography>
              </Box>
              <Switch
                checked={enableAi}
                onChange={(event) => setEnableAi(event.target.checked)}
                slotProps={{
                  input: { 'aria-label': t('inlineMode.enableAi') },
                }}
              />
            </Stack>
            <details>
              <summary>{t('guide.moreSettings')}</summary>
              <TextField
                select
                size="small"
                sx={{ maxWidth: 220 }}
                label={t('inlineMode.cacheSeconds')}
                value={String(cacheSeconds)}
                onChange={(event) => setCacheSeconds(Number(event.target.value))}
              >
                {[1, 10, 30, 60, 120, 300].map((value) => (
                  <MenuItem key={value} value={String(value)}>
                    {value}
                  </MenuItem>
                ))}
              </TextField>
            </details>
            <Box>
              <Button variant="contained" onClick={save} disabled={change.isPending || !isDirty}>
                {t('actions.save')}
              </Button>
            </Box>
          </Stack>
        </CardContent>
      </Card>
    </Box>
  );
}
