import { useState } from 'react';
import { Box } from '@mui/material';

// Browser lazy loading can prefetch dozens of offscreen photos. Each cache miss
// here costs Telegram requests, so only start loads near the visible list.
let observer: IntersectionObserver | undefined;
function loadWhenVisible(img: HTMLImageElement | null) {
  if (!img) return;
  if (typeof IntersectionObserver === 'undefined') {
    img.src = img.dataset.src!;
    return;
  }
  observer ??= new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        const photo = entry.target as HTMLImageElement;
        observer?.unobserve(photo);
        if (photo.isConnected) photo.src = photo.dataset.src!;
      }
    },
    { rootMargin: '100px' },
  );
  observer.observe(img);
  return () => observer?.unobserve(img);
}

export function SupportAvatar({
  botId,
  id,
  name,
  size = 36,
}: {
  botId: string;
  id: number;
  name: string;
  size?: number;
}) {
  const src = `/api/bots/${encodeURIComponent(botId)}/support/threads/${id}/avatar`;
  const [failed, setFailed] = useState('');
  const initials = name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((word) => Array.from(word)[0])
    .join('')
    .toLocaleUpperCase();
  return (
    <Box
      component="span"
      aria-hidden
      sx={{
        display: 'grid',
        placeItems: 'center',
        position: 'relative',
        flexShrink: 0,
        width: size,
        height: size,
        borderRadius: '50%',
        overflow: 'hidden',
        bgcolor: 'action.selected',
        color: 'primary.main',
        fontSize: size * 0.36,
        fontWeight: 700,
      }}
    >
      {initials}
      {failed !== src && (
        <Box
          component="img"
          key={src}
          alt=""
          loading="lazy"
          decoding="async"
          ref={loadWhenVisible}
          data-src={src}
          onError={() => setFailed(src)}
          sx={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover' }}
        />
      )}
    </Box>
  );
}
