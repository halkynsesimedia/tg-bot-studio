import { composerFiles } from '../../../components/media/model';
import {
  Box,
  Button,
  Chip,
  CircularProgress,
  IconButton,
  InputAdornment,
  Stack,
  TextField,
} from '@mui/material';
import AutoAwesomeIcon from '@mui/icons-material/AutoAwesome';
import SendIcon from '@mui/icons-material/Send';
import { useTranslation } from 'react-i18next';
import { useFormContext, useWatch } from 'react-hook-form';

import { lazy, Suspense, useState } from 'react';
import { LinearProgress } from '@mui/material';
import Tune from '@mui/icons-material/Tune';
import MediaPicker from '../../../components/MediaPicker';

import { Alert, Typography } from '@mui/material';
import Close from '@mui/icons-material/Close';
import { Attachments, useAttachments } from '../composer/Attachments';
import { empty, validation, type ReplyDrafts, type Options } from './draft';
import { SendOptions } from './SendOptions';
const Workspace = lazy(() => import('../../telegram/Workspace'));
interface ReplyEditorProps {
  telegramId: number;
  advanced: boolean;
  setAdvanced: (value: boolean) => void;
  botId: string;
  draftKey: string;
  recipient: string;
  sending: boolean;
  copilotLoading: boolean;
  onSend: () => Promise<void>;
  onSuggest: () => Promise<void>;
}
export function ReplyEditor({
  botId,
  telegramId,
  advanced,
  setAdvanced,
  draftKey,
  recipient,
  sending,
  copilotLoading,
  onSend,
  onSuggest,
}: ReplyEditorProps) {
  const { t } = useTranslation();
  const { control, getValues, setValue, handleSubmit } = useFormContext<ReplyDrafts>();
  const replyText = useWatch({ control, name: 'drafts' })[draftKey] ?? '';
  const setReplyText = (text: string) =>
    setValue(
      'drafts',
      { ...getValues('drafts'), [draftKey]: text },
      { shouldDirty: true, shouldValidate: true },
    );
  const options = useWatch({ control, name: 'options' })[draftKey] ?? empty;
  const update = (patch: Partial<Options>) => {
    const all = getValues('options');
    setValue(
      'options',
      { ...all, [draftKey]: { ...(all[draftKey] ?? empty), ...patch } },
      { shouldDirty: true, shouldValidate: true },
    );
  };
  const { files, reply, extra } = options;
  const [library, setLibrary] = useState(false);
  const [expanded, setExpanded] = useState(
    !!(extra || options.link || options.silent || options.spoiler),
  );
  const change = (files: Options['files']) =>
    update({ files, ...(!files.length && { spoiler: false }) });
  const upload = useAttachments(botId, files, change);
  const busy = sending || !!upload.progress;
  const problem = validation(options, replyText);
  const handleSendReply = handleSubmit(() => !busy && !problem && onSend());
  const handleCopilotDraft = onSuggest;
  if (advanced)
    return (
      <Box sx={{ mt: 'auto', pt: 1.5, borderTop: 1, borderColor: 'divider' }}>
        <Suspense fallback={<LinearProgress />}>
          <Workspace
            support
            botId={botId}
            target={String(telegramId)}
            title={recipient}
            type="private"
            close={() => setAdvanced(false)}
          />
        </Suspense>
      </Box>
    );
  return (
    <Box
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault();
        if (!busy && !extra) void upload.add(Array.from(e.dataTransfer.files));
      }}
      onPaste={(e) => {
        if (e.clipboardData.files.length && !busy && !extra) {
          e.preventDefault();
          void upload.add(Array.from(e.clipboardData.files));
        }
      }}
      sx={{ mt: 'auto', pt: 1, borderTop: '1px solid', borderColor: 'divider' }}
    >
      {reply && (
        <Stack
          direction="row"
          sx={{
            borderLeft: 3,
            borderColor: 'primary.main',
            bgcolor: 'action.hover',
            pl: 1,
            mb: 1,
            alignItems: 'center',
          }}
        >
          <Typography variant="body2" noWrap sx={{ flex: 1 }}>
            {t('actions.reply')} · {reply.summary}
          </Typography>
          <IconButton
            size="small"
            disabled={sending}
            aria-label={t('actions.cancel')}
            onClick={() => update({ reply: undefined })}
          >
            <Close fontSize="small" />
          </IconButton>
        </Stack>
      )}
      <Attachments files={files} onChange={change} upload={upload} disabled={busy} />

      <Stack
        direction="row"
        useFlexGap
        sx={{
          alignItems: 'center',
          mb: 1.5,
          flexWrap: 'wrap',
          gap: 0.5,
        }}
      >
        <Button
          variant="outlined"
          size="small"
          disabled={busy || !!extra || files.length >= 10}
          onClick={() => setLibrary(true)}
        >
          {t('mediaLibrary.pickerTitle')}
        </Button>
        {library && (
          <MediaPicker
            botId={botId}
            open
            onClose={() => setLibrary(false)}
            max={10 - files.length}
            excluded={files.map((f) => f.id)}
            onPick={(assets) => change([...files, ...composerFiles(assets)])}
          />
        )}
        <Button
          size="small"
          aria-expanded={expanded}
          variant={
            expanded || extra || options.silent || options.link || options.spoiler
              ? 'outlined'
              : 'text'
          }
          onClick={() => setExpanded(!expanded)}
        >
          {t('support.more')}
        </Button>
        <Button
          variant="outlined"
          size="small"
          startIcon={<Tune />}
          disabled={busy}
          onClick={() => setAdvanced(true)}
        >
          {t('support.advanced')}
        </Button>
        {!extra && (
          <>
            <Button
              size="small"
              variant="outlined"
              color="secondary"
              startIcon={copilotLoading ? <CircularProgress size={14} /> : <AutoAwesomeIcon />}
              onClick={handleCopilotDraft}
              disabled={copilotLoading || sending}
              sx={{ textTransform: 'none', fontWeight: 600 }}
            >
              {copilotLoading ? t('support.copilotLoading') : t('support.copilot')}
            </Button>
            <Chip
              size="small"
              disabled={sending}
              label={t('support.quickHello')}
              onClick={() => setReplyText(t('support.cannedGreeting'))}
            />
            <Chip
              size="small"
              disabled={sending}
              label={t('support.quickThanks')}
              onClick={() => setReplyText(t('support.cannedThanks'))}
            />
            <Chip
              size="small"
              disabled={sending}
              label={t('support.quickEscalate')}
              onClick={() => setReplyText(t('support.cannedEscalate'))}
            />
          </>
        )}
      </Stack>

      {expanded && <SendOptions options={options} disabled={busy} update={update} />}
      {problem && problem !== 'empty' && (
        <Alert severity="warning" sx={{ mb: 1.5 }}>
          {t('support.' + problem)}
        </Alert>
      )}

      {extra && !replyText ? (
        <Button
          fullWidth
          variant="contained"
          disabled={busy || !!problem}
          onClick={() => void handleSendReply()}
          endIcon={<SendIcon />}
        >
          {t('support.kind.' + extra.kind)} · {t('ux.sendTo', { name: recipient })}
        </Button>
      ) : (
        <TextField
          id="support-draft"
          disabled={sending}
          fullWidth
          multiline
          minRows={extra ? 1 : 2}
          maxRows={5}
          size="small"
          label={t('ux.replyTo', { name: recipient })}
          placeholder={extra ? t('support.kind.' + extra.kind) : t('support.replyPlaceholder')}
          value={replyText}
          onChange={(e) => setReplyText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
              e.preventDefault();
              void handleSendReply();
            }
          }}
          helperText={t('support.replyHelper')}
          slotProps={{
            input: {
              endAdornment: (
                <InputAdornment position="end">
                  <IconButton
                    color="primary"
                    onClick={() => void handleSendReply()}
                    disabled={busy || !!problem}
                    title={t('ux.sendTo', { name: recipient })}
                    aria-label={t('ux.sendTo', { name: recipient })}
                  >
                    {sending ? <CircularProgress size={20} /> : <SendIcon />}
                  </IconButton>
                </InputAdornment>
              ),
            },
          }}
        />
      )}
    </Box>
  );
}
