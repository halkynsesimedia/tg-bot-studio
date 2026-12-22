import { useEffect, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useQuery } from '@tanstack/react-query';
import {
  Alert,
  IconButton,
  useMediaQuery,
  useTheme,
  Box,
  Button,
  Chip,
  CircularProgress,
  List,
  ListItemButton,
  MenuItem,
  Paper,
  Stack,
  TextField,
  Typography,
} from '@mui/material';
import Groups from '@mui/icons-material/GroupsOutlined';
import Support from '@mui/icons-material/SupportAgentRounded';
import Shield from '@mui/icons-material/ShieldOutlined';
import Campaign from '@mui/icons-material/CampaignOutlined';
import Store from '@mui/icons-material/StorefrontOutlined';
import Monitor from '@mui/icons-material/MonitorHeartOutlined';
import Refresh from '@mui/icons-material/RefreshRounded';
import Next from '@mui/icons-material/ChevronRightRounded';
import Done from '@mui/icons-material/NotificationsNoneRounded';
import {
  categories,
  eventCategory,
  type Inbox,
  type Notice,
  type Category,
} from '../../../../server/notifications/contract';
import { readOptions, useSessionVersion } from '../../services/query';
import { useBots } from '../../context/BotContext';
import PageHeader from '../../components/ui/PageHeader';
import { formatDateTime } from '../../utils/format';
import { localizedErrorMessage } from '../../utils/errors';
import { acknowledge, useNotificationSummary } from './summary';

const icons = {
  groups: Groups,
  support: Support,
  security: Shield,
  publishing: Campaign,
  business: Store,
  operations: Monitor,
};

