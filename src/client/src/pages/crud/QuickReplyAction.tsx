import { useState } from 'react';
import {
  Alert,
  Box,
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Stack,
  TextField,
  Typography,
} from '@mui/material';
import { useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useStudioForm, useFormField, z } from '../../hooks/useStudioForm';
import { command, useResource } from '../../services/query';
import { localizedErrorMessage } from '../../utils/errors';
import { useUnsavedGuard } from '../../hooks/useUnsavedGuard';
import { LoadingState } from '../../components/ui/Feedback';
import ConfirmDialog from '../../components/ui/ConfirmDialog';

const questionSchema = z.object({ question: z.string(), reply: z.string() });

interface Rule {
  id: string;
  command: string;
  matchMode?: string;
  responseText: string;
  isActive: number;
}

export function QuickReplyAction({ botId, onEnabled }: { botId: string; onEnabled: () => void }) {
  const { t } = useTranslation();
  const [params, setParams] = useSearchParams();
  const [open, setOpen] = useState(false);
  const ruleId = params.get('rule');
  const linked = Boolean(ruleId) || params.get('reply') === 'new';

  // Normal toolbar actions stay local so an unsaved /start draft can stay open.
  // Onboarding links keep the saved rule addressable across a reload.
  function updateLink(id?: string) {
    if (!linked) return;
    const next = new URLSearchParams(params);
    next.delete('reply');
    next.delete('rule');
    if (id) next.set('rule', id);
    setParams(next, { replace: true });
  }

  return (
    <>
      <Button onClick={() => setOpen(true)} aria-haspopup="dialog">
        {t('guide.reply')}
      </Button>
      {(open || linked) && (
        <QuickReplyDialog
          botId={botId}
          ruleId={ruleId}
          onSaved={updateLink}
          linked={linked}
          onEnabled={onEnabled}
          onClose={() => {
            setOpen(false);
            updateLink();
          }}
        />
      )}
    </>
  );
}

