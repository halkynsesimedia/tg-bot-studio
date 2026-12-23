import { useState } from 'react';
import { Avatar, type AvatarProps } from '@mui/material';

export function BotPortrait({ botId, children, ...props }: AvatarProps & { botId: string }) {
  const [missing, setMissing] = useState<string>();
  return (
    <Avatar
      {...props}
      src={missing === botId ? undefined : `/api/bots/${encodeURIComponent(botId)}/avatar`}
      slotProps={{
        ...props.slotProps,
        img: { alt: '', decoding: 'async', onError: () => setMissing(botId) },
      }}
    >
      {children}
    </Avatar>
  );
}
