import { memo, useMemo, useState, type Dispatch, type SetStateAction } from 'react';
import {
  Box,
  Checkbox,
  Chip,
  IconButton,
  InputAdornment,
  Menu,
  MenuItem,
  Stack,
  TextField,
  Typography,
  Tooltip,
} from '@mui/material';
import ArrowDownward from '@mui/icons-material/ArrowDownward';
import ArrowUpward from '@mui/icons-material/ArrowUpward';
import Search from '@mui/icons-material/Search';
import MoreHoriz from '@mui/icons-material/MoreHoriz';
import DeleteOutline from '@mui/icons-material/DeleteOutlined';
import DraftsOutlined from '@mui/icons-material/DraftsOutlined';
import MarkEmailUnreadOutlined from '@mui/icons-material/MarkEmailUnreadOutlined';
import { useTranslation } from 'react-i18next';
import { formatDateTime } from '../../../utils/format';
import ConfirmDialog from '../../../components/ui/ConfirmDialog';
import { SupportAvatar } from './SupportAvatar';
import {
  orderThreads,
  sortKeys,
  type Order,
  type SupportThread,
  type ThreadAction,
} from './threadList';

function savedOrder(key: string): Order {
  try {
    const value = JSON.parse(localStorage.getItem(key) ?? 'null');
    if (sortKeys.includes(value?.key) && typeof value.ascending === 'boolean') return value;
  } catch {
    /* The inbox also works with storage disabled. */
  }
  return { key: 'priority', ascending: false };
}