function QuickReplyDialog({
  botId,
  ruleId,
  linked,
  onEnabled,
  onSaved,
  onClose,
}: {
  botId: string;
  ruleId: string | null;
  linked: boolean;
  onEnabled: () => void;
  onSaved: (id: string) => void;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const [discard, setDiscard] = useState(false);
  const base = '/api/bots/' + botId;
  const rules = useResource<Rule[]>(base + '/autoresponders');
  const settings = useResource<{ allowedGroupId?: string }>(base + '/settings');
  const modules = useResource<{ key: string; isEnabled: boolean }[]>(base + '/modules');
  const [created, setCreated] = useState<Rule | null>(null);
  const id = ruleId || created?.id;
  const rule = id
    ? created?.id === id
      ? created
      : rules.data?.find((row) => row.id === id)
    : null;
  const questionFormState = useStudioForm(() => ({ question: '', reply: '' }), questionSchema);
  const [question, setQuestion] = useFormField(questionFormState, 'question');
  const [reply, setReply] = useFormField(questionFormState, 'reply');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState<{ text: string; unmatched?: boolean } | null>(null);
  const dirty = !id && Boolean(question || reply);
  useUnsavedGuard(dirty && !busy);
  function close() {
    if (busy) return;
    // Closing a deep link already goes through the router navigation guard.
    if (dirty && !linked) setDiscard(true);
    else onClose();
  }
  const enabled = modules.data?.some((m) => m.key === 'autoresponder' && m.isEnabled);
  const ready =
    rules.data &&
    modules.data &&
    settings.data &&
    !modules.error &&
    !rules.error &&
    !settings.error;
  async function test() {
    if (!ready || busy) return;
    setBusy(true);
    setError('');
    setResult(null);
    try {
      let saved = rule;
      if (!saved) {
        const triggerText = question.trim();
        if (
          rules.data?.some((row) =>
            (row.matchMode === 'literal' ? [row.command] : row.command.split(/[,;]/)).some(
              (trigger) => trigger.trim().toLowerCase() === triggerText.toLowerCase(),
            ),
          )
        ) {
          setError(t('guide.duplicate'));
          return;
        }
        saved = await command<Rule>(base + '/autoresponders', {
          method: 'POST',
          body: JSON.stringify({
            command: triggerText,
            responseText: reply.trim(),
            matchMode: 'literal',
          }),
        });
        setCreated(saved);
        onSaved(saved.id);
        localStorage.setItem('studio-first-rule-' + botId, saved.id);
      }
      if (!enabled) {
        await command(base + '/modules/autoresponder', {
          method: 'PUT',
          body: JSON.stringify({ isEnabled: true }),
        });
        onEnabled();
      }
      const response = await command<{ text: string; unmatched?: boolean }>(
        base + '/simulator/send',
        {
          method: 'POST',
          body: JSON.stringify({
            message: saved.command,
            chatType: settings.data?.allowedGroupId ? 'supergroup' : 'private',
          }),
        },
      );
      setResult(response);
      if (!response.unmatched && response.text === saved.responseText) {
        localStorage.setItem('studio-first-reply-tested-' + botId, '1');
      }
    } catch (err) {
      setError(localizedErrorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <Dialog open onClose={close} maxWidth="sm" fullWidth aria-labelledby="quick-reply-title">
        <DialogTitle id="quick-reply-title">{t(id ? 'guide.retest' : 'guide.reply')}</DialogTitle>
        <DialogContent dividers>
          <Stack spacing={2}>
            {(error || rules.error || modules.error || settings.error) && (
              <Alert
                severity="error"
                action={
                  <Button
                    onClick={() => {
                      settings.reload();
                      rules.reload();
                      modules.reload();
                      setError('');
                    }}
                  >
                    {t('actions.refresh')}
                  </Button>
                }
              >
                {error || rules.error || modules.error || settings.error}
              </Alert>
            )}
            {id && !rule ? (
              rules.loading ? (
                <LoadingState label={t('common.loading')} />
              ) : (
                rules.data && <Alert severity="info">{t('guide.missing')}</Alert>
              )
            ) : (
              <>
                <TextField
                  label={t('guide.question')}
                  value={rule?.command ?? question}
                  disabled={Boolean(id) || busy}
                  onChange={(e) => setQuestion(e.target.value)}
                  placeholder={t('guide.exampleQuestion')}
                />
                <TextField
                  label={t('guide.answer')}
                  value={rule?.responseText ?? reply}
                  disabled={Boolean(id) || busy}
                  multiline
                  minRows={3}
                  onChange={(e) => setReply(e.target.value)}
                  placeholder={t('guide.exampleReply')}
                />
                {!id && (
                  <Button
                    sx={{ alignSelf: 'flex-start' }}
                    disabled={busy}
                    onClick={() => {
                      setQuestion(t('guide.exampleQuestion'));
                      setReply(t('guide.exampleReply'));
                    }}
                  >
                    {t('guide.example')}
                  </Button>
                )}
                {!enabled && ready && <Alert severity="info">{t('guide.enableHint')}</Alert>}
                <Typography variant="body2" color="text.secondary">
                  {t('guide.saveHint')}
                </Typography>
                {result && (
                  <Box aria-live="polite">
                    <Alert
                      severity={
                        result.unmatched || result.text !== rule?.responseText
                          ? 'warning'
                          : 'success'
                      }
                    >
                      {t(
                        result.unmatched || result.text !== rule?.responseText
                          ? 'guide.otherReply'
                          : 'guide.tested',
                      )}
                    </Alert>
                    <Typography sx={{ mt: 2, whiteSpace: 'pre-wrap' }}>
                      {result.unmatched ? t('features.noReply') : result.text}
                    </Typography>
                  </Box>
                )}
              </>
            )}
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button variant="text" disabled={busy} onClick={close}>
            {t(id ? 'guide.manageReplies' : 'actions.cancel')}
          </Button>
          {(!id || rule) && (
            <Button
              variant="contained"
              disabled={!ready || busy || (!rule && (!question.trim() || !reply.trim()))}
              onClick={test}
            >
              {t(id ? 'guide.retest' : 'guide.saveTest')}
            </Button>
          )}
        </DialogActions>
      </Dialog>
      <ConfirmDialog
        open={discard}
        title={t('common.unsavedTitle')}
        message={t('common.unsaved')}
        confirmLabel={t('ux.leave')}
        cancelLabel={t('ux.keepEditing')}
        onCancel={() => setDiscard(false)}
        onConfirm={onClose}
      />
    </>
  );
}
