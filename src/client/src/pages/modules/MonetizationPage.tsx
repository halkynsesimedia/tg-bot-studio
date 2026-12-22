import { ReferenceField } from '../../components/media/ReferenceField';

import ModuleGuide from '../../components/ModuleGuide';
import { useStudioForm, useFormField, z } from '../../hooks/useStudioForm';
import { useNavigate } from 'react-router-dom';
import { useResource } from '../../services/query';
import ConfirmDialog from '../../components/ui/ConfirmDialog';
import React, { useState } from 'react';
import {
  Alert,
  Box,
  Button,
  Card,
  CardContent,
  Chip,
  MenuItem,
  Stack,
  Tab,
  Tabs,
  TextField,
  Typography,
} from '@mui/material';
import PaidIcon from '@mui/icons-material/Paid';
import { useTranslation } from 'react-i18next';
import { operationId } from '../../utils/operationId';
import { command } from '../../services/query';
import PageHeader from '../../components/ui/PageHeader';
import {
  ConnectionSelect,
  ConnectionMultiSelect,
  NoConnectionsNotice,
} from '../../components/ConnectionSelect';
import UserPicker from '../../components/UserPicker';
import DataTable, { type Column } from '../../components/ui/DataTable';
import { useConnections } from '../../context/ConnectionsContext';
import type { ModuleEntry } from '../../registry/modules';
import { formatDateTime } from '../../utils/format';
import { localizedErrorMessage } from '../../utils/errors';

const inviteSchema = z.object({ invite: z.record(z.string(), z.unknown()).nullable() });
const mediaFormMethodsSchema = z.object({ mediaForm: z.record(z.string(), z.unknown()) });
const vipFormMethodsSchema = z.object({ vipForm: z.record(z.string(), z.unknown()) });

/**
 * VIP subscription row.
 * @interface VipRow
 * @property {number} id - Subscription id.
 * @property {number} telegram_id - Subscriber Telegram id.
 * @property {number} channel_id - Protected channel id.
 * @property {string} expires_at - Expiry timestamp.
 * @property {number} is_active - Active flag.
 */
interface VipRow {
  id: string;
  telegram_id: number;
  channel_id: number;
  expires_at: string;
  is_active: number;
  state: string;
  invite_status: string;
}

/**
 * Monetization page: paid media paywall sender, VIP subscription grants and
 * the subscription table, plus the two module configuration cards.
 * @param {object} props - Component props.
 * @param {number} props.botId - Active bot id.
 * @param {ModuleEntry} props.module - Paid media catalog entry.
 * @returns {React.ReactElement} The page.
 */