export function Threads({
  botId,
  threads,
  selected,
  select,
  change,
  disabled,
}: {
  botId: string;
  threads: SupportThread[];
  selected: number | null;
  select: (id: number) => void;
  change: (action: ThreadAction, rows: SupportThread[]) => Promise<boolean>;
  disabled: boolean;
}) {
  const { t, i18n } = useTranslation();
  const storageKey = 'studio-support-order/' + botId;
  const [order, setOrder] = useState(() => savedOrder(storageKey));
  function sort(next: Order) {
    setOrder(next);
    try {
      localStorage.setItem(storageKey, JSON.stringify(next));
    } catch {
      /* in-memory only */
    }
  }
  const [search, setSearch] = useState('');
  const [waitingOnly, setWaitingOnly] = useState(false);
  const [unreadOnly, setUnreadOnly] = useState(false);
  const [checked, setChecked] = useState<string[]>([]);
  const [menu, setMenu] = useState<{ anchor: HTMLElement; thread: SupportThread }>();
  const [deleting, setDeleting] = useState<SupportThread[]>([]);
  const waiting = threads.filter((row) => row.unanswered_count > 0).length;
  const unread = threads.filter((row) => row.unread).length;
  const locale = i18n.language;
  const rows = useMemo(() => {
    const term = search.trim().toLocaleLowerCase(locale);
    const matches = threads.filter(
      (row) =>
        (!waitingOnly || row.unanswered_count > 0) &&
        (!unreadOnly || row.unread) &&
        (!term ||
          [row.sender_name, row.telegram_id, row.last_message].some((v) =>
            String(v ?? '')
              .toLocaleLowerCase(locale)
              .includes(term),
          )),
    );
    return orderThreads(matches, order, locale);
  }, [search, threads, waitingOnly, unreadOnly, order, locale]);
  const chosen = new Set(checked);
  const selection = rows.filter((row) => chosen.has(row.latest_id));
  const all = rows.length > 0 && selection.length === Math.min(1000, rows.length);
  const name = (thread: SupportThread) =>
    thread.sender_name || t('support.userFallback', { id: thread.telegram_id });
  const direction = t(order.ascending ? 'support.ascending' : 'support.descending');
  const label = (action: ThreadAction) =>
    action === 'delete' ? t('actions.delete') : t('support.' + action);
  const icon = (action: ThreadAction) =>
    action === 'delete' ? (
      <DeleteOutline fontSize="small" />
    ) : action === 'read' ? (
      <DraftsOutlined fontSize="small" />
    ) : (
      <MarkEmailUnreadOutlined fontSize="small" />
    );
  function request(action: ThreadAction, targets: SupportThread[]) {
    setMenu(undefined);
    if (action === 'delete') setDeleting(targets);
    else void apply(action, targets);
  }
  async function apply(action: ThreadAction, targets: SupportThread[]) {
    if (await change(action, targets)) setChecked([]);
    setDeleting([]);
  }
  return (
    <>
      <Typography variant="subtitle2" component="h3" sx={{ mb: 1.5 }}>
        {t('support.conversations', { count: threads.length })}
      </Typography>
      <TextField
        type="search"
        fullWidth
        size="small"
        value={search}
        onChange={(e) => {
          setSearch(e.target.value);
          setChecked([]);
        }}
        placeholder={t('support.search')}
        slotProps={{
          htmlInput: { 'aria-label': t('support.search') },
          input: {
            startAdornment: (
              <InputAdornment position="start">
                <Search fontSize="small" />
              </InputAdornment>
            ),
          },
        }}
      />
      <Stack direction="row" sx={{ gap: 1, alignItems: 'center', mt: 1.75, mb: 1 }}>
        <TextField
          select
          fullWidth
          size="small"
          label={t('support.order')}
          value={order.key}
          onChange={(e) => {
            const key = e.target.value as Order['key'];
            sort({ key, ascending: key === 'sender_name' || key === 'telegram_id' });
          }}
        >
          {sortKeys.map((key) => (
            <MenuItem key={key} value={key}>
              {t('support.sort.' + key)}
            </MenuItem>
          ))}
        </TextField>
        <Tooltip title={direction}>
          <IconButton
            size="small"
            aria-label={direction}
            onClick={() => sort({ ...order, ascending: !order.ascending })}
          >
            {order.ascending ? (
              <ArrowUpward fontSize="small" />
            ) : (
              <ArrowDownward fontSize="small" />
            )}
          </IconButton>
        </Tooltip>
      </Stack>
      <Stack direction="row" sx={{ gap: 0.75, flexWrap: 'wrap' }}>
        <Chip
          size="small"
          color="primary"
          variant={unreadOnly ? 'filled' : 'outlined'}
          aria-pressed={unreadOnly}
          label={t('support.unreadChats', { count: unread })}
          onClick={() => {
            setUnreadOnly(!unreadOnly);
            setChecked([]);
          }}
        />
        <Chip
          size="small"
          color="warning"
          variant={waitingOnly ? 'filled' : 'outlined'}
          aria-pressed={waitingOnly}
          title={t('support.filter')}
          label={t('support.awaitingChats', { count: waiting })}
          onClick={() => {
            setWaitingOnly(!waitingOnly);
            setChecked([]);
          }}
        />
      </Stack>
      <Stack direction="row" sx={{ alignItems: 'center', my: 0.5, minHeight: 38 }}>
        <Checkbox
          size="small"
          disabled={disabled || !rows.length}
          checked={all}
          indeterminate={!!selection.length && !all}
          slotProps={{ input: { 'aria-label': t('support.selectAll') } }}
          onChange={(_, on) =>
            setChecked(on ? rows.slice(0, 1000).map((row) => row.latest_id) : [])
          }
        />
        <Typography variant="caption" aria-live="polite" color="text.secondary" sx={{ flex: 1 }}>
          {selection.length
            ? t('support.selected', { count: selection.length })
            : t('support.showing', { count: rows.length })}
        </Typography>
        {!!selection.length &&
          (['read', 'unread', 'delete'] as const).map((action) => (
            <Tooltip key={action} title={label(action)}>
              <IconButton
                size="small"
                color={action === 'delete' ? 'error' : 'default'}
                aria-label={label(action)}
                disabled={disabled}
                onClick={() => request(action, selection)}
              >
                {icon(action)}
              </IconButton>
            </Tooltip>
          ))}
      </Stack>
      {selection.length === 1000 && (
        <Typography variant="caption">{t('support.batchLimit')}</Typography>
      )}
      <Stack
        spacing={0.75}
        sx={{
          flex: { md: 1 },
          minHeight: 0,
          maxHeight: { xs: '65dvh', md: 'none' },
          overflowY: 'auto',
          pr: 0.25,
        }}
      >
        {rows.map((thread) => (
          <ThreadRow
            key={thread.telegram_id}
            thread={thread}
            name={name(thread)}
            botId={botId}
            checked={chosen.has(thread.latest_id)}
            setChecked={setChecked}
            active={selected === thread.telegram_id}
            sortKey={order.key}
            disabled={disabled}
            atLimit={selection.length >= 1000}
            setMenu={setMenu}
            select={select}
          />
        ))}
        {!rows.length && (
          <Typography variant="body2" color="text.secondary">
            {t(
              !threads.length
                ? 'common.empty'
                : waitingOnly && !search && !unreadOnly
                  ? 'support.caughtUp'
                  : 'support.noMatches',
            )}
          </Typography>
        )}
      </Stack>
      {menu && (
        <Menu open anchorEl={menu.anchor} onClose={() => setMenu(undefined)}>
          {([menu.thread.unread ? 'read' : 'unread', 'delete'] as const).map((action) => (
            <MenuItem
              key={action}
              disabled={disabled}
              sx={{ gap: 1, color: action === 'delete' ? 'error.main' : undefined }}
              onClick={() => request(action, [menu.thread])}
            >
              {icon(action)} {label(action)}
            </MenuItem>
          ))}
        </Menu>
      )}
      <ConfirmDialog
        open={!!deleting.length}
        pending={disabled}
        title={t('support.deleteTitle', { count: deleting.length })}
        message={
          deleting.slice(0, 3).map(name).join(', ') +
          (deleting.length > 3 ? '…' : '') +
          ' — ' +
          t('support.deleteHint')
        }
        confirmLabel={t('actions.delete')}
        onCancel={() => setDeleting([])}
        onConfirm={() => void apply('delete', deleting)}
      />
    </>
  );
}

