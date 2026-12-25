import { useEffect, useState } from 'react';
import {
  Alert,
  Box,
  Button,
  Chip,
  Checkbox,
  FormControlLabel,
  MenuItem,
  Paper,
  Stack,
  TextField,
  Typography,
} from '@mui/material';
import Smartphone from '@mui/icons-material/DevicesRounded';
import Telegram from '@mui/icons-material/Telegram';
import { useTranslation } from 'react-i18next';
import { useResource } from '../../services/query';
import { ApiError } from '../../services/api';
import type { Channel } from '../../../../server/notifications/contract';
import { Preferences, Sender, row, type Run, type Senders } from './Preferences';
import { base, subscribe, supported, write } from './push';
import { formatDateTime } from '../../utils/format';

function NewDevice({
  lang,
  run,
  busy,
  added,
}: {
  lang: string;
  run: Run;
  busy: boolean;
  added: (id: string) => void;
}) {
  const { t } = useTranslation();
  const [name, setName] = useState(
    navigator.userAgent.includes('Android') ? 'Android' : navigator.platform || 'Browser',
  );
  const [persistent, keep] = useState(false);
  const unavailable = !supported() || Notification.permission === 'denied';
  return (
    <Stack spacing={1.5}>
      <Typography variant="body2" color="text.secondary">
        {t('delivery.deviceHelp')}
      </Typography>
      {unavailable && <Alert severity="warning">{t('delivery.permissionHelp')}</Alert>}
      <Stack sx={row}>
        <TextField
          label={t('delivery.name')}
          size="small"
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
        <Button
          variant="contained"
          disabled={unavailable || busy || !name.trim()}
          onClick={() => run(async () => added((await subscribe(name, persistent, lang)).id))}
        >
          {t('delivery.enable')}
        </Button>
      </Stack>
      <FormControlLabel
        control={<Checkbox checked={persistent} onChange={(_, v) => keep(v)} />}
        label={t('delivery.keep')}
      />
    </Stack>
  );
}
function NewTarget({
  lang,
  data,
  run,
  busy,
  added,
}: {
  lang: string;
  data: Senders;
  run: Run;
  busy: boolean;
  added: (id: string) => void;
}) {
  const { t } = useTranslation();
  const [sender, choose] = useState('default'),
    [chatId, chat] = useState(''),
    [topic, thread] = useState('');
  const [next, setNext] = useState(data.sender);
  const [verified, set] = useState<{ name: string; identity: string; username: string } | null>(
    null,
  );
  const d = { sender, chatId, topic: Number(topic) };
  const list =
    data.bots.find((x) => x.id === (sender === 'default' ? data.sender : sender))?.connections ??
    [];
  return (
    <Stack spacing={2}>
      <Stack sx={row}>
        <Sender global data={data} value={next} change={setNext} />
        <Button
          variant="outlined"
          disabled={busy || next === data.sender}
          onClick={() => {
            if (window.confirm(t('delivery.defaultWarn')))
              run(async () => {
                await write('telegram/default-sender', { sender: next }, 'PUT');
                set(null);
              });
          }}
        >
          {t('delivery.save')}
        </Button>
      </Stack>
      <Typography color="text.secondary" variant="body2">
        {t('delivery.telegramHelp')}
      </Typography>
      {!data.origin && <Alert severity="warning">{t('delivery.origin')}</Alert>}
      <Stack sx={row}>
        <Sender
          data={data}
          value={sender}
          change={(v) => {
            choose(v);
            chat('');
            set(null);
          }}
        />
        {list.length > 0 ? (
          <TextField
            size="small"
            label={t('delivery.chat')}
            select
            value={chatId}
            sx={{ minWidth: 0, flex: '1 1 220px' }}
            onChange={(e) => {
              chat(e.target.value);
              set(null);
            }}
          >
            {list.map((x) => (
              <MenuItem key={x.chatId} value={x.chatId}>
                {x.title} · {x.chatId}
              </MenuItem>
            ))}
          </TextField>
        ) : (
          <TextField
            size="small"
            label={t('delivery.chatId')}
            value={chatId}
            placeholder="-100…"
            onChange={(e) => {
              chat(e.target.value.trim());
              set(null);
            }}
          />
        )}
        <TextField
          size="small"
          label={t('delivery.topic')}
          value={topic}
          onChange={(e) => {
            thread(e.target.value.trim());
            set(null);
          }}
        />
        <Button
          disabled={busy || !/^-[1-9]\d+$/.test(chatId) || !/^\d*$/.test(topic)}
          variant="outlined"
          onClick={() =>
            run(async () => {
              set(await write('telegram/verify', d));
            }, '')
          }
        >
          {t('delivery.verify')}
        </Button>
      </Stack>
      {verified && (
        <Alert
          severity="success"
          action={
            <Button
              disabled={busy}
              onClick={() =>
                run(async () => {
                  const r = await write<{ id: string }>('telegram/targets', {
                    ...d,
                    identity: verified.identity,
                    lang,
                  });
                  added(r.id);
                  set(null);
                  chat('');
                  thread('');
                }, 'added')
              }
            >
              {t('delivery.add')}
            </Button>
          }
        >
          {verified.name} · @{verified.username} {topic && ' · #' + topic}
        </Alert>
      )}
    </Stack>
  );
}

