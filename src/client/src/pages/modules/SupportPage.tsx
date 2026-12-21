import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Alert,
  Box,
  Button,
  Card,
  CardContent,
  Chip,
  CircularProgress,
  IconButton,
  InputAdornment,
  Stack,
  TextField,
  Typography,
} from '@mui/material';
import { useSearchParams } from 'react-router-dom';
import SendIcon from '@mui/icons-material/Send';
import AutoAwesomeIcon from '@mui/icons-material/AutoAwesome';
import { useTranslation } from 'react-i18next';
import { apiFetch } from '../../services/api';
import PageHeader from '../../components/PageHeader';
import { useSnackbar } from '../../context/SnackbarContext';
import { useModuleDocs } from '../../context/ModuleDocsContext';
import { formatDateTime } from '../../utils/format';
import ModuleConfigPage from '../ModuleConfigPage';
import { useLiveStream } from '../../hooks/useLiveStream';
import { operationId } from '../../utils/operationId';
import { useApi } from '../../hooks/useApi';
import type { ModuleEntry } from '../../registry/modules';
import { localizedErrorMessage } from '../../utils/errors';

/**
 * Support thread summary.
 */
interface SupportThread {
  telegram_id: number;
  sender_name: string | null;
  message_count: number;
  last_activity: string;
  last_message: string | null;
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
 * Support message row.
 */
interface SupportMessage {
  id: string;
  telegram_id: number;
  direction: string;
  sender_name: string | null;
  message_text: string | null;
  media_type: string;
  created_at: string;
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
  const [threads, setThreads] = useState<SupportThread[]>([]);
  const [messages, setMessages] = useState<SupportMessage[]>([]);
  const [params, setParams] = useSearchParams();
  const selectedUser = Number(params.get('person')) || null;
  const setSelectedUser = (id: number | null) => {
    setParams((current) => {
      if (id) current.set('person', String(id));
      else current.delete('person');
      return current;
    });
  };
  const [error, setError] = useState<string | null>(null);
  const storageKey = 'studio-support-drafts/' + botId;
  const [drafts, setDrafts] = useState<Record<string, string>>(() => {
    try {
      return JSON.parse(sessionStorage.getItem(storageKey) ?? '{}');
    } catch {
      return {};
    }
  });
  useEffect(() => {
    sessionStorage.setItem(storageKey, JSON.stringify(drafts));
  }, [storageKey, drafts]);
  const draftKey = botId + '/' + selectedUser;
  const replyText = drafts[draftKey] ?? '';
  const setReplyText = (text: string) =>
    setDrafts((previous) => ({ ...previous, [draftKey]: text }));
  const recipient =
    threads.find((person) => person.telegram_id === selectedUser)?.sender_name ||
    String(selectedUser ?? '');
  const [sending, setSending] = useState(false);
  const [copilotLoading, setCopilotLoading] = useState(false);
  const { openDocs } = useModuleDocs();

  // Escalations load through the standard hook so failures surface with a
  // retry instead of silently hiding open escalations.
  const {
    data: escalationsData,
    error: escalationsError,
    reload: reloadEscalations,
  } = useApi<Escalation[]>(`/api/bots/${botId}/support/escalations`, [botId]);
  const escalations = escalationsData ?? [];

  const [listError, setListError] = useState(false);
  const [listReady, setListReady] = useState(false);
  const generation = useRef(0);
  const loadData = useCallback((): void => {
    const request = ++generation.current;
    const path = selectedUser ? `threads/${selectedUser}/messages` : 'messages?limit=100';
    Promise.all([
      apiFetch<SupportThread[]>(`/api/bots/${botId}/support/threads`),
      apiFetch<SupportMessage[]>(`/api/bots/${botId}/support/${path}`),
    ])
      .then(([people, rows]) => {
        if (request !== generation.current) return;
        setThreads(people);
        setMessages(rows);
        setListReady(true);
        setListError(false);
      })
      .catch(() => {
        if (request === generation.current) setListError(true);
      });
  }, [botId, selectedUser]);

  /** Refetches everything (threads, messages, escalations). */
  const refreshAll = useCallback((): void => {
    loadData();
    reloadEscalations();
  }, [loadData, reloadEscalations]);