// Keep typing in the reply editor independent of the number of conversations.
const ThreadRow = memo(function ThreadRow({
  thread,
  name,
  botId,
  checked,
  setChecked,
  active,
  sortKey,
  disabled,
  atLimit,
  setMenu,
  select,
}: {
  thread: SupportThread;
  name: string;
  botId: string;
  checked: boolean;
  active: boolean;
  sortKey: Order['key'];
  disabled: boolean;
  atLimit: boolean;
  setMenu: Dispatch<SetStateAction<{ anchor: HTMLElement; thread: SupportThread } | undefined>>;
  setChecked: Dispatch<SetStateAction<string[]>>;
  select: (id: number) => void;
}) {
  const { t } = useTranslation();
  const id = thread.telegram_id,
    pending = thread.unanswered_count > 0;
  const dateKey =
    (['read_at', 'last_incoming', 'last_reply', 'first_activity'] as const).find(
      (key) => key === sortKey,
    ) ?? 'last_activity';
  return (
    <Stack
      direction="row"
      sx={{
        alignItems: 'center',
        flexShrink: 0,
        borderRadius: 1.5,
        border: 1,
        borderColor: active ? 'primary.main' : 'divider',
        bgcolor: active || checked ? 'action.selected' : 'background.paper',
        '&:hover': { bgcolor: 'action.hover' },
      }}
    >
      <Checkbox
        size="small"
        checked={checked}
        disabled={disabled || (!checked && atLimit)}
        slotProps={{ input: { 'aria-label': t('support.choose', { name }) } }}
        onChange={(_, on) =>
          setChecked((prev) =>
            on ? [...prev, thread.latest_id] : prev.filter((v) => v !== thread.latest_id),
          )
        }
      />
      <Box
        component="button"
        type="button"
        id={'thread-' + id}
        aria-pressed={active}
        onClick={() => select(id)}
        sx={{
          flex: 1,
          minWidth: 0,
          py: 1,
          px: 0,
          textAlign: 'left',
          color: 'inherit',
          border: 0,
          cursor: 'pointer',
          bgcolor: 'transparent',
        }}
      >
        <Stack direction="row" sx={{ alignItems: 'center', gap: 1 }}>
          <SupportAvatar botId={botId} id={id} name={name} />
          <Box sx={{ minWidth: 0, flex: 1 }}>
            <Stack direction="row" sx={{ alignItems: 'center', gap: 0.75 }}>
              <Typography variant="body2" noWrap sx={{ fontWeight: thread.unread ? 800 : 550 }}>
                {name}
              </Typography>
              {thread.unread && (
                <Box
                  component="span"
                  role="img"
                  aria-label={t('support.sort.unread')}
                  sx={{
                    width: 8,
                    height: 8,
                    flexShrink: 0,
                    borderRadius: '50%',
                    bgcolor: 'primary.main',
                  }}
                />
              )}
            </Stack>
            <Typography
              variant="caption"
              component="span"
              noWrap
              sx={{
                display: 'block',
                color: thread.unread ? 'text.primary' : 'text.secondary',
              }}
            >
              {thread.last_message ||
                t('support.kind.' + thread.last_media_type, {
                  defaultValue: t('support.mediaPlaceholder'),
                })}
            </Typography>
          </Box>
        </Stack>
        <Typography
          component="span"
          variant="caption"
          sx={{ display: 'block', color: 'text.secondary', mt: 0.5 }}
        >
          {dateKey === 'last_activity'
            ? t('support.msgsCount', { count: thread.message_count })
            : t('support.sort.' + dateKey)}{' '}
          · {formatDateTime(thread[dateKey])}
        </Typography>
        {pending && (
          <Typography
            component="span"
            variant="caption"
            sx={{ color: 'warning.main', fontWeight: 650 }}
          >
            {t('support.waiting') + ' · ' + thread.unanswered_count}
          </Typography>
        )}
      </Box>
      <IconButton
        size="small"
        aria-label={t('common.actions') + ' · ' + name}
        aria-haspopup="menu"
        disabled={disabled}
        onClick={(e) => setMenu({ anchor: e.currentTarget, thread })}
      >
        <MoreHoriz fontSize="small" />
      </IconButton>
    </Stack>
  );
});