function destination({ botId, kind, ref }: Notice) {
  if (kind === 'backupFailed')
    return 'https://sametcn99.github.io/tg-bot-studio/#guide/deploy/backups';
  if (kind === 'updateAvailable') return 'https://github.com/sametcn99/tg-bot-studio/releases';
  if (!botId) return '/security';
  const root = '/bots/' + encodeURIComponent(botId);
  const target = ref ? encodeURIComponent(ref) : '';
  switch (kind) {
    case 'raid':
      return root + '/m/antiraid';
    case 'nightRestore':
    case 'nightClose':
      return root + '/m/night-mode';
    case 'discovery':
      return root + '/m/connections';
    case 'joinRequest':
      return target ? root + '/chats/' + target : root + '/m/connections';
    case 'support':
      return root + '/m/support' + (target ? '?person=' + target : '');
    case 'posted':
    case 'postFailed':
    case 'postUnknown':
      return root + '/m/scheduler';
    case 'broadcastStopped':
    case 'broadcastErrors':
    case 'broadcastDone':
      return root + '/m/broadcast';
    case 'giveaway':
      return root + '/m/giveaways';
    case 'webhookFailed':
      return root + '/m/webhooks?tab=deliveries';
    case 'form':
    case 'order':
      return root + '/mini-apps?app=' + target;
    case 'review':
      return root + '/mini-apps?view=payments';
    case 'paid':
    case 'refund':
      return root + '/mini-apps?view=payments&scope=all';
    case 'vipActive':
    case 'vipExpired':
    case 'inviteFailed':
      return root + '/m/vip-subs';
    default:
      return root;
  }
}
function Row({ item, fresh }: { item: Notice; fresh: boolean }) {
  const { t } = useTranslation();
  const category = eventCategory[item.kind];
  const Icon = icons[category];
  const to = destination(item);
  return (
    <Box component="li" sx={{ '& + &': { borderTop: 1, borderColor: 'divider' } }}>
      <ListItemButton
        component={Link}
        to={to}
        {...(to.startsWith('https://') && { target: '_blank', rel: 'noopener noreferrer' })}
        sx={{
          display: { xs: 'grid', sm: 'flex' },
          gridTemplateColumns: '38px minmax(0,1fr)',
          columnGap: { xs: 1.25, sm: 2 },
          rowGap: 0.35,
          py: 1.8,
          px: { xs: 1.5, sm: 2.5 },
          borderRadius: 0,
        }}
      >
        <Box
          sx={(theme) => ({
            display: 'grid',
            gridRow: '1 / span 2',
            placeItems: 'center',
            width: 38,
            height: 38,
            flexShrink: 0,
            borderRadius: 2,
            color: fresh ? 'warning.main' : 'primary.main',
            bgcolor: theme.alpha(
              fresh ? theme.palette.warning.main : theme.palette.primary.main,
              0.11,
            ),
          })}
        >
          <Icon fontSize="small" />
        </Box>
        <Box sx={{ flex: 1, minWidth: 0, overflowWrap: 'anywhere' }}>
          <Stack direction="row" sx={{ alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
            <Typography variant="body2" sx={{ fontWeight: 600 }}>
              {t('notifications.events.' + item.kind)}
            </Typography>
            {fresh && (
              <Chip
                size="small"
                label={t('notifications.fresh')}
                color="warning"
                variant="outlined"
              />
            )}
          </Stack>
          <Typography variant="body2" color="text.secondary" sx={{ mt: 0.4 }}>
            {[
              item.botName ||
                (category === 'operations'
                  ? t('app.title')
                  : t('notifications.category.' + category)),
              item.detail,
            ]
              .filter(Boolean)
              .join(' · ')}
          </Typography>
        </Box>
        <Typography
          component="time"
          dateTime={item.createdAt}
          variant="caption"
          color="text.secondary"
          sx={{ gridColumn: 2, textAlign: { xs: 'left', sm: 'right' } }}
        >
          {formatDateTime(item.createdAt)}
        </Typography>
        <Next
          sx={{ color: 'text.secondary', display: { xs: 'none', sm: 'block' } }}
          fontSize="small"
        />
      </ListItemButton>
    </Box>
  );
}

function Feed({ refresh }: { refresh: () => void }) {
  const { t } = useTranslation();
  const { bots } = useBots();
  const compact = useMediaQuery(useTheme().breakpoints.down('md'));
  const summary = useNotificationSummary();
  const [category, filter] = useState<Category | ''>('');
  const [botId, choose] = useState('');
  const [history, paginate] = useState<number[]>([]);
  const [baseline, setBaseline] = useState<number | null>(null);
  const [failure, setFailure] = useState('');
  const attempted = useRef(false);
  const before = history.at(-1);
  const params = new URLSearchParams();
  if (category) params.set('category', category);
  if (botId) params.set('botId', botId);
  if (before) params.set('before', String(before));
  const { data, error, isFetching, isFetchedAfterMount } = useQuery({
    ...readOptions<Inbox>('/api/notifications' + (params.size ? '?' + params : '')),
    staleTime: 0,
    refetchOnMount: 'always',
  });
  const initial = !before && !botId && !category;
  // A filtered view, a hidden tab or cached data must never clear unseen arrivals.
  useEffect(() => {
    if (!initial || !data || !isFetchedAfterMount || isFetching || error) return;
    function visit(inbox: Inbox) {
      if (document.hidden || attempted.current) return;
      attempted.current = true;
      setBaseline(inbox.seen);
      if (inbox.unread)
        void acknowledge(inbox.latest).catch(() => setFailure(t('notifications.receiptFailed')));
    }
    const visible = () => visit(data);
    visible();
    document.addEventListener('visibilitychange', visible);
    return () => document.removeEventListener('visibilitychange', visible);
  }, [data, initial, isFetchedAfterMount, isFetching, error, t]);
  const arriving = summary && data && summary.latest > data.latest && summary.unread > 0;
  const filtered = botId || category;
  const categoryOptions = ['', ...categories] as const;
  const label = (c: Category | '') => t(c ? 'notifications.category.' + c : 'notifications.all');
  function selectCategory(c: Category | '') {
    filter(c);
    paginate([]);
  }

  return (
    <>
      <PageHeader
        title={t('notifications.title')}
        subtitle={t('notifications.help')}
        actions={
          (!compact || arriving) && (
            <Button
              startIcon={<Refresh />}
              variant={arriving ? 'contained' : 'outlined'}
              onClick={refresh}
              disabled={isFetching}
            >
              {t(arriving ? 'notifications.arrivals' : 'notifications.refresh')}
            </Button>
          )
        }
      />
      <Stack sx={{ gap: 2 }}>
        {failure && <Alert severity="warning">{failure}</Alert>}
        <Stack
          direction="row"
          sx={{ gap: { xs: 1, md: 2 }, alignItems: 'center', justifyContent: 'space-between' }}
        >
          {compact ? (
            <TextField
              size="small"
              select
              value={category}
              label={t('notifications.type')}
              onChange={(e) => selectCategory(e.target.value as Category | '')}
              sx={{ flex: 1, minWidth: 0 }}
              slotProps={{ select: { displayEmpty: true }, inputLabel: { shrink: true } }}
            >
              {categoryOptions.map((c) => (
                <MenuItem value={c} key={c}>
                  {label(c)}
                </MenuItem>
              ))}
            </TextField>
          ) : (
            <Stack direction="row" sx={{ flexWrap: 'wrap', gap: 0.85 }}>
              {categoryOptions.map((c) => (
                <Chip
                  key={c}
                  label={label(c)}
                  aria-pressed={category === c}
                  variant={category === c ? 'filled' : 'outlined'}
                  color={category === c ? 'primary' : 'default'}
                  onClick={() => selectCategory(c)}
                />
              ))}
            </Stack>
          )}
          <TextField
            select
            size="small"
            label={t('notifications.source')}
            value={botId}
            onChange={(e) => {
              choose(e.target.value);
              paginate([]);
            }}
            sx={{ flex: 1, minWidth: { xs: 0, md: 175 }, maxWidth: { md: 240 } }}
            slotProps={{ select: { displayEmpty: true }, inputLabel: { shrink: true } }}
          >
            <MenuItem value="">{t('notifications.bots')}</MenuItem>
            {bots.map((bot) => (
              <MenuItem key={bot.id} value={bot.id}>
                {bot.name}
              </MenuItem>
            ))}
          </TextField>
          {compact && !arriving && (
            <IconButton
              disabled={isFetching}
              aria-label={t('notifications.refresh')}
              onClick={refresh}
            >
              <Refresh />
            </IconButton>
          )}
        </Stack>
        {error ? (
          <Alert
            severity="error"
            action={<Button onClick={refresh}>{t('notifications.refresh')}</Button>}
          >
            {localizedErrorMessage(error)}
          </Alert>
        ) : (
          <Paper variant="outlined" sx={{ overflow: 'hidden' }}>
            {!data || !isFetchedAfterMount ? (
              <Box sx={{ textAlign: 'center', py: 6 }}>
                <CircularProgress size={25} />
              </Box>
            ) : data.items.length ? (
              <List disablePadding>
                {data.items.map((item) => (
                  <Row key={item.id} item={item} fresh={item.id > (baseline ?? data.seen)} />
                ))}
              </List>
            ) : (
              <Stack
                sx={{
                  alignItems: 'center',
                  gap: 1,
                  py: 6,
                  px: 2,
                  textAlign: 'center',
                  color: 'text.secondary',
                }}
              >
                <Done />
                <Typography variant="body2">
                  {t(filtered ? 'notifications.noMatches' : 'notifications.empty')}
                </Typography>
              </Stack>
            )}
          </Paper>
        )}
        {before || data?.next ? (
          <Stack direction="row" sx={{ justifyContent: 'space-between' }}>
            <Button disabled={!before || isFetching} onClick={() => paginate(history.slice(0, -1))}>
              {t('notifications.newer')}
            </Button>
            <Button
              disabled={!data?.next || isFetching}
              onClick={() => {
                if (data?.next) paginate([...history, data.next]);
              }}
            >
              {t('notifications.older')}
            </Button>
          </Stack>
        ) : null}
      </Stack>
    </>
  );
}
export default function NotificationsPage() {
  const location = useLocation();
  const version = useSessionVersion();
  const [revision, reset] = useState(0);
  return (
    <Feed key={[location.key, version, revision].join('-')} refresh={() => reset((r) => r + 1)} />
  );
}
