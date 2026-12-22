import { useLocalizedModule } from '../registry/localize';
import React, { useState } from 'react';
import { Alert, Box, Button, Card, CardContent, Stack, TextField, Typography } from '@mui/material';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import PageHeader from '../components/PageHeader';
import { useApi } from '../hooks/useApi';
import { useBots } from '../context/BotContext';
import { apiFetch } from '../services/api';
import { localizedErrorMessage } from '../utils/errors';
import { useUnsavedGuard } from '../hooks/useUnsavedGuard';

interface Rule {
  id: string;
  command: string;
  matchMode?: string;
  responseText: string;
  isActive: number;
}

export default function QuickReplyPage() {
  const { botId } = useParams();
  return botId ? <QuickReply key={botId} botId={botId} /> : null;
}

function QuickReply({ botId }: { botId: string }) {
  const { t } = useTranslation();
  const guide = useLocalizedModule('autoresponder');
  const { bots, refresh } = useBots();
  const [params, setParams] = useSearchParams();
  const base = '/api/bots/' + botId;
  const rules = useApi<Rule[]>(base + '/autoresponders');
  const settings = useApi<{ allowedGroupId?: string }>(base + '/settings');
  const modules = useApi<{ key: string; isEnabled: boolean }[]>(base + '/modules');
  const [created, setCreated] = useState<Rule | null>(null);
  const id = params.get('rule');
  const rule = id
    ? created?.id === id
      ? created
      : rules.data?.find((row) => row.id === id)
    : null;
  const [question, setQuestion] = useState('');
  const [reply, setReply] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState<{ text: string; unmatched?: boolean } | null>(null);
  const dirtyGuard = useUnsavedGuard(!id && !created && !busy && Boolean(question || reply));
  const enabled = modules.data?.some((m) => m.key === 'autoresponder' && m.isEnabled);
  const ready =
    rules.data &&
    modules.data &&
    settings.data &&
    !modules.error &&
    !rules.error &&
    !settings.error;
  const bot = bots.find((b) => b.id === botId);
  const path = '/bots/' + botId;

  async function test() {
    if (!ready || busy) return;
    setBusy(true);
    setError('');
    setResult(null);
    try {
      let saved = rule;
      if (!saved) {
        const command = question.trim();
        if (
          rules.data?.some((row) =>
            (row.matchMode === 'literal' ? [row.command] : row.command.split(/[,;]/)).some(
              (trigger) => trigger.trim().toLowerCase() === command.toLowerCase(),
            ),
          )
        ) {
          setError(t('guide.duplicate'));
          return;
        }
        saved = await apiFetch<Rule>(base + '/autoresponders', {
          method: 'POST',
          body: JSON.stringify({ command, responseText: reply.trim(), matchMode: 'literal' }),
        });
        setCreated(saved);
        setParams({ rule: saved.id }, { replace: true });
        localStorage.setItem('studio-first-rule-' + botId, saved.id);
        rules.reload();
      }
      if (!enabled) {
        await apiFetch(base + '/modules/autoresponder', {
          method: 'PUT',
          body: JSON.stringify({ isEnabled: true }),
        });
        modules.reload();
        refresh();
      }
      const response = await apiFetch<{ text: string; unmatched?: boolean }>(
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
    <Box sx={{ maxWidth: 720, mx: 'auto' }}>
      <PageHeader guide={guide} title={t('guide.reply')} subtitle={bot?.name} />
      <Card>
        <CardContent>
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
            {id && !rule && rules.data ? (
              <Alert severity="info">{t('guide.missing')}</Alert>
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
                <Button
                  variant="contained"
                  disabled={!ready || busy || (!rule && (!question.trim() || !reply.trim()))}
                  onClick={test}
                >
                  {t(id ? 'guide.retest' : 'guide.saveTest')}
                </Button>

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
            <Stack direction="row" sx={{ flexWrap: 'wrap' }}>
              <Button component={Link} to={path + '/m/autoresponder'}>
                {t('guide.manageReplies')}
              </Button>
              <Button component={Link} to={path}>
                {t('nav.botDashboard')}
              </Button>
            </Stack>
          </Stack>
        </CardContent>
      </Card>
      {dirtyGuard}
    </Box>
  );
}
