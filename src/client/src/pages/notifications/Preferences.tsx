import { nextDigest } from '../../../../server/notifications/quiet';
import { useState } from 'react';
import {
  Alert,
  Autocomplete,
  Box,
  Button,
  Checkbox,
  Chip,
  Divider,
  FormControlLabel,
  MenuItem,
  Stack,
  Switch,
  TextField,
  Typography,
} from '@mui/material';
import { useTranslation } from 'react-i18next';
import {
  categories,
  defaults,
  kinds,
  eventCategory,
  type Channel,
  type Quiet,
} from '../../../../server/notifications/contract';
import { useBots } from '../../context/BotContext';
import { write } from './push';

export type Senders = {
  health: { name: string; chatId: string }[];
  sender: string;
  operator: boolean;
  origin: string;
  bots: {
    id: string;
    name: string;
    connections: { chatId: string; title: string; type: string }[];
  }[];
};
export type Run = (fn: () => Promise<unknown>, message?: string) => void;
export const row = {
  flexDirection: 'row',
  flexWrap: 'wrap',
  alignItems: 'center',
  gap: 1,
} as const;
export function Sender({
  data,
  value,
  change,
  global = false,
}: {
  data: Senders;
  value: string;
  change: (v: string) => void;
  global?: boolean;
}) {
  const { t } = useTranslation();
  return (
    <TextField
      size="small"
      select
      label={t('delivery.' + (global ? 'default' : 'sender'))}
      sx={{ flex: '1 1 210px', minWidth: 0, width: 'auto' }}
      value={value}
      onChange={(e) => change(e.target.value)}
    >
      {!global && <MenuItem value="default">{t('delivery.default')}</MenuItem>}
      <MenuItem value="operator" disabled={!data.operator}>
        {t('delivery.operator')}
        {!data.operator ? ' · ' + t('delivery.unset') : ''}
      </MenuItem>
      {data.bots.map((b) => (
        <MenuItem key={b.id} value={b.id}>
          {b.name}
        </MenuItem>
      ))}
    </TextField>
  );
}
const toggle = <T,>(a: T[], v: T) => (a.includes(v) ? a.filter((x) => x !== v) : [...a, v]);
function Schedule({
  q,
  set,
  events,
}: {
  q: Quiet;
  set: (v: Quiet) => void;
  events: Channel['events'];
}) {
  const { t, i18n } = useTranslation();
  const next = nextDigest(q, new Date());
  const timezones = Intl.supportedValuesOf?.('timeZone') ?? ['Europe/Istanbul'];
  const [zone, setZone] = useState(q.zone);
  return (
    <Stack spacing={1.5}>
      <FormControlLabel
        control={<Switch checked={q.enabled} onChange={(_, enabled) => set({ ...q, enabled })} />}
        label={t('delivery.quiet')}
      />
      {q.enabled && (
        <>
          <Stack sx={row}>
            {[1, 2, 3, 4, 5, 6, 0].map((day) => (
              <Chip
                key={day}
                label={new Date(2024, 0, 7 + day).toLocaleDateString(i18n.language, {
                  weekday: 'short',
                })}
                color={q.days.includes(day) ? 'primary' : 'default'}
                aria-pressed={q.days.includes(day)}
                onClick={() => set({ ...q, days: toggle(q.days, day) })}
              />
            ))}
          </Stack>
          <Stack sx={row}>
            {(['start', 'end'] as const).map((key) => (
              <TextField
                key={key}
                size="small"
                type="time"
                label={t('delivery.' + key)}
                value={q[key]}
                onChange={(e) => set({ ...q, [key]: e.target.value })}
                slotProps={{ inputLabel: { shrink: true } }}
              />
            ))}
            <Autocomplete
              sx={{ flex: '1 1 190px', minWidth: 0 }}
              disableClearable
              size="small"
              options={['UTC', ...timezones]}
              value={q.zone}
              inputValue={zone}
              onInputChange={(_, v) => setZone(v)}
              onChange={(_, v) => set({ ...q, zone: v })}
              renderInput={(p) => <TextField {...p} label={t('delivery.zone')} />}
            />
          </Stack>
          <Autocomplete
            size="small"
            multiple
            options={events}
            value={q.exceptions.filter((x) => events.includes(x))}
            onChange={(_, v) => set({ ...q, exceptions: v })}
            getOptionLabel={(k) => t('notifications.events.' + k)}
            renderInput={(p) => <TextField {...p} label={t('delivery.exceptions')} />}
          />
          <FormControlLabel
            control={
              <Checkbox checked={q.digest} onChange={(_, digest) => set({ ...q, digest })} />
            }
            label={t('delivery.digestHelp')}
          />
          <Typography color="text.secondary" variant="caption">
            {t('delivery.overnight')}
            {next && (
              <Box component="span" sx={{ display: 'block', color: 'text.primary' }}>
                {t('delivery.nextDigest', {
                  time:
                    next.toLocaleString(i18n.language, {
                      timeZone: q.zone,
                      dateStyle: 'medium',
                      timeStyle: 'short',
                    }) +
                    ' · ' +
                    q.zone,
                })}
              </Box>
            )}
          </Typography>
        </>
      )}
    </Stack>
  );
}
export function Preferences({
  item,
  senders,
  run,
  close,
  busy,
}: {
  item: Channel;
  senders?: Senders;
  run: Run;
  close: () => void;
  busy: boolean;
}) {
  const { bots } = useBots();
  const { t } = useTranslation();
  const [draft, set] = useState(item);
  const { events, quiet, telegram } = draft;
  const change = (values: Partial<Channel>) => set({ ...draft, ...values });
  const valid =
    !!draft.name.trim() &&
    (!quiet.enabled ||
      (quiet.days.length > 0 && quiet.start !== quiet.end && !!quiet.start && !!quiet.end));
  const save = () =>
    run(async () => {
      await write(
        'targets/' + item.id + '/preferences',
        {
          events,
          bots: draft.bots,
          quiet,
          version: item.version,
          settings: {
            enabled: draft.enabled,
            lang: draft.lang,
            name: draft.name,
            persistent: draft.persistent,
            sender: telegram?.sender,
          },
        },
        'PUT',
      );
      close();
    });
  return (
    <Stack spacing={2} sx={{ pt: 1 }}>
      <Divider />
      <Stack sx={row}>
        {telegram && senders ? (
          <Sender
            data={senders}
            value={telegram.sender}
            change={(sender) => change({ telegram: { ...telegram, sender } })}
          />
        ) : (
          <TextField
            size="small"
            sx={{ flex: '1 1 190px' }}
            label={t('delivery.name')}
            value={draft.name}
            onChange={(e) => change({ name: e.target.value })}
          />
        )}
        <TextField
          select
          size="small"
          label={t('delivery.lang')}
          sx={{ minWidth: 125, width: 'auto' }}
          value={draft.lang}
          onChange={(e) => change({ lang: e.target.value })}
        >
          {['tr', 'en', 'de', 'ru'].map((v) => (
            <MenuItem key={v} value={v}>
              {v.toUpperCase()}
            </MenuItem>
          ))}
        </TextField>
        <FormControlLabel
          control={
            <Switch checked={draft.enabled} onChange={(_, enabled) => change({ enabled })} />
          }
          label={t('delivery.active')}
        />
      </Stack>
      {!telegram && (
        <FormControlLabel
          control={
            <Checkbox
              checked={draft.persistent}
              onChange={(_, persistent) => change({ persistent })}
            />
          }
          label={t('delivery.keep')}
        />
      )}
      <Autocomplete
        multiple
        size="small"
        options={bots.map((b) => b.id)}
        value={draft.bots}
        onChange={(_, v) => change({ bots: v })}
        getOptionLabel={(id) => bots.find((b) => b.id === id)?.name ?? id}
        renderInput={(p) => (
          <TextField {...p} label={t('delivery.scope')} helperText={t('delivery.scopeHelp')} />
        )}
      />
      <Stack sx={row}>
        <Typography sx={{ fontWeight: 700, mr: 'auto' }}>
          {t('delivery.events')} · {events.length}/{kinds.length}
        </Typography>
        {(
          [
            ['all', kinds],
            ['none', []],
            ['reset', defaults],
          ] as const
        ).map(([key, values]) => (
          <Button key={key} size="small" onClick={() => change({ events: [...values] })}>
            {t('delivery.' + key)}
          </Button>
        ))}
      </Stack>
      <Box
        sx={{
          display: 'grid',
          gap: 1,
          gridTemplateColumns: { xs: 'minmax(0,1fr)', md: 'repeat(2,minmax(0,1fr))' },
        }}
      >
        {categories.map((category) => {
          const group = kinds.filter((k) => eventCategory[k] === category);
          const full = group.every((k) => events.includes(k));
          return (
            <Stack
              key={category}
              sx={{ border: 1, borderColor: 'divider', borderRadius: 2, px: 1.5, py: 1 }}
            >
              <FormControlLabel
                control={
                  <Checkbox
                    checked={full}
                    indeterminate={!full && group.some((k) => events.includes(k))}
                    onChange={() =>
                      change({
                        events: full
                          ? events.filter((k) => !group.includes(k))
                          : [...new Set([...events, ...group])],
                      })
                    }
                  />
                }
                label={
                  <Typography sx={{ fontWeight: 700 }}>
                    {t('notifications.category.' + category)}
                  </Typography>
                }
              />
              {group.map((k) => (
                <FormControlLabel
                  key={k}
                  sx={{ pl: 1, '& .MuiTypography-root': { fontSize: 13 } }}
                  control={
                    <Checkbox
                      size="small"
                      sx={{ py: 0.6 }}
                      checked={events.includes(k)}
                      onChange={() => change({ events: toggle(events, k) })}
                    />
                  }
                  label={t('notifications.events.' + k)}
                />
              ))}
            </Stack>
          );
        })}
      </Box>
      <Schedule q={quiet} set={(q) => change({ quiet: q })} events={events} />
      {!valid && <Alert severity="warning">{t('delivery.invalid')}</Alert>}
      <Stack
        sx={{
          ...row,
          position: 'sticky',
          bottom: 0,
          bgcolor: 'background.paper',
          py: 1,
          zIndex: 1,
        }}
      >
        <Button variant="contained" disabled={busy || !valid} onClick={save}>
          {t('delivery.save')}
        </Button>
        <Button onClick={close}>{t('delivery.cancel')}</Button>
      </Stack>
    </Stack>
  );
}
