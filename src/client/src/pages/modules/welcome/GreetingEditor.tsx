import { Alert, Box, Button, Paper, Stack, TextField, Typography } from '@mui/material';
import { useTranslation } from 'react-i18next';
import { greetings, type Greeting } from '../../../../../server/modules/welcome/message';
import { useResource } from '../../../services/query';
import { uploadReferenceId, type UploadedFile } from '../../../services/upload';
import { Composer } from '../broadcast/Composer';
import { draftField, greetingDraft, visibleGreeting, type GreetingDraft } from './draft';
import { ConfigFieldInput } from '../../../components/ConfigFieldInput';
import type { ConfigField } from '../../../registry/modules';

export function GreetingEditor({
  botId,
  kind,
  config,
  fields,
  setField,
  uploading,
}: {
  botId: string;
  kind: Greeting;
  config: Record<string, unknown>;
  fields: ConfigField[];
  setField: (k: string, value: unknown) => void;
  uploading: (v: boolean) => void;
}) {
  const { t } = useTranslation();
  const spec = greetings[kind];
  const field = fields.find((f) => f.key === spec.enabled)!;
  const label = fields.find((f) => f.key === spec.text)!.label;
  const old =
    !config[spec.message] && !config[draftField(kind)] ? String(config[spec.media] ?? '') : '';
  const id = uploadReferenceId(old);
  const upload = useResource<UploadedFile>(id ? '/api/uploads/' + id : null);
  const draft = greetingDraft(config, kind, upload.data ?? undefined);
  const visible = visibleGreeting(draft);
  const update = (patch: Partial<GreetingDraft>) =>
    setField(draftField(kind), (previous: GreetingDraft | undefined) => ({
      ...(previous ?? draft),
      ...patch,
    }));
  return (
    <Paper
      component="section"
      aria-label={label}
      variant="outlined"
      sx={{ p: { xs: 1.5, sm: 2.25 }, minWidth: 0 }}
    >
      <Stack spacing={2}>
        <ConfigFieldInput
          botId={botId}
          field={field}
          value={config[spec.enabled]}
          onChange={(v) => setField(spec.enabled, v)}
        />
        {upload.loading ? (
          <Typography>{t('common.loading')}</Typography>
        ) : old.startsWith('data:') || upload.error ? (
          <Alert
            severity="info"
            action={
              <Button onClick={() => setField(spec.media, '')}>
                {t('greetingEditor.replace')}
              </Button>
            }
          >
            {upload.error || t('greetingEditor.legacy')}
          </Alert>
        ) : (
          <>
            <Composer
              botId={botId}
              value={visible}
              uploading={uploading}
              chatType="group"
              update={update}
              greetingLabel={label}
            />
            {kind === 'welcome' && draft.mode === 'text' && draft === visible && (
              <Button
                sx={{ alignSelf: 'flex-start' }}
                onClick={() => update({ messageText: t('guide.greeting') })}
              >
                {t('guide.example')}
              </Button>
            )}
            {draft !== visible && draft.messageText.trim() && (
              <Typography variant="caption" color="text.secondary">
                {t('greetingEditor.omitted')}
              </Typography>
            )}
            <Box component="details" open={!!draft.thread || !!draft.live}>
              <summary>{t('greetingEditor.routing')}</summary>
              <Stack spacing={2} sx={{ mt: 2 }}>
                <TextField
                  size="small"
                  label={t('tg.thread')}
                  value={draft.thread}
                  onChange={(e) => update({ thread: e.target.value })}
                  helperText={t('greetingEditor.topic')}
                />
                {draft.mode === 'location' && (
                  <TextField
                    size="small"
                    label={t('tg.live')}
                    value={draft.live}
                    onChange={(e) => update({ live: e.target.value })}
                  />
                )}
              </Stack>
            </Box>
          </>
        )}
      </Stack>
    </Paper>
  );
}
