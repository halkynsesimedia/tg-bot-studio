import { useEffect, useRef, useState } from 'react';
import {
  Alert,
  Box,
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Divider,
  IconButton,
  LinearProgress,
  MenuItem,
  Stack,
  Tab,
  Tabs,
  TextField,
  Typography,
  useMediaQuery,
} from '@mui/material';
import Close from '@mui/icons-material/Close';
import Refresh from '@mui/icons-material/Refresh';
import { useTranslation } from 'react-i18next';
import {
  actions,
  checkFields,
  requiredRight,
  visible,
  routing,
  compatible,
  type Action,
  type ChatInfo,
  type Values,
  type Section,
  type RecentMessage,
} from '../../../../server/modules/connections/telegram-contract';
import { useStudioForm, useFormField, z } from '../../hooks/useStudioForm';
import { command, useResource, invalidatePath } from '../../services/query';
import { localizedErrorMessage } from '../../utils/errors';
import { operationId } from '../../utils/operationId';
import { Composer } from '../modules/broadcast/Composer';
import { Review } from '../modules/broadcast/Review';
import { blank, variantSchema, prepare, hasContent } from '../modules/broadcast/draft';
import { discardUploads } from '../modules/composer/Attachments';
import ConfirmDialog from '../../components/ui/ConfirmDialog';
import type { Target } from './TelegramTools';
import { ActionFields } from './ActionFields';