  // SSE pings trigger an instant refetch; the slow interval is a backstop.
  useLiveStream('support', botId, refreshAll);

  useEffect(() => {
    refreshAll();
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

  const handleSendReply = async (): Promise<void> => {
    if (!selectedUser || !replyText.trim() || sending) return;
    const key = 'studio-delivery/support/' + draftKey;
    const previous = JSON.parse(sessionStorage.getItem(key) ?? 'null') as {
      text: string;
      id: string;
    } | null;
    const text = replyText.trim();
    const requestId = previous?.text === text ? previous.id : operationId();
    sessionStorage.setItem(key, JSON.stringify({ text, id: requestId }));
    const delivered = () => {
      sessionStorage.removeItem(key);
      setDrafts((previous) =>
        previous[draftKey] === replyText ? { ...previous, [draftKey]: '' } : previous,
      );
      refreshAll();
    };
    setSending(true);
    setError(null);
    try {
      await apiFetch(`/api/bots/${botId}/support/reply`, {
        method: 'POST',
        body: JSON.stringify({ telegramId: selectedUser, text, requestId }),
      });
      delivered();
    } catch (err: unknown) {
      const receipt = await apiFetch<{ state: string }>(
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
      const res = await apiFetch<{ draft: string }>(`/api/bots/${botId}/support/copilot/draft`, {
        method: 'POST',
        body: JSON.stringify({ telegramId: selectedUser }),
      });
      if (res?.draft) {
        setReplyText(res.draft);
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setCopilotLoading(false);
    }
  };

  const handleResolveEscalation = async (telegramId: number): Promise<void> => {
    try {
      await apiFetch(`/api/bots/${botId}/support/escalations/${telegramId}/resolve`, {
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
        guide={module}
        onDocs={() => openDocs(module)}
      />
      {(error || escalationsError) && (
        <Alert severity="error" sx={{ mb: 2 }}>
          {error ?? escalationsError}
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
                      {t('support.title')}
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
          severity="error"
          action={<Button onClick={refreshAll}>{t('actions.refresh')}</Button>}
        >
          {t('ux.listFailed')}
        </Alert>
      )}
      {listReady && !listError && (
        <Stack
          direction={{ xs: 'column', md: 'row' }}
          spacing={2}
          sx={{
            alignItems: 'stretch',
          }}
        >
          {/* Threads list */}
          <Card sx={{ width: { xs: '100%', md: 320 }, flexShrink: 0 }}>
            <CardContent>
              <Typography variant="subtitle2" sx={{ mb: 1 }} component="h3">
                {t('support.conversations', { count: threads.length })}
              </Typography>
              <Stack spacing={1} sx={{ maxHeight: 600, overflowY: 'auto', pr: 0.5 }}>
                {threads.map((thread) => (
                  <Box
                    key={thread.telegram_id}
                    component="button"
                    type="button"
                    onClick={() => setSelectedUser(thread.telegram_id)}
                    sx={{
                      p: 1.25,
                      textAlign: 'left',
                      color: 'inherit',
                      borderRadius: 1.5,
                      cursor: 'pointer',
                      border: '1px solid',
                      borderColor: selectedUser === thread.telegram_id ? 'primary.main' : 'divider',
                      bgcolor:
                        selectedUser === thread.telegram_id
                          ? 'action.selected'
                          : 'background.paper',
                      '&:hover': { bgcolor: 'action.hover' },
                    }}
                  >
                    <Typography
                      variant="body2"
                      noWrap
                      sx={{
                        fontWeight: 600,
                      }}
                    >
                      {thread.sender_name ?? t('support.userFallback', { id: thread.telegram_id })}
                    </Typography>
                    <Typography
                      variant="caption"
                      noWrap
                      sx={{
                        color: 'text.secondary',
                        display: 'block',
                      }}
                    >
                      {thread.last_message ?? t('support.mediaPlaceholder')}
                    </Typography>
                    <Typography
                      variant="caption"
                      sx={{
                        color: 'text.secondary',
                      }}
                    >
                      {t('support.msgsCount', { count: thread.message_count })} •{' '}
                      {formatDateTime(thread.last_activity)}
                    </Typography>
                  </Box>
                ))}
                {threads.length === 0 && (
                  <Typography
                    variant="body2"
                    sx={{
                      color: 'text.secondary',
                    }}
                  >
                    {t('common.empty')}
                  </Typography>
                )}
              </Stack>
            </CardContent>
          </Card>

          {/* Messages and Web Reply Composer */}
          <Card sx={{ flexGrow: 1, minWidth: 0, display: 'flex', flexDirection: 'column' }}>
            <CardContent sx={{ flexGrow: 1, display: 'flex', flexDirection: 'column' }}>
              <Stack
                direction="row"
                sx={{
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  mb: 2,
                }}
              >
                <Typography variant="subtitle2" component="h3">
                  {selectedUser ? recipient : t('support.allMessages')}
                </Typography>
                {selectedUser && (
                  <Chip
                    size="small"
                    label={t('support.clearFilter')}
                    onClick={() => setSelectedUser(null)}
                  />
                )}
              </Stack>

              {/* Message bubble stream */}
              <Stack
                tabIndex={0}
                role="region"
                aria-label={t('support.allMessages')}
                spacing={1}
                sx={{
                  flexGrow: 1,
                  maxHeight: 450,
                  overflowY: 'auto',
                  p: 1.5,
                  bgcolor: (th) =>
                    th.palette.mode === 'dark' ? 'rgba(0,0,0,0.2)' : 'rgba(0,0,0,0.02)',
                  borderRadius: 2,
                  mb: 2,
                }}
              >
                {visible.slice(0, 150).map((message) => (
                  <Box
                    key={message.id}
                    sx={{
                      alignSelf: message.direction === 'out' ? 'flex-end' : 'flex-start',
                      maxWidth: '80%',
                      p: 1.5,
                      borderRadius: 2,
                      bgcolor: message.direction === 'out' ? 'primary.main' : 'background.paper',
                      color: message.direction === 'out' ? 'primary.contrastText' : 'text.primary',
                      boxShadow: '0 1px 2px rgba(0,0,0,0.08)',
                    }}
                  >
                    <Typography variant="caption" sx={{ opacity: 0.8, display: 'block' }}>
                      {message.direction === 'out'
                        ? t('support.admin')
                        : (message.sender_name ?? t('support.user'))}{' '}
                      • {formatDateTime(message.created_at)}
                    </Typography>
                    <Typography variant="body2" sx={{ whiteSpace: 'pre-wrap' }}>
                      {message.message_text ??
                        t('support.mediaTypePlaceholder', { type: message.media_type })}
                    </Typography>
                  </Box>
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
                <Box sx={{ mt: 'auto', pt: 1, borderTop: '1px solid', borderColor: 'divider' }}>
                  {/* Copilot and Canned Replies bar */}
                  <Stack
                    direction="row"
                    spacing={1}
                    sx={{
                      alignItems: 'center',
                      mb: 1.5,
                      flexWrap: 'wrap',
                      gap: 0.5,
                    }}
                  >
                    <Button
                      size="small"
                      variant="outlined"
                      color="secondary"
                      startIcon={
                        copilotLoading ? <CircularProgress size={14} /> : <AutoAwesomeIcon />
                      }
                      onClick={handleCopilotDraft}
                      disabled={copilotLoading}
                      sx={{ textTransform: 'none', fontWeight: 600 }}
                    >
                      {copilotLoading ? t('support.copilotLoading') : t('support.copilot')}
                    </Button>
                    <Chip
                      size="small"
                      label={t('support.quickHello')}
                      onClick={() => setReplyText(t('support.cannedGreeting'))}
                    />
                    <Chip
                      size="small"
                      label={t('support.quickThanks')}
                      onClick={() => setReplyText(t('support.cannedThanks'))}
                    />
                    <Chip
                      size="small"
                      label={t('support.quickEscalate')}
                      onClick={() => setReplyText(t('support.cannedEscalate'))}
                    />
                  </Stack>

                  {/* Input area */}
                  <TextField
                    fullWidth
                    multiline
                    minRows={2}
                    maxRows={5}
                    size="small"
                    label={t('ux.replyTo', { name: recipient })}
                    placeholder={t('support.replyPlaceholder')}
                    value={replyText}
                    onChange={(e) => setReplyText(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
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
                              disabled={!replyText.trim() || sending}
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
                </Box>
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