export default function MonetizationPage({
  botId,
  module,
}: {
  botId: string;
  module: ModuleEntry;
}): React.ReactElement {
  const { t } = useTranslation();
  const { connections, loading: connectionsLoading } = useConnections();
  const navigate = useNavigate();
  const tab = module.key === 'vip-subs' ? 1 : 0;
  const setTab = (value: number) =>
    navigate('/bots/' + botId + '/m/' + (value === 1 ? 'vip-subs' : 'paid-media'));
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const [sendingPaid, setSendingPaid] = useState(false);
  const vip = useResource<VipRow[]>(tab === 1 ? `/api/bots/${botId}/monetization/vip` : null);
  const inviteFormState = useStudioForm(
    () => ({ invite: null as { link: string; botId: string; id: string } | null }),
    inviteSchema,
  );
  const [invite, setInvite] = useFormField(inviteFormState, 'invite');
  const [revoke, setRevoke] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const batchKey = 'studio-delivery/paid/' + botId;
  const emptyForm = {
    chatIds: [] as string[],
    mediaType: 'photo',
    mediaUrl: '',
    caption: '',
    starCount: 25,
  };
  type Batch = {
    form: typeof emptyForm;
    targets: { id: string; requestId: string; sent: boolean; interrupted?: boolean }[];
  };
  const [batch, setBatch] = useState<Batch | null>(() =>
    JSON.parse(sessionStorage.getItem(batchKey) ?? 'null'),
  );
  const mediaFormMethods = useStudioForm(
    () => ({ mediaForm: batch?.form ?? emptyForm }),
    mediaFormMethodsSchema,
  );
  const [mediaForm, setMediaForm] = useFormField(mediaFormMethods, 'mediaForm');
  function remember(next: Batch | null) {
    if (next) sessionStorage.setItem(batchKey, JSON.stringify(next));
    else sessionStorage.removeItem(batchKey);
    setBatch(next);
  }
  const targetName = (id: string) =>
    connections.find((c) => (c.chat_id ?? c.chatId) === id)?.title ?? id;
  const vipFormMethods = useStudioForm(
    () => ({
      vipForm: {
        telegramId: '',
        channelChatId: '',
        periodDays: 30,
        starPrice: 50,
      },
    }),
    vipFormMethodsSchema,
  );
  const [vipForm, setVipForm] = useFormField(vipFormMethods, 'vipForm');

  async function manage(id: string, remove = false) {
    setBusy(true);
    setRevoke(null);
    setError(null);
    setStatus(null);
    try {
      await command(`/api/bots/${botId}/monetization/vip/${id}${remove ? '' : '/check'}`, {
        method: remove ? 'DELETE' : 'POST',
      });
      if (remove && invite?.id === id) setInvite(null);
      vip.reload();
    } catch (error) {
      setError(localizedErrorMessage(error));
    } finally {
      setBusy(false);
    }
  }
  /**
   * Sends a Stars-locked paid media message to every selected chat.
   * @returns {void}
   */
  async function sendPaidMedia(): Promise<void> {
    if (sendingPaid || !mediaForm.chatIds.length) return;
    setSendingPaid(true);
    setError(null);
    setStatus(null);
    let current = batch ?? {
      form: mediaForm,
      targets: mediaForm.chatIds.map((id) => ({ id, requestId: operationId(), sent: false })),
    };
    remember(current);
    try {
      for (const target of current.targets.filter((target) => !target.sent)) {
        try {
          const { mediaType, mediaUrl, caption, starCount } = current.form;
          await command(`/api/bots/${botId}/monetization/paid-media/send`, {
            method: 'POST',
            body: JSON.stringify({
              chatId: target.id,
              requestId: target.requestId,
              mediaType,
              mediaUrl,
              caption,
              starCount,
            }),
          });
        } catch (err) {
          remember({
            ...current,
            targets: current.targets.map((row) =>
              row.id === target.id ? { ...row, interrupted: true } : row,
            ),
          });
          setError(targetName(target.id) + ' · ' + localizedErrorMessage(err));
          return;
        }
        current = {
          ...current,
          targets: current.targets.map((row) =>
            row.id === target.id ? { ...row, sent: true } : row,
          ),
        };
        remember(current);
      }
      remember(null);
      setStatus(t('monetization.paidMediaSent'));
    } finally {
      setSendingPaid(false);
    }
  }

  /**
   * Grants a VIP subscription invite link.
   * @returns {void}
   */
  function grantVip(): void {
    setError(null);
    setStatus(null);
    if (busy) return;
    if (
      !Number.isInteger(vipForm.starPrice) ||
      vipForm.starPrice < 1 ||
      vipForm.starPrice > 10000
    ) {
      setError(t('monetization.invalidPrice'));
      return;
    }
    if (!/^-\d+$/.test(vipForm.channelChatId)) {
      setError(t('monetization.vipNeedsNumericChannel'));
      return;
    }
    setBusy(true);
    setInvite(null);
    command<{ id: string; inviteLink: string; delivered: boolean }>(
      `/api/bots/${botId}/monetization/vip/grant`,
      {
        method: 'POST',
        body: JSON.stringify({
          telegramId: Number(vipForm.telegramId),
          channelChatId: Number(vipForm.channelChatId),
          periodDays: Number(vipForm.periodDays),
          starPrice: Number(vipForm.starPrice),
        }),
      },
    )
      .then((result) => {
        if (result.delivered) setStatus(t('monetization.vipInviteSent'));
        else setError(t('monetization.inviteFailed'));
        setInvite({ link: result.inviteLink, botId, id: result.id });
        vip.reload();
      })
      .catch((err: Error) => setError(localizedErrorMessage(err)))
      .finally(() => setBusy(false));
  }

  return (
    <Box>
      <PageHeader
        title={t('monetization.title')}
        subtitle={t('monetization.subtitle')}
        guide={module && <ModuleGuide entry={module} key={module.key} />}
      />
      {status && (
        <Alert severity="success" sx={{ mb: 2 }}>
          {status}
        </Alert>
      )}
      {error && (
        <Alert severity="error" sx={{ mb: 2 }}>
          {error}
        </Alert>
      )}

      <Tabs
        value={tab}
        onChange={(_event, value: number) => setTab(value)}
        sx={{ mb: 2 }}
        aria-label={t('monetization.sectionsAria')}
        variant="scrollable"
        scrollButtons="auto"
        allowScrollButtonsMobile
      >
        <Tab label={t('monetization.tabPaidMedia')} />
        <Tab label={t('monetization.tabVip')} />
      </Tabs>

      {tab === 0 && (
        <Stack spacing={2}>
          {!connectionsLoading && connections.length === 0 && <NoConnectionsNotice />}
          <Card>
            <CardContent>
              <Stack spacing={2} sx={{ maxWidth: 520 }}>
                <Typography
                  variant="body2"
                  sx={{
                    color: 'text.secondary',
                  }}
                >
                  {module.description}
                </Typography>
                <Box
                  component="fieldset"
                  disabled={Boolean(batch) || sendingPaid}
                  inert={Boolean(batch) || sendingPaid}
                  sx={{ border: 0, p: 0, m: 0, display: 'grid', gap: 2 }}
                >
                  <ConnectionMultiSelect
                    label={t('monetization.targetChat')}
                    value={mediaForm.chatIds}
                    onChange={(chatIds) => setMediaForm({ ...mediaForm, chatIds })}
                    helperText={t('monetization.targetChatHelp')}
                  />
                  <TextField
                    select
                    label={t('monetization.mediaType')}
                    size="small"
                    value={mediaForm.mediaType}
                    onChange={(event) =>
                      setMediaForm({ ...mediaForm, mediaType: event.target.value })
                    }
                  >
                    <MenuItem value="photo">{t('monetization.photo')}</MenuItem>
                    <MenuItem value="video">{t('monetization.video')}</MenuItem>
                  </TextField>
                  <ReferenceField
                    botId={botId}
                    label={t('monetization.mediaUrl')}
                    value={mediaForm.mediaUrl}
                    hint={t('files.paid')}
                    allowed={(a) => ['photo', 'video'].includes(a.kind)}
                    onChange={(mediaUrl, kind) =>
                      setMediaForm({
                        ...mediaForm,
                        mediaUrl,
                        mediaType: kind ?? mediaForm.mediaType,
                      })
                    }
                  />
                  <TextField
                    label={t('monetization.caption')}
                    size="small"
                    multiline
                    minRows={2}
                    value={mediaForm.caption}
                    onChange={(event) =>
                      setMediaForm({ ...mediaForm, caption: event.target.value })
                    }
                  />
                  <TextField
                    label={t('monetization.priceStars')}
                    type="number"
                    size="small"
                    value={mediaForm.starCount}
                    onChange={(event) =>
                      setMediaForm({ ...mediaForm, starCount: Number(event.target.value) })
                    }
                  />
                </Box>
                <Box>
                  {batch && (
                    <>
                      <Typography variant="body2">
                        {batch.targets.filter((row) => row.sent).length} {t('plans.done')} ·{' '}
                        {batch.targets.filter((row) => !row.sent && !row.interrupted).length}{' '}
                        {t('plans.pending')} ·{' '}
                        {batch.targets.filter((row) => !row.sent && row.interrupted).length}{' '}
                        {t('plans.unknown')}
                      </Typography>
                      <ul>
                        {batch.targets.map((row) => (
                          <li key={row.id}>
                            {targetName(row.id)} ·{' '}
                            {t(
                              row.sent
                                ? 'ux.sent'
                                : row.interrupted
                                  ? 'plans.unknown'
                                  : 'ux.waiting',
                            )}
                          </li>
                        ))}
                      </ul>
                    </>
                  )}
                  {mediaForm.chatIds.length > 0 && (
                    <Typography>
                      {t('ux.paidSummary', {
                        names: mediaForm.chatIds
                          .map(
                            (id) =>
                              connections.find((c) => (c.chat_id ?? c.chatId) === id)?.title ?? id,
                          )
                          .join(', '),
                        price: mediaForm.starCount,
                      })}
                    </Typography>
                  )}
                  <Button
                    variant="contained"
                    startIcon={<PaidIcon />}
                    onClick={sendPaidMedia}
                    disabled={sendingPaid || mediaForm.chatIds.length === 0}
                  >
                    {sendingPaid
                      ? t('common.saving')
                      : t(batch ? 'ux.retryRemaining' : 'monetization.sendPaidMedia')}
                  </Button>
                  {batch && !sendingPaid && (
                    <Button
                      onClick={() => {
                        remember(null);
                        setMediaForm(emptyForm);
                        setError(null);
                      }}
                    >
                      {t('ux.endBatch')}
                    </Button>
                  )}
                </Box>
              </Stack>
            </CardContent>
          </Card>
        </Stack>
      )}

      {tab === 1 && (
        <Stack spacing={2}>
          <ConfirmDialog
            open={!!revoke}
            title={t('monetization.revoke')}
            message={t('monetization.revokeHint')}
            confirmLabel={t('monetization.revoke')}
            onConfirm={() => revoke && void manage(revoke, true)}
            onCancel={() => setRevoke(null)}
          />
          {invite && invite.botId === botId && (
            <Alert severity="info" onClose={() => setInvite(null)}>
              <Typography sx={{ overflowWrap: 'anywhere', userSelect: 'all' }}>
                {invite.link}
              </Typography>
            </Alert>
          )}
          {!connectionsLoading && (
            <NoConnectionsNotice
              typeLabel={connections.length === 0 ? undefined : t('connections.typeChannel')}
            />
          )}
          <Card>
            <CardContent>
              <Stack spacing={2} sx={{ maxWidth: 520 }}>
                <UserPicker
                  botId={botId}
                  value={vipForm.telegramId}
                  onChange={(telegramId) =>
                    setVipForm({ ...vipForm, telegramId: String(telegramId) })
                  }
                  label={t('monetization.subscriberId')}
                />
                <ConnectionSelect
                  label={t('monetization.channel')}
                  types={['channel']}
                  value={vipForm.channelChatId}
                  onChange={(value) => setVipForm({ ...vipForm, channelChatId: value })}
                  helperText={t('monetization.channelHelp')}
                />
                <Stack direction="row" spacing={2}>
                  <TextField
                    label={t('monetization.periodDays')}
                    type="number"
                    size="small"
                    value={30}
                    disabled
                  />
                  <TextField
                    label={t('monetization.priceStars')}
                    type="number"
                    size="small"
                    value={vipForm.starPrice}
                    slotProps={{ htmlInput: { min: 1, max: 10000, step: 1 } }}
                    onChange={(event) =>
                      setVipForm({ ...vipForm, starPrice: Number(event.target.value) })
                    }
                  />
                </Stack>
                <Box>
                  <Button
                    variant="contained"
                    onClick={grantVip}
                    disabled={busy || !vipForm.telegramId || !vipForm.channelChatId}
                  >
                    {t('monetization.grantSubscription')}
                  </Button>
                </Box>
              </Stack>
            </CardContent>
          </Card>

          <Card sx={{ p: 1 }}>
            <Button onClick={vip.reload}>{t('actions.refresh')}</Button>
            {vip.error && <Alert severity="error">{vip.error}</Alert>}
            <DataTable<VipRow>
              rows={vip.data ?? []}
              columns={
                [
                  {
                    id: 'telegram_id',
                    label: t('monetization.subscriber'),
                    align: 'right',
                  },
                  { id: 'channel_id', label: t('monetization.channel'), align: 'right' },
                  {
                    id: 'expires_at',
                    label: t('monetization.expires'),
                    render: (row) =>
                      row.expires_at && row.state !== 'legacy'
                        ? formatDateTime(row.expires_at)
                        : '—',
                  },
                  {
                    id: 'invite_status',
                    label: t('monetization.invitation'),
                    render: (row) => t('monetization.stateLabel.' + row.invite_status),
                  },
                  {
                    id: 'state',
                    label: t('monetization.state'),
                    render: (row) => (
                      <Chip
                        size="small"
                        color={row.is_active ? 'success' : 'default'}
                        label={t('monetization.stateLabel.' + row.state)}
                      />
                    ),
                  },
                  {
                    id: 'id',
                    label: t('common.actions'),
                    render: (row) =>
                      row.state !== 'revoked' ? (
                        <>
                          <Button size="small" disabled={busy} onClick={() => void manage(row.id)}>
                            {t('monetization.check')}
                          </Button>
                          <Button
                            size="small"
                            disabled={busy}
                            color="error"
                            onClick={() => setRevoke(row.id)}
                          >
                            {t('monetization.revoke')}
                          </Button>
                        </>
                      ) : null,
                  },
                ] satisfies Column<VipRow>[]
              }
              keyField="id"
              ariaLabel={t('monetization.vipRecordsAria')}
            />
          </Card>
        </Stack>
      )}
    </Box>
  );
}