const sections: Section[] = ['send', 'messages', 'chat', 'members', 'invites', 'topics'];
const keys = Object.keys(actions) as Action[];
type Result = {
  ids?: number[];
  messageId?: number;
  link?: string;
  topic?: number;
  scheduled?: string;
  members?: { name: string; user: number; role: string; rights: string[]; tag?: string }[];
};
const initialRoute = { reply: '', thread: '', quote: '', live: '', at: '' };
const schema = z.object({
  draft: variantSchema,
  route: z.record(z.string(), z.string()),
  values: z.record(z.string(), z.string()),
});
function defaults(a: Action, info: ChatInfo, message?: RecentMessage): Values {
  const values: Values = {};
  for (const k of actions[a].fields) {
    if (k === 'rights') values.rights = a === 'permissions' ? info.defaults.join(',') : '';
    if (k === 'grants') values.grants = '';
    if (k === 'format') values.format = 'plain';
    if (k === 'title' && a === 'rename') values.title = info.title;
    if (k === 'description') values.description = info.description;
    if (message) {
      if (k === 'message' || k === 'ids') values[k] = String(message.id);
      if (k === 'user' && message.user) values.user = String(message.user);
      if (k === 'thread' && message.thread) values.thread = String(message.thread);
    }
  }
  return values;
}
export default function Workspace({
  botId,
  target,
  title,
  type,
  support,
  close,
}: Target & { close: () => void }) {
  const { t } = useTranslation(),
    mobile = useMediaQuery('(max-width:700px)');
  const path = '/api/bots/' + botId + '/telegram/' + target;
  const { data, loading, refreshing, reload, error } = useResource<ChatInfo>(path);
  const info: ChatInfo = data?.id
    ? data
    : {
        id: Number(target),
        title,
        type,
        forum: false,
        direct: false,
        role: '',
        rights: [],
        defaults: [],
        description: '',
        recent: [],
      };
  const storageKey = support ? 'studio-support-advanced/' + botId + '/' + target : null;
  const form = useStudioForm(() => {
    if (storageKey) {
      try {
        const saved = schema.parse(JSON.parse(sessionStorage.getItem(storageKey) ?? 'null'));
        return {
          draft: saved.draft,
          route: { ...initialRoute, ...saved.route },
          values: {} as Values,
        };
      } catch {
        /* Invalid or expired draft. */
      }
    }
    return { draft: blank(), route: initialRoute, values: {} as Values };
  }, schema);
  const [draft, setDraft] = useFormField(form, 'draft'),
    [route, setRoute] = useFormField(form, 'route'),
    [values, setValues] = useFormField(form, 'values');
  useEffect(() => {
    if (!storageKey) return;
    if (hasContent(draft) || Object.values(route).some(Boolean))
      sessionStorage.setItem(storageKey, JSON.stringify({ draft, route, values: {} }));
    else sessionStorage.removeItem(storageKey);
  }, [storageKey, draft, route]);
  const [action, setAction] = useState<Action>('send'),
    [message, select] = useState<RecentMessage>();
  const [busy, setBusy] = useState(false),
    [upload, setUpload] = useState(false),
    [confirm, setConfirm] = useState(false),
    [discard, setDiscard] = useState(false);
  const [failure, setFailure] = useState(''),
    [result, setResult] = useState<Result>();
  const attempt = useRef({ payload: '', id: '' });
  const section = actions[action].section,
    send = action === 'send',
    read = ['inspect', 'administrators'].includes(action);
  const available = keys.filter((k) => visible(k, info));
  const missing = requiredRight(action, info);
  const label = (k: string) => t('tg.' + k);
  const prepared = prepare(draft);
  const routed = routing.safeParse({
    reply: route.reply || undefined,
    quote: (route.reply && route.quote) || undefined,
    thread: route.thread || undefined,
    live: (draft.mode === 'location' && route.live) || undefined,
  });
  const incompatible =
    send &&
    prepared.data &&
    routed.success &&
    !compatible(info, prepared.data.content, prepared.data.buttons, routed.data);
  const [opened] = useState(Date.now);
  const badTime = !!route.at && !(Date.parse(route.at) > opened);
  const valid = send
    ? !!prepared.data && routed.success && !incompatible && !badTime
    : checkFields(action, values, info);
  const blocked = busy || upload;
  function choose(a: Action, m = message) {
    if (blocked) return;

    setAction(a);
    setValues(defaults(a, info, m));
    setFailure('');
    setResult(undefined);
  }
  function pick(m: RecentMessage, reply: boolean) {
    select(m);
    choose(reply ? 'send' : section === 'messages' ? action : 'react', m);
    if (reply)
      setRoute((r) => ({
        ...r,
        reply: String(m.id),
        thread: m.thread ? String(m.thread) : '',
        quote: '',
      }));
  }
  const dirty =
    hasContent(draft) ||
    Object.values(route).some(Boolean) ||
    JSON.stringify(values) !== JSON.stringify(defaults(action, info, message));
  function quit() {
    discardUploads(draft.files);
    close();
  }
  function requestClose() {
    if (!blocked) {
      if (dirty) setDiscard(true);
      else quit();
    }
  }
  async function submit() {
    if (!valid || blocked || !data?.id || missing) return;
    const payload = {
      action,
      values,
      ...(send && {
        support,
        draft: prepared.data,
        route: routed.data,
        at: route.at ? new Date(route.at).toISOString() : undefined,
      }),
    };
    const key = JSON.stringify(payload);
    if (key !== attempt.current.payload) attempt.current = { payload: key, id: operationId() };
    setBusy(true);
    setFailure('');
    setResult(undefined);
    try {
      const res = await command<Result>(path, {
        method: 'POST',
        body: JSON.stringify({ ...payload, requestId: attempt.current.id }),
      });
      attempt.current = { payload: '', id: '' };
      setResult(res);
      if (send) {
        if (support) {
          if (storageKey) sessionStorage.removeItem(storageKey);
          void invalidatePath('/api/bots/' + botId + '/support');
        }
        if (!route.at) discardUploads(draft.files);
        else void invalidatePath('/api/bots/' + botId + '/scheduler/posts');
        setDraft(blank());
        setRoute(initialRoute);
      }
      if (action === 'leave') {
        void invalidatePath('/api/bots/' + botId + '/connections');
        close();
      }
      if (values.media || values.photo) {
        setValues({});
        setAction('send');
      }
    } catch (e) {
      setFailure(localizedErrorMessage(e));
    } finally {
      setBusy(false);
      setConfirm(false);
    }
  }
  const operation = send && route.at ? label('schedule') : label(action);
  const pending =
    busy || upload || !!missing || !valid || !data?.id || !!error || !available.includes(action);
  const routeField = (k: keyof typeof route) => (
    <TextField
      key={k}
      fullWidth
      size="small"
      label={label(k)}
      type={k === 'at' ? 'datetime-local' : 'text'}
      slotProps={{ inputLabel: { shrink: true } }}
      value={route[k]}
      error={
        k === 'at' ? badTime : !!route[k] && !!routed.error?.issues.some((i) => i.path[0] === k)
      }
      onChange={(e) => setRoute((v) => ({ ...v, [k]: e.target.value }))}
    />
  );
  const history = (
    <Stack spacing={1.4}>
      <Typography variant="body2" color="text.secondary">
        {label('history')}
      </Typography>
      {info.recent.map((m) => (
        <Box
          key={m.id}
          sx={{
            p: 1.4,
            border: 1,
            borderRadius: 2,
            borderColor: m.id === message?.id ? 'primary.main' : 'divider',
            bgcolor: 'background.paper',
            overflowWrap: 'anywhere',
          }}
        >
          <Stack direction="row" sx={{ justifyContent: 'space-between', gap: 1 }}>
            <Typography variant="subtitle2">{m.author}</Typography>
            <Typography variant="caption" color="text.secondary">
              #{m.id}
            </Typography>
          </Stack>
          <Typography variant="body2" sx={{ whiteSpace: 'pre-wrap' }}>
            {m.text || t('support.kind.' + m.kind, { defaultValue: m.kind })}
          </Typography>
          <Typography variant="caption" color="text.secondary">
            {new Date(m.date * 1000).toLocaleString()} {m.thread ? ' · #' + m.thread : ''}
          </Typography>
          <Stack direction="row" spacing={1} sx={{ mt: 0.75 }}>
            <Button size="small" disabled={blocked} onClick={() => pick(m, true)}>
              {t('actions.reply')}
            </Button>
            <Button size="small" disabled={blocked} onClick={() => pick(m, false)}>
              {t('common.actions')}
            </Button>
          </Stack>
        </Box>
      ))}
    </Stack>
  );

  const tabs = (
    <Tabs
      variant="scrollable"
      allowScrollButtonsMobile
      value={section}
      onChange={(_, s) => choose(available.find((k) => actions[k].section === s)!)}
    >
      {sections
        .filter((s) => available.some((k) => actions[k].section === s) || s === section)
        .map((s) => (
          <Tab key={s} disabled={blocked} value={s} label={label('tab.' + s)} />
        ))}
    </Tabs>
  );
  const fields = (
    <Stack
      spacing={2.2}
      sx={{ p: support ? 0 : 2.5, overflow: mobile || support ? 'visible' : 'auto', minWidth: 0 }}
      key={section}
    >
      {error && (
        <Alert severity="warning">
          {error} {label('offline')}
        </Alert>
      )}
      {(mobile || support) && (
        <Box component="details">
          <summary>
            {label('recent')} ({info.recent.length})
          </summary>
          <Box sx={{ maxHeight: 280, overflowY: 'auto' }}>{history}</Box>
        </Box>
      )}
      {send ? (
        <>
          {support && (
            <Typography variant="caption" color="text.secondary">
              {t('support.advancedHint')}
            </Typography>
          )}
          <Composer
            chatType={info.type}
            botId={botId}
            value={draft}
            update={(patch) => setDraft((v) => ({ ...v, ...patch }))}
            uploading={setUpload}
          />
          <Divider />
          <Stack spacing={2} direction={{ xs: 'column', sm: 'row' }}>
            {routeField('reply')}
            {(info.forum || info.direct) && routeField('thread')}
            {routeField('at')}
          </Stack>
          {route.reply && routeField('quote')}
          {draft.mode === 'location' && routeField('live')}
          {incompatible && <Alert severity="warning">{label('incompatible')}</Alert>}
          {badTime && <Alert severity="warning">{t('errors.SCHEDULE_FUTURE')}</Alert>}
        </>
      ) : (
        <>
          <TextField
            select
            size="small"
            label={t('common.actions')}
            value={action}
            onChange={(e) => choose(e.target.value as Action)}
            disabled={blocked}
          >
            {available
              .filter((a) => actions[a].section === section)
              .map((a) => (
                <MenuItem key={a} value={a}>
                  {label(a)}
                </MenuItem>
              ))}
          </TextField>
          {section === 'members' && !!info.requests?.length && (
            <Box>
              <Typography variant="subtitle2">{label('requests')}</Typography>
              {info.requests.map((r) => (
                <Stack
                  key={r.user}
                  direction="row"
                  sx={{ alignItems: 'center', gap: 1, flexWrap: 'wrap' }}
                >
                  <Typography variant="body2">
                    {r.name} · {r.user}
                  </Typography>
                  {(['approve', 'decline'] as const).map((a) => (
                    <Button
                      key={a}
                      size="small"
                      disabled={blocked || !!requiredRight(a, info)}
                      onClick={() => {
                        choose(a);
                        setValues({ user: String(r.user) });
                      }}
                    >
                      {label(a)}
                    </Button>
                  ))}
                </Stack>
              ))}
            </Box>
          )}
          <ActionFields
            key={action}
            info={info}
            action={action}
            values={values}
            botId={botId}
            change={(k, v) =>
              setValues((old) => ({
                ...old,
                [k]: v,
                ...(k === 'approval' && v === 'yes' && { limit: '' }),
              }))
            }
          />
          {!!Object.keys(values).length && !valid && !missing && (
            <Typography color="text.secondary" variant="body2">
              {label('invalid')}
            </Typography>
          )}
        </>
      )}
      {missing && !loading && (
        <Alert severity="warning">
          {label('required')} · {label('right.' + missing)}
        </Alert>
      )}
      {result?.members?.map((m) => (
        <Box key={m.user} sx={{ overflowWrap: 'anywhere' }}>
          <Typography variant="subtitle2">
            {m.name} · {m.user} · {label('role.' + m.role)} {m.tag}
          </Typography>
          <Typography variant="caption">
            {m.rights.map((k) => t('tg.right.' + k, { defaultValue: k })).join(', ')}
          </Typography>
        </Box>
      ))}
    </Stack>
  );
  const feedback = (
    <>
      {' '}
      {failure && (
        <Alert severity="error" onClose={() => setFailure('')}>
          {failure}
        </Alert>
      )}
      {result && (
        <Alert
          severity="success"
          sx={{ overflowWrap: 'anywhere' }}
          onClose={() => setResult(undefined)}
        >
          {result.scheduled
            ? label('plan') + ' · ' + new Date(result.scheduled).toLocaleString()
            : label('success')}{' '}
          {result.ids?.join(', ') ?? result.messageId} {result.link}{' '}
          {result.topic && '#' + result.topic}
        </Alert>
      )}
    </>
  );
  const review = (
    <Stack spacing={2} sx={{ overflowWrap: 'anywhere' }}>
      <Typography>
        {info.title} · {target}
      </Typography>
      {send && <Review variant={draft} />}
      {Object.entries(
        send
          ? {
              ...route,
              live: draft.mode === 'location' ? route.live : '',
              quote: route.reply ? route.quote : '',
            }
          : values,
      )
        .filter(([k, v]) => v || k === 'rights')
        .map(([k, v]) => (
          <Typography variant="body2" key={k}>
            {label((send ? '' : 'field.') + k)} ·{' '}
            {k === 'photo' || k === 'media'
              ? label('attached')
              : k === 'grants' || k === 'rights'
                ? !v
                  ? label('none')
                  : v
                      .split(',')
                      .map((s) => label('right.' + s))
                      .join(', ')
                : v === 'yes' || v === 'no'
                  ? label(v)
                  : v}
          </Typography>
        ))}
      {actions[action].danger && <Alert severity="warning">{label('warning')}</Alert>}
    </Stack>
  );
  const confirmButtons = (
    <>
      {' '}
      <Button disabled={busy} onClick={() => setConfirm(false)}>
        {t('actions.cancel')}
      </Button>
      <Button
        variant="contained"
        color={actions[action].danger ? 'error' : 'primary'}
        disabled={pending}
        loading={busy}
        onClick={() => void submit()}
      >
        {operation}
      </Button>
    </>
  );
  const submitButton = (
    <Button
      variant="contained"
      disabled={pending}
      onClick={() => (read ? void submit() : setConfirm(true))}
    >
      {read ? operation : label('review') + ' · ' + operation}
    </Button>
  );
  const refreshButton = (
    <IconButton disabled={blocked || refreshing} aria-label={t('actions.refresh')} onClick={reload}>
      <Refresh />
    </IconButton>
  );
  if (support)
    return (
      <Stack spacing={1.5} sx={{ minWidth: 0 }}>
        <Stack direction="row" sx={{ alignItems: 'center', gap: 1 }}>
          <Button size="small" variant="outlined" disabled={blocked} onClick={close}>
            {t('support.quick')}
          </Button>
          <Typography variant="subtitle2" noWrap sx={{ flex: 1 }}>
            {info.title} · {target}
          </Typography>
          {refreshButton}
        </Stack>
        {refreshing && <LinearProgress />}
        {feedback}
        {confirm ? (
          <>
            <Typography variant="subtitle2">{operation}</Typography>
            {review}
            <Stack direction="row" sx={{ justifyContent: 'flex-end', gap: 1 }}>
              {confirmButtons}
            </Stack>
          </>
        ) : (
          <>
            {tabs}
            {fields}
            {submitButton}
          </>
        )}
      </Stack>
    );
  return (
    <Dialog
      open
      fullWidth
      fullScreen={mobile}
      maxWidth="md"
      onClose={requestClose}
      aria-labelledby="tg-title"
      slotProps={{
        paper: { sx: { height: mobile ? '100%' : 'min(860px,92dvh)', maxHeight: '100%' } },
      }}
    >
      <DialogTitle
        id="tg-title"
        component="div"
        sx={{ pb: 1, display: 'flex', alignItems: 'center', gap: 1 }}
      >
        <Box sx={{ flex: 1, minWidth: 0 }}>
          <Typography component="h2" variant="h6" noWrap>
            {info.title}
          </Typography>
          <Typography variant="caption" color="text.secondary">
            {target} {info.role && ' · ' + t('tg.role.' + info.role, { defaultValue: info.role })}{' '}
            {info.count != null && ' · ' + t('tg.count', { count: info.count })}{' '}
            {info.pinned && ' · 📌 #' + info.pinned}
          </Typography>
        </Box>
        {refreshButton}
        <IconButton aria-label={t('actions.close')} disabled={blocked} onClick={requestClose}>
          <Close />
        </IconButton>
      </DialogTitle>
      {tabs}
      {refreshing && <LinearProgress />}
      <DialogContent
        dividers
        sx={{
          p: 0,
          display: mobile ? 'block' : 'grid',
          gridTemplateColumns: 'minmax(0,1fr) 285px',
          overflow: mobile ? 'auto' : 'hidden',
        }}
      >
        {fields}
        {!mobile && (
          <Box
            sx={{
              borderLeft: 1,
              borderColor: 'divider',
              p: 2,
              bgcolor: 'action.hover',
              overflow: 'auto',
            }}
          >
            <Typography variant="subtitle2" sx={{ mb: 1 }}>
              {label('recent')}
            </Typography>
            {history}
          </Box>
        )}
      </DialogContent>
      {feedback}
      <DialogActions sx={{ px: 2, py: 1.5 }}>
        <Button disabled={blocked} onClick={requestClose}>
          {t('actions.close')}
        </Button>
        {submitButton}
      </DialogActions>
      <Dialog
        open={confirm}
        fullWidth
        maxWidth="sm"
        onClose={busy ? undefined : () => setConfirm(false)}
      >
        <DialogTitle>{operation}</DialogTitle>
        <DialogContent>{review}</DialogContent>
        <DialogActions>{confirmButtons}</DialogActions>
      </Dialog>
      <ConfirmDialog
        open={discard}
        title={t('actions.discard')}
        message={label('discard')}
        onCancel={() => setDiscard(false)}
        onConfirm={quit}
      />
    </Dialog>
  );
}
