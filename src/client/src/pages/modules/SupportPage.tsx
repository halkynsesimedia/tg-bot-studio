import { useBotModules } from '../../services/modules';
import { SupportAvatar } from './support/SupportAvatar';
import { FormProvider } from 'react-hook-form';
import { ReplyEditor } from './support/ReplyEditor';
import ModuleGuide from '../../components/ModuleGuide';
import { useStudioForm, useFormField, z } from '../../hooks/useStudioForm';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, Box, Button, Card, CardContent, Chip, Stack, Typography } from '@mui/material';
import { useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { read, command } from '../../services/query';
import PageHeader from '../../components/ui/PageHeader';
import { useSnackbar } from '../../context/SnackbarContext';
import { formatDateTime } from '../../utils/format';
import ModuleConfigPage from '../ModuleConfigPage';
import { useLiveStream } from '../../hooks/useLiveStream';
import { operationId } from '../../utils/operationId';
import { useResource } from '../../services/query';
import type { ModuleEntry } from '../../registry/modules';
import { localizedErrorMessage } from '../../utils/errors';

import { Threads } from './support/Threads';
import type { SupportThread, ThreadAction } from './support/threadList';
import { MessageBubble, type SupportMessage } from './support/MessageBubble';
import { draftSchema, type ReplyDrafts, validation, empty, payload } from './support/draft';
import { discardUploads } from './composer/Attachments';

const draftsSchema = z.object({
  drafts: z.record(z.string(), z.string()),
  options: z.record(z.string(), draftSchema),
});
function restore<T>(key: string, schema: z.ZodType<T>) {
  try {
    return schema.parse(JSON.parse(sessionStorage.getItem(key) ?? '{}'));
  } catch {
    return {} as T;
  }
}
/**
 * Open AI→Human escalation row.
 */
interface Escalation {
  telegramId: number;
  escalatedAt: string;
  senderName: string | null;
  lastMessage: string | null;
}

/**
 * Forum Topics Support Desk page: configuration card plus an auto-refreshing
 * inbox of conversation threads and messages with live web reply capability
 * and AI Copilot draft assistance.
 */
export default function SupportPage({
  botId,
  module,
}: {
  botId: string;
  module: ModuleEntry;
}): React.ReactElement {
  const { t } = useTranslation();
  const { showSuccess, showError } = useSnackbar();
  const settings = useResource<{ allowedGroupId?: string }>(`/api/bots/${botId}/settings`);
  const support = useBotModules(botId).data?.find((entry) => entry.key === 'support');
  const config = support?.config;
  const needsGroup =
    support?.isEnabled && config?.groupReplies === true && !(Number(config.adminChatId) < 0);
  const restricted =
    settings.data?.allowedGroupId &&
    support?.isEnabled &&
    (config?.allowRestrictedSupport !== true || config?.groupReplies !== true);
  const [advanced, setAdvanced] = useState(false);
  const [params, setParams] = useSearchParams();
  const selectedUser =
    z.coerce.number().int().positive().safeParse(params.get('person')).data ?? null;
  const setSelectedUser = useCallback(
    (id: number | null) => {
      setAdvanced(false);
      setParams((current) => {
        current = new URLSearchParams(current);
        if (id) current.set('person', String(id));
        else current.delete('person');
        return current;
      });
    },
    [setParams],
  );
  const [error, setError] = useState<string | null>(null);
  const storageKey = 'studio-support-drafts/' + botId;
  const draftsFormState = useStudioForm<ReplyDrafts>(
    () => ({
      drafts: restore(storageKey, draftsSchema.shape.drafts),
      options: restore(storageKey + '/options', draftsSchema.shape.options),
    }),
    draftsSchema,
  );
  const [options, setOptions] = useFormField(draftsFormState, 'options');
  useEffect(() => {
    sessionStorage.setItem(storageKey + '/options', JSON.stringify(options));
  }, [options, storageKey]);
  const [drafts, setDrafts] = useFormField(draftsFormState, 'drafts');
  useEffect(() => {
    sessionStorage.setItem(storageKey, JSON.stringify(drafts));
  }, [storageKey, drafts]);
  const draftKey = botId + '/' + selectedUser;
  const replyText = drafts[draftKey] ?? '';
  const [changing, setChanging] = useState(false);
  const [sending, setSending] = useState(false);
  const [copilotLoading, setCopilotLoading] = useState(false);

  // Escalations load through the standard hook so failures surface with a
  // retry instead of silently hiding open escalations.
  const {
    data: escalationsData,
    error: escalationsError,
    reload: reloadEscalations,
  } = useResource<Escalation[]>(`/api/bots/${botId}/support/escalations`);
  const escalations = escalationsData ?? [];

  const base = `/api/bots/${botId}/support/`;
  const threadsQuery = useResource<SupportThread[]>(base + 'threads');
  const messagesQuery = useResource<SupportMessage[]>(
    base + (selectedUser ? `threads/${selectedUser}/messages` : 'messages?limit=100'),
  );
  const threads = threadsQuery.data ?? [],
    messages = messagesQuery.data ?? [];
  const currentThread = threads.find((person) => person.telegram_id === selectedUser);
  const recipient = currentThread?.sender_name || String(selectedUser ?? '');
  const listError = threadsQuery.error ?? messagesQuery.error;
  const listReady = threadsQuery.data !== null && messagesQuery.data !== null;
  const { reload: reloadThreads } = threadsQuery;
  const { reload: reloadMessages } = messagesQuery;
  const loadData = useCallback(() => {
    reloadThreads();
    reloadMessages();
  }, [reloadThreads, reloadMessages]);
  const titleRef = useRef<HTMLHeadingElement>(null);
  const lastThread = useRef<number | null>(null);
  const selectThread = useCallback(
    (id: number) => {
      lastThread.current = id;
      setSelectedUser(id);
    },
    [setSelectedUser],
  );
  useEffect(() => {
    if (!listReady) return;
    if (selectedUser && window.matchMedia('(max-width:899px)').matches) titleRef.current?.focus();
    if (!selectedUser && lastThread.current)
      document.getElementById('thread-' + lastThread.current)?.focus();
  }, [listReady, selectedUser]);
  /** Refetches everything (threads, messages, escalations). */
  const refreshAll = useCallback((): void => {
    loadData();
    reloadEscalations();
  }, [loadData, reloadEscalations]);

  // SSE pings trigger an instant refetch; the slow interval is a backstop.
  useLiveStream('support', botId, refreshAll);

  useEffect(() => {
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        refreshAll();
      }
    }, 15000);
    return () => {
      window.clearInterval(timer);
    };
  }, [refreshAll]);

  const visible = selectedUser
    ? messages.filter((message) => message.telegram_id === selectedUser)
    : messages;

  const stream = useRef<HTMLDivElement>(null);
  const follow = useRef(true);
  const newest = visible[0]?.id;
  useEffect(() => {
    follow.current = true;
  }, [selectedUser]);
  useEffect(() => {
    if (stream.current && follow.current) stream.current.scrollTop = stream.current.scrollHeight;
  }, [newest, selectedUser]);
  const opened = useRef<string | null>(null);
  useEffect(() => {
    if (!selectedUser) {
      opened.current = null;
      return;
    }
    if (!currentThread || !listReady || opened.current === draftKey) return;
    if (!visible.some((m) => m.id === currentThread.latest_id)) return;
    opened.current = draftKey;
    if (!currentThread.unread) return;
    void command(base + 'threads/action', {
      method: 'POST',
      body: JSON.stringify({
        action: 'read',
        threads: [{ telegramId: selectedUser, latestId: currentThread.latest_id }],
      }),
    }).catch((err) => {
      showError(localizedErrorMessage(err));
      reloadThreads();
    });
  }, [base, currentThread, draftKey, listReady, selectedUser, visible, showError, reloadThreads]);

  async function changeThreads(action: ThreadAction, rows: SupportThread[]) {
    if (changing || !rows.length) return false;
    setChanging(true);
    try {
      const ids = rows.map((row) => ({ telegramId: row.telegram_id, latestId: row.latest_id }));
      await command(base + 'threads/action', {
        method: 'POST',
        body: JSON.stringify({ action, threads: ids }),
      });
      if (action === 'delete') {
        const keys = ids.map((row) => botId + '/' + row.telegramId);
        for (const key of keys) {
          discardUploads(options[key]?.files ?? []);
          sessionStorage.removeItem('studio-delivery/support/' + key);
          sessionStorage.removeItem('studio-support-advanced/' + key);
        }
        function clean<T>(previous: Record<string, T>) {
          const next = { ...previous };
          for (const key of keys) delete next[key];
          return next;
        }
        setOptions(clean);
        setDrafts(clean);
        if (keys.includes(draftKey)) setSelectedUser(null);
      }
      showSuccess(t('support.updated', { count: rows.length }));
      return true;
    } catch (err) {
      showError(localizedErrorMessage(err));
      refreshAll();
      return false;
    } finally {
      setChanging(false);
    }
  }

  const composeReply = (m: SupportMessage, summary: string) => {
    setAdvanced(false);
    const key = botId + '/' + m.telegram_id;
    setOptions((all) => ({
      ...all,
      [key]: { ...(all[key] ?? empty), reply: { id: m.id, summary } },
    }));
    if (!selectedUser) setSelectedUser(m.telegram_id);
    requestAnimationFrame(() => document.getElementById('support-draft')?.focus());
  };
  const handleSendReply = async (): Promise<void> => {
    const current = options[draftKey] ?? empty;
    if (!selectedUser || validation(current, replyText) || sending) return;
    const body = payload(current, replyText);
    const fingerprint = JSON.stringify(body);
    const key = 'studio-delivery/support/' + draftKey;
    const previous = JSON.parse(sessionStorage.getItem(key) ?? 'null') as {
      fingerprint?: string;
      text?: string;
      id: string;
    } | null;

    const plain = !body.files.length && !body.replyTo && !body.link && !body.silent && !body.extra;
    const requestId =
      previous && (previous.fingerprint === fingerprint || (plain && previous.text === body.text))
        ? previous.id
        : operationId();
    sessionStorage.setItem(key, JSON.stringify({ fingerprint, id: requestId }));
    const delivered = () => {
      sessionStorage.removeItem(key);
      discardUploads(current.files);
      setOptions((all) => {
        const latest = all[draftKey] ?? empty;
        const next = { ...all };
        if (JSON.stringify(latest) === JSON.stringify(current)) delete next[draftKey];
        else
          next[draftKey] = {
            ...latest,
            files: latest.files.filter((f) => !current.files.some((sent) => sent.id === f.id)),
          };
        return next;
      });
      follow.current = true;
      setDrafts((previous) =>
        previous[draftKey] === replyText ? { ...previous, [draftKey]: '' } : previous,
      );
      refreshAll();
    };
    setSending(true);
    setError(null);
    try {
      await command(`/api/bots/${botId}/support/reply`, {
        method: 'POST',
        body: JSON.stringify({ telegramId: selectedUser, ...body, requestId }),
      });
      delivered();
    } catch (err: unknown) {
      const receipt = await read<{ state: string }>(
        `/api/bots/${botId}/support/reply/${requestId}`,
      ).catch(() => null);
      if (receipt?.state === 'sent') delivered();
      else
        setError(
          receipt?.state === 'pending' || !receipt
            ? t('errors.DELIVERY_UNCONFIRMED')
            : localizedErrorMessage(err),
        );
    } finally {
      setSending(false);
    }
  };

  const handleCopilotDraft = async (): Promise<void> => {
    if (!selectedUser || copilotLoading) return;
    setCopilotLoading(true);
    setError(null);
    try {
      const res = await command<{ draft: string }>(`/api/bots/${botId}/support/copilot/draft`, {
        method: 'POST',
        body: JSON.stringify({ telegramId: selectedUser }),
      });
      if (res?.draft) {
        setDrafts((previous) =>
          (previous[draftKey] ?? '') === replyText
            ? { ...previous, [draftKey]: res.draft }
            : previous,
        );
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setCopilotLoading(false);
    }
  };

  const handleResolveEscalation = async (telegramId: number): Promise<void> => {
    try {
      await command(`/api/bots/${botId}/support/escalations/${telegramId}/resolve`, {
        method: 'POST',
      });
      showSuccess(t('support.resolved'));
      reloadEscalations();
    } catch (err: unknown) {
      showError(localizedErrorMessage(err));
    }
  };

  return (
    <Box>
      <PageHeader
        title={module.name}
        subtitle={module.description}
        guide={module && <ModuleGuide entry={module} key={module.key} />}
      />
      {(error || escalationsError) && (
        <Alert severity="error" sx={{ mb: 2 }}>
          {error ?? escalationsError}
        </Alert>
      )}

      {(needsGroup || restricted) && (
        <Alert severity="warning" sx={{ mb: 2 }}>
          {needsGroup ? t('errors.SUPPORT_GROUP_REQUIRED') : t('support.restricted')}
        </Alert>
      )}
      <Box component="details" sx={{ mb: 3 }}>
        <summary>{t('modules.settings')}</summary>
        <ModuleConfigPage botId={botId} module={module} embedded={true} />
      </Box>

      {escalations.length > 0 && (
        <Card sx={{ mb: 3, borderColor: 'warning.main', borderWidth: 1, borderStyle: 'solid' }}>
          <CardContent>
            <Typography
              variant="subtitle2"
              component="h3"
              sx={{
                fontWeight: 700,
                mb: 0.5,
              }}
            >
              🚨 {t('support.escalations')} ({escalations.length})
            </Typography>
            <Typography
              variant="caption"
              sx={{
                color: 'text.secondary',
                display: 'block',
                mb: 1.5,
              }}
            >
              {t('support.escalationsHint')}
            </Typography>
            <Stack spacing={1}>
              {escalations.map((escalation) => (
                <Stack
                  key={escalation.telegramId}
                  direction={{ xs: 'column', sm: 'row' }}
                  spacing={1}
                  sx={{
                    alignItems: { sm: 'center' },
                    justifyContent: 'space-between',
                  }}
                >
                  <Box sx={{ minWidth: 0 }}>
                    <Typography
                      variant="body2"
                      noWrap
                      sx={{
                        fontWeight: 600,
                      }}
                    >
                      {escalation.senderName ??
                        t('support.userFallback', { id: escalation.telegramId })}
                      <Typography
                        variant="caption"
                        sx={{
                          color: 'text.secondary',
                          ml: 1,
                        }}
                      >
                        {t('support.escalatedAt')}: {formatDateTime(escalation.escalatedAt)}
                      </Typography>
                    </Typography>
                    {escalation.lastMessage && (
                      <Typography
                        variant="caption"
                        noWrap
                        sx={{
                          color: 'text.secondary',
                          display: 'block',
                        }}
                      >
                        {escalation.lastMessage}
                      </Typography>
                    )}
                  </Box>
                  <Stack
                    direction="row"
                    spacing={1}
                    sx={{
                      flexShrink: 0,
                    }}
                  >
                    <Button
                      size="small"
                      variant="outlined"
                      onClick={() => setSelectedUser(escalation.telegramId)}
                    >
                      {t('support.threadTitle', { id: escalation.telegramId })}
                    </Button>
                    <Button
                      size="small"
                      variant="contained"
                      color="success"
                      onClick={() => void handleResolveEscalation(escalation.telegramId)}
                    >
                      {t('support.resolve')}
                    </Button>
                  </Stack>
                </Stack>
              ))}
            </Stack>
          </CardContent>
        </Card>
      )}

      {!listReady && !listError && <Typography role="status">{t('common.loading')}</Typography>}
      {listError && (
        <Alert
          severity={listReady ? 'warning' : 'error'}
          action={<Button onClick={refreshAll}>{t('actions.refresh')}</Button>}
        >
          {t('ux.listFailed')}
        </Alert>
      )}
      {(listReady || (selectedUser && threadsQuery.data)) && (
        <Stack
          direction={{ xs: 'column', md: 'row' }}
          spacing={2}
          sx={{
            alignItems: 'stretch',
          }}
        >
          {/* Threads list */}
          <Card
            sx={{
              display: { xs: selectedUser ? 'none' : 'block', md: 'block' },
              width: { xs: '100%', md: 328, lg: 360 },
              position: 'relative',
              minHeight: { md: 620 },
              flexShrink: 0,
            }}
          >
            <CardContent
              sx={{
                position: { md: 'absolute' },
                '&:last-child': { pb: 1.5 },
                inset: 0,
                display: 'flex',
                flexDirection: 'column',
                minHeight: 0,
              }}
            >
              <Threads
                key={botId}
                botId={botId}
                disabled={changing || sending || copilotLoading}
                change={changeThreads}
                threads={threads}
                selected={selectedUser}
                select={selectThread}
              />
            </CardContent>
          </Card>

          {/* Messages and Web Reply Composer */}
          <Card
            sx={{
              flexGrow: 1,
              minWidth: 0,
              display: !selectedUser && !threads.length && !messages.length ? 'none' : 'flex',
              flexDirection: 'column',
            }}
          >
            <CardContent
              sx={{ minWidth: 0, flexGrow: 1, display: 'flex', flexDirection: 'column' }}
            >
              <Stack
                direction="row"
                sx={{
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  mb: 2,
                }}
              >
                <Stack direction="row" sx={{ minWidth: 0, alignItems: 'center', gap: 1.25, mr: 1 }}>
                  {selectedUser && (
                    <SupportAvatar botId={botId} id={selectedUser} name={recipient} size={42} />
                  )}
                  <Box sx={{ minWidth: 0 }}>
                    <Typography
                      ref={titleRef}
                      tabIndex={-1}
                      variant="subtitle2"
                      component="h3"
                      noWrap
                    >
                      {selectedUser ? recipient : t('support.allMessages')}
                    </Typography>
                    {selectedUser && (
                      <Typography variant="caption" color="text.secondary">
                        #{selectedUser}
                        {currentThread?.read_at &&
                          ' · ' +
                            t('support.sort.read_at') +
                            ' ' +
                            formatDateTime(currentThread.read_at)}
                      </Typography>
                    )}
                  </Box>
                </Stack>
                {selectedUser && (
                  <Chip
                    size="small"
                    label={t('support.clearFilter')}
                    sx={{ flexShrink: 0 }}
                    onClick={() => setSelectedUser(null)}
                  />
                )}
              </Stack>

              {/* Message bubble stream */}
              <Stack
                ref={stream}
                onScroll={(e) => {
                  const el = e.currentTarget;
                  follow.current = el.scrollHeight - el.scrollTop - el.clientHeight < 48;
                }}
                tabIndex={0}
                role="region"
                aria-label={t('support.allMessages')}
                spacing={1}
                sx={{
                  flexGrow: 1,
                  maxHeight: { xs: '35dvh', md: 450 },
                  overflowY: 'auto',
                  p: 1.5,
                  bgcolor: (th) =>
                    th.palette.mode === 'dark' ? 'rgba(0,0,0,0.2)' : 'rgba(0,0,0,0.02)',
                  borderRadius: 2,
                  mb: 2,
                }}
              >
                {visible
                  .slice()
                  .reverse()
                  .map((message) => (
                    <MessageBubble
                      key={message.id}
                      message={message}
                      base={base}
                      refresh={refreshAll}
                      onReply={(summary) => composeReply(message, summary)}
                      quoted={
                        message.telegram?.replyTo
                          ? visible.find(
                              (row) =>
                                row.telegram_id === message.telegram_id &&
                                row.user_message_id === message.telegram?.replyTo,
                            )
                          : undefined
                      }
                    />
                  ))}
                {visible.length === 0 && (
                  <Typography
                    variant="body2"
                    align="center"
                    sx={{
                      color: 'text.secondary',
                      py: 4,
                    }}
                  >
                    {selectedUser ? t('support.noMessages') : t('common.empty')}
                  </Typography>
                )}
              </Stack>

              {/* Web Reply Box (Enabled when a conversation is selected) */}
              {selectedUser ? (
                <FormProvider {...draftsFormState}>
                  <ReplyEditor
                    botId={botId}
                    key={draftKey}
                    draftKey={draftKey}
                    recipient={recipient}
                    telegramId={selectedUser}
                    advanced={advanced}
                    setAdvanced={setAdvanced}
                    sending={sending || changing}
                    copilotLoading={copilotLoading}
                    onSend={handleSendReply}
                    onSuggest={handleCopilotDraft}
                  />
                </FormProvider>
              ) : (
                <Box
                  sx={{ p: 2, textAlign: 'center', bgcolor: 'background.default', borderRadius: 2 }}
                >
                  <Typography
                    variant="body2"
                    sx={{
                      color: 'text.secondary',
                    }}
                  >
                    {t('support.selectConversationHint')}
                  </Typography>
                </Box>
              )}
            </CardContent>
          </Card>
        </Stack>
      )}
    </Box>
  );
}
