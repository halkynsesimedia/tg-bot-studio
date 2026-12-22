import { useEffect, useRef, useState } from 'react';
import { Avatar, Box, Stack, Typography } from '@mui/material';
import GroupsOutlinedIcon from '@mui/icons-material/GroupsOutlined';
import CampaignOutlinedIcon from '@mui/icons-material/CampaignOutlined';
import PersonOutlinedIcon from '@mui/icons-material/PersonOutlined';
import { useResource } from '../services/query';

export interface TelegramProfile {
  title: string;
  username: string | null;
  description: string | null;
  photo: string | null;
}

interface SummaryProps {
  title: string;
  username?: string | null;
  kind: string;
  expanded?: boolean;
}

export function TelegramProfileSummary({
  title,
  username,
  kind,
  expanded,
  profile,
}: SummaryProps & { profile?: TelegramProfile | null }) {
  const Icon =
    kind === 'channel'
      ? CampaignOutlinedIcon
      : kind === 'account'
        ? PersonOutlinedIcon
        : GroupsOutlinedIcon;
  const name = profile?.title || title;
  const handle = profile ? profile.username : username;
  return (
    <Stack direction="row" spacing={1.25} sx={{ alignItems: 'flex-start', minWidth: 0 }}>
      <Avatar
        aria-hidden="true"
        variant="rounded"
        src={profile?.photo ?? undefined}
        sx={{ width: expanded ? 56 : 36, height: expanded ? 56 : 36, flexShrink: 0 }}
        slotProps={{ img: { alt: '', decoding: 'async' } }}
      >
        <Icon fontSize={expanded ? 'medium' : 'small'} />
      </Avatar>
      <Stack spacing={0.25} sx={{ minWidth: 0 }}>
        <Typography
          variant={expanded ? 'subtitle1' : 'body2'}
          sx={{ fontWeight: 600, overflowWrap: 'anywhere' }}
        >
          {name}
        </Typography>
        {handle && (
          <Typography variant="caption" color="text.secondary">
            @{handle}
          </Typography>
        )}
        {profile?.description && (
          <Typography
            variant={expanded ? 'body2' : 'caption'}
            color="text.secondary"
            title={expanded ? undefined : profile.description}
            sx={{
              display: expanded ? 'block' : '-webkit-box',
              WebkitBoxOrient: 'vertical',
              WebkitLineClamp: expanded ? undefined : 2,
              overflow: 'hidden',
              overflowWrap: 'anywhere',
              whiteSpace: 'pre-line',
            }}
          >
            {profile.description}
          </Typography>
        )}
      </Stack>
    </Stack>
  );
}

export function LiveTelegramProfile({ endpoint, ...summary }: SummaryProps & { endpoint: string }) {
  const anchor = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(false);
  const { data, error, reload } = useResource<{ profile: TelegramProfile | null }>(
    visible ? endpoint : null,
  );

  useEffect(() => {
    const element = anchor.current;
    if (!element || typeof IntersectionObserver === 'undefined') {
      setVisible(true);
      return;
    }
    const observer = new IntersectionObserver(
      ([entry]) => setVisible(Boolean(entry?.isIntersecting)),
      { rootMargin: '80px' },
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!visible) return;
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') reload();
    }, 60_000);
    return () => window.clearInterval(timer);
  }, [visible, reload]);

  return (
    <Box
      ref={anchor}
      sx={{ minWidth: summary.expanded ? 0 : 180, maxWidth: summary.expanded ? undefined : 340 }}
    >
      <TelegramProfileSummary {...summary} profile={error ? null : data?.profile} />
    </Box>
  );
}
