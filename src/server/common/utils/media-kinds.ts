export const mediaKinds = [
  'photo',
  'video',
  'animation',
  'document',
  'audio',
  'voice',
  'video_note',
  'sticker',
  'live_photo',
] as const;

/** Default send mode for binary uploads. The composer can override this per use. */
export function detectMediaKind(
  name: string,
  mime: string,
  size: number,
): (typeof mediaKinds)[number] {
  const file = name.toLowerCase();
  if (mime === 'image/gif' || file.endsWith('.gif')) return 'animation';
  if (
    size <= 10_000_000 &&
    (/\.(png|jpe?g|webp)$/.test(file) || ['image/png', 'image/jpeg', 'image/webp'].includes(mime))
  )
    return 'photo';
  if (mime === 'video/mp4' || file.endsWith('.mp4')) return 'video';
  if (/\.(mp3|m4a)$/.test(file) || ['audio/mp4', 'audio/mpeg'].includes(mime)) return 'audio';
  if (/\.(oga|ogg|opus)$/.test(file) || mime === 'audio/ogg') return 'voice';
  if (file.endsWith('.tgs')) return 'sticker';
  return 'document';
}
