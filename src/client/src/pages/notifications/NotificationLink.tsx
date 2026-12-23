import { Badge, Box, ListItemButton, ListItemIcon, ListItemText } from '@mui/material';
import Bell from '@mui/icons-material/NotificationsNoneRounded';
import Ring from '@mui/icons-material/NotificationsActiveRounded';
import { Link, useLocation } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { RailTooltip, itemSx } from '../../components/sidebar/shared';
import { useNotificationSummary } from './summary';

export function NotificationLink({
  collapsed = false,
  onNavigate,
}: {
  collapsed?: boolean;
  onNavigate?: () => void;
}) {
  const { t } = useTranslation();
  const { pathname } = useLocation();
  const selected = pathname === '/notifications';
  const count = useNotificationSummary()?.unread ?? 0;
  const active = count > 0;
  const label = t('notifications.title');
  const hint = active ? t('notifications.unread', { count }) : label;
  return (
    <Box component="li" sx={{ listStyle: 'none' }}>
      <RailTooltip collapsed={collapsed} title={hint}>
        <ListItemButton
          component={Link}
          to="/notifications"
          onClick={onNavigate}
          aria-current={selected ? 'page' : undefined}
          aria-label={label}
          aria-description={active ? hint : undefined}
          selected={selected && !active}
          sx={(theme) => ({
            ...itemSx(theme, collapsed),
            ...(active && {
              color: theme.palette.mode === 'dark' ? '#ffd49a' : '#854606',
              bgcolor: theme.alpha(theme.palette.warning.main, 0.16),
              '&:hover': { bgcolor: theme.alpha(theme.palette.warning.main, 0.24) },
              '& .MuiListItemText-primary': { fontWeight: 650 },
            }),
          })}
        >
          <ListItemIcon aria-hidden="true">
            <Badge color="warning" variant="dot" invisible={!active || !collapsed}>
              {active ? <Ring /> : <Bell />}
            </Badge>
          </ListItemIcon>
          {!collapsed && (
            <ListItemText
              primary={label}
              slotProps={{ primary: { variant: 'body2', noWrap: true, sx: { fontWeight: 500 } } }}
            />
          )}
          {active && !collapsed && (
            <Box
              component="span"
              aria-live="polite"
              title={hint}
              sx={{
                ml: 1,
                minWidth: 22,
                px: 0.8,
                py: 0.2,
                borderRadius: 3,
                bgcolor: '#ffbc60',
                color: '#412600',
                fontWeight: 700,
                fontSize: 12,
                textAlign: 'center',
              }}
            >
              {count > 99 ? '99+' : count}
            </Box>
          )}
        </ListItemButton>
      </RailTooltip>
    </Box>
  );
}
