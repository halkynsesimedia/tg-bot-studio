// Checked against the runtime evaluator by the registry parity suite.
export const lockKeys = [
  'document',
  'photo',
  'video',
  'voice',
  'audio',
  'videonote',
  'gif',
  'sticker',
  'poll',
  'url',
  'invitelink',
  'button',
  'forward',
  'forwardchannel',
  'album',
  'anonchannel',
  'bot',
  'botlink',
  'cashtag',
  'checklist',
  'cjk',
  'command',
  'comment',
  'contact',
  'cyrillic',
  'email',
  'emoji',
  'emojicustom',
  'emojigame',
  'emojionly',
  'externalreply',
  'forwardbot',
  'forwardstory',
  'forwarduser',
  'game',
  'guestbot',
  'inline',
  'location',
  'phone',
  'rtl',
  'spoiler',
  'stickeranimated',
  'stickerpremium',
  'text',
  'zalgo',
  'all',
] as const;
export const lockPresets = {
  links: ['url', 'invitelink', 'botlink', 'button'],
  forwards: ['forward'],
  fun: ['sticker', 'gif', 'emojigame', 'game'],
} as const satisfies Record<string, readonly (typeof lockKeys)[number][]>;
export function lockSelection(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return [
    ...new Set(
      value
        .filter((v): v is string => typeof v === 'string')
        .map((v) => v.trim().toLowerCase())
        .filter(Boolean),
    ),
  ];
}