export function Targets({ type }: { type: 'push' | 'telegram' }) {
  const { t, i18n } = useTranslation();
  const tg = type === 'telegram';
  const lang = i18n.language.split('-')[0];
  const targets = useResource<Channel[]>(base + (tg ? 'telegram/targets' : 'devices'));
  const senders = useResource<Senders>(tg ? base + 'telegram/senders' : null);
  const [edit, select] = useState('');
  const [busy, setBusy] = useState(false);
  const [feedback, message] = useState({ ok: true, text: '' });
  const [adding, show] = useState<boolean | null>(null);
  const refreshTargets = targets.reload;
  const reload = () => {
    targets.reload();
    senders.reload();
  };
  useEffect(() => {
    const id = setInterval(() => {
      if (!document.hidden && !edit && !adding) refreshTargets();
    }, 15000);
    return () => clearInterval(id);
  }, [edit, adding, refreshTargets]);
  const run: Run = async (fn, key = 'saved') => {
    if (busy) return;
    setBusy(true);
    message({ ok: true, text: '' });
    try {
      await fn();
      message({ ok: true, text: key ? t('delivery.' + key) : '' });
      reload();
    } catch (e) {
      const code = e instanceof ApiError ? e.code?.replace(/^NOTIFY_/, '').toLowerCase() : '';
      message({
        ok: false,
        text:
          e instanceof ApiError && e.status === 409
            ? t('delivery.conflict')
            : t('delivery.' + (code === 'topicerror' ? 'topicError' : code || 'error'), {
                defaultValue: t('delivery.error'),
              }),
      });
      reload();
    } finally {
      setBusy(false);
    }
  };
  const added = (id: string) => {
    show(false);
    select(id);
  };
  const error = targets.error || senders.error;
  const items = targets.data ?? [];
  const expanded = adding ?? (!items.length && !targets.loading);
  const Icon = tg ? Telegram : Smartphone;
  return (
    <Stack spacing={1.5}>
      <Paper variant="outlined" sx={{ p: 2 }}>
        <Stack sx={row}>
          <Icon color="primary" />
          <Typography sx={{ fontWeight: 700, mr: 'auto' }}>
            {t('delivery.' + type)} · {items.length}
          </Typography>
          <Button size="small" onClick={reload}>
            {t('notifications.refresh')}
          </Button>
          <Button variant="contained" onClick={() => show(!expanded)}>
            {t(expanded ? 'delivery.close' : tg ? 'delivery.configure' : 'delivery.addDevice')}
          </Button>
        </Stack>
        <Typography variant="body2" sx={{ mt: 1 }} color="text.secondary">
          {t(tg ? 'delivery.private' : 'delivery.lock')}
        </Typography>
        {expanded && (
          <Box sx={{ mt: 2 }}>
            {tg ? (
              senders.data && (
                <NewTarget lang={lang} data={senders.data} run={run} busy={busy} added={added} />
              )
            ) : (
              <NewDevice lang={lang} run={run} busy={busy} added={added} />
            )}
          </Box>
        )}
      </Paper>
      {tg && !!senders.data?.health.length && (
        <Alert severity="info" sx={{ overflowWrap: 'anywhere' }}>
          {t('delivery.healthHelp')}
          {senders.data.health.map(({ name, chatId }, i) => (
            <Typography variant="body2" key={i}>
              {name} · {chatId} ·{' '}
              {t(
                'delivery.' +
                  (items.some(
                    (x) =>
                      x.telegram?.chatId === chatId && !x.telegram.topic && (x.enabled || x.reason),
                  )
                    ? 'telegram'
                    : 'legacyHealth'),
              )}
            </Typography>
          ))}
        </Alert>
      )}
      {error && <Alert severity="error">{error}</Alert>}
      {feedback.text && (
        <Alert
          sx={{ position: 'sticky', top: 8, zIndex: 2 }}
          severity={feedback.ok ? 'success' : 'error'}
          onClose={() => message({ ok: true, text: '' })}
        >
          {feedback.text}
        </Alert>
      )}
      {items.map((x) => {
        const url = (tg ? 'telegram/targets/' : 'devices/') + x.id;
        const status = !x.enabled ? 'paused' : x.expired ? 'expired' : 'active';
        const toggle = () =>
          run(() =>
            write(
              url,
              {
                version: x.version,
                enabled: !x.enabled,
                lang: x.lang,
                ...(x.telegram
                  ? { sender: x.telegram.sender }
                  : { name: x.name, persistent: x.persistent }),
              },
              'PATCH',
            ),
          );
        return (
          <Paper variant="outlined" sx={{ p: 2 }} key={x.id}>
            <Stack spacing={1}>
              <Stack sx={row}>
                <Typography sx={{ fontWeight: 700, overflowWrap: 'anywhere' }}>{x.name}</Typography>
                {x.current && <Chip size="small" label={t('delivery.current')} />}
                <Chip
                  size="small"
                  color={status === 'active' ? 'success' : 'warning'}
                  label={t('delivery.' + status)}
                />
                {x.quiet.enabled && (
                  <Chip
                    size="small"
                    label={x.quiet.start + ' – ' + x.quiet.end + ' · ' + x.quiet.zone}
                  />
                )}
              </Stack>
              <Typography variant="body2" color="text.secondary">
                {x.telegram &&
                  x.telegram.chatId + (x.telegram.topic ? ' #' + x.telegram.topic : '') + ' · '}
                {x.bots.length ? t('delivery.scope') + ' · ' + x.bots.length : t('delivery.global')}{' '}
                · {t('delivery.events')} {x.events.length}/36{' '}
                {x.last &&
                  ' · ' + formatDateTime(x.last.created) + ' · ' + t('delivery.' + x.last.state)}
              </Typography>
              {x.reason && x.reason !== 'paused' && (
                <Alert severity="warning">{t('delivery.' + x.reason)}</Alert>
              )}
              <Stack sx={row}>
                <Button
                  size="small"
                  variant="outlined"
                  onClick={() => select(edit === x.id ? '' : x.id)}
                >
                  {t(edit === x.id ? 'delivery.close' : 'delivery.preferences')}
                </Button>
                <Button
                  size="small"
                  disabled={busy || x.expired || !x.enabled}
                  onClick={() => run(() => write('targets/' + x.id + '/test'), 'queued')}
                >
                  {t('delivery.sendTest')}
                </Button>
                <Button size="small" disabled={busy} onClick={toggle}>
                  {t(x.enabled ? 'delivery.pause' : 'delivery.activate')}
                </Button>
                <Button
                  color="error"
                  size="small"
                  disabled={busy}
                  onClick={() => {
                    if (window.confirm(t('delivery.deleteWarn') + ' ' + x.name))
                      run(async () => {
                        await write(url, {}, 'DELETE');
                        if (x.current && supported())
                          await (
                            await (
                              await navigator.serviceWorker.getRegistration('/')
                            )?.pushManager.getSubscription()
                          )?.unsubscribe();
                        select('');
                      });
                  }}
                >
                  {t('delivery.remove')}
                </Button>
              </Stack>
              {edit === x.id && (
                <Preferences
                  key={x.version}
                  item={x}
                  busy={busy}
                  senders={senders.data ?? undefined}
                  close={() => select('')}
                  run={run}
                />
              )}
            </Stack>
          </Paper>
        );
      })}
    </Stack>
  );
}
