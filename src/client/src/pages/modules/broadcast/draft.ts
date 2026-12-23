import { z } from 'zod';
import {
  contentSchema,
  contentIssue,
  keyboardSchema,
  type Content,
} from '../../../../../server/modules/broadcast/announcement';
import { fileSchema, fileKinds } from '../composer/files';
export const specialFields = {
  text: [],
  poll: ['question', 'options'],
  quiz: ['question', 'options', 'correct', 'explanation'],
  location: ['latitude', 'longitude'],
  venue: ['title', 'address', 'latitude', 'longitude'],
  contact: ['name', 'phone', 'lastName', 'vcard'],
  dice: ['emoji'],
  copy: ['source', 'messageId'],
  forward: ['source', 'messageId'],
  game: ['game'],
  widget: ['html'],
  sharedWidget: ['widgetId'],
};
export type Mode = keyof typeof specialFields;
export const variantSchema = z.object({
  messageText: z.string(),
  files: z.array(fileSchema),
  mode: z.enum(Object.keys(specialFields) as [Mode, ...Mode[]]),
  fields: z.record(z.string(), z.string()),
  format: z.enum(['HTML', 'MarkdownV2', 'plain', 'richHTML', 'richMarkdown']),
  buttons: z.string(),
  mediaUrl: z.string(),
  mediaKind: z.enum(fileKinds),
  keyboard: z.enum(['inline', 'custom', 'remove', 'force']),
  keys: z.string(),
  silent: z.boolean(),
  protect: z.boolean(),
  spoiler: z.boolean(),
  above: z.boolean(),
  effect: z.string(),
  preview: z.string(),
  paid: z.boolean(),
  stars: z.string(),
  anonymous: z.boolean(),
  multiple: z.boolean(),
  shuffle: z.boolean(),
  hideResults: z.boolean(),
  duration: z.string(),
});
export type Variant = z.infer<typeof variantSchema>;
export function blank(): Variant {
  return {
    mode: 'text',
    messageText: '',
    fields: {},
    files: [],
    format: 'HTML',
    buttons: '',
    mediaUrl: '',
    mediaKind: 'photo',
    keyboard: 'inline',
    keys: '',
    silent: false,
    protect: false,
    spoiler: false,
    above: false,
    effect: '',
    preview: 'auto',
    paid: false,
    stars: '',
    anonymous: true,
    multiple: false,
    shuffle: false,
    hideResults: false,
    duration: '',
  };
}
export function hasContent(v: Variant) {
  return !!(
    v.messageText.trim() ||
    v.mediaUrl.trim() ||
    v.files.length ||
    v.mode !== 'text' ||
    v.buttons ||
    v.keys
  );
}
function extra(v: Variant) {
  const f = v.fields,
    kind = v.mode;
  if (kind === 'text') return;
  if (kind === 'dice') return { kind, emoji: f.emoji || '🎲' };
  if (kind === 'poll' || kind === 'quiz')
    return {
      kind: 'poll',
      question: f.question,
      options: (f.options ?? '')
        .split('\n')
        .map((o) => o.trim())
        .filter(Boolean),
      correct: kind === 'quiz' ? (f.correct ?? '').split(',').map((n) => Number(n) - 1) : undefined,
      explanation: (kind === 'quiz' && f.explanation) || undefined,
      duration: v.duration ? Number(v.duration) : undefined,
      anonymous: v.anonymous,
      multiple: v.multiple,
      shuffle: v.shuffle,
      hideResults: v.hideResults,
    };
  if (kind === 'location' || kind === 'venue')
    return {
      kind,
      title: f.title,
      address: f.address,
      latitude: f.latitude?.trim() ? Number(f.latitude) : undefined,
      longitude: f.longitude?.trim() ? Number(f.longitude) : undefined,
    };
  if (kind === 'copy' || kind === 'forward')
    return { kind, source: f.source, messageId: Number(f.messageId) };
  return { kind, ...Object.fromEntries(specialFields[kind].map((k) => [k, f[k] || undefined])) };
}
export function prepare(v: Variant) {
  let input: unknown = [];
  try {
    if (v.keyboard === 'inline' && v.buttons.trim()) input = JSON.parse(v.buttons);
  } catch {
    return { error: 'buttonsError' } as const;
  }
  const buttons = keyboardSchema.safeParse(input);
  if (!buttons.success) return { error: 'buttonsError' } as const;
  const files: Content['files'] = v.files.map(({ kind, id, library }) =>
    library ? { kind, assetId: id } : { kind, uploadId: id },
  );
  if (v.mediaUrl.trim()) files.push({ kind: v.mediaKind, value: v.mediaUrl.trim() });
  if (v.files.some((f) => ['photo', 'live_photo'].includes(f.kind) && f.size > 10_000_000))
    return { error: 'photoLimit' } as const;
  const content = contentSchema.safeParse({
    files,
    format: v.format,
    extra: extra(v),
    silent: v.silent,
    protect: v.protect,
    above: v.above,
    spoiler: v.spoiler,
    effect: v.effect.trim() || undefined,
    preview: v.preview === 'auto' ? undefined : v.preview,
    stars: v.paid ? Number(v.stars) : undefined,
    keyboard: v.keyboard === 'inline' ? undefined : v.keyboard,
    keys:
      v.keyboard === 'custom'
        ? v.keys
            .trim()
            .split('\n')
            .map((r) => r.split('|').map((k) => k.trim()))
        : undefined,
  });
  if (!content.success)
    return {
      error:
        v.paid && !(Number(v.stars) >= 1 && Number(v.stars) <= 25000) ? 'starsError' : 'invalid',
    } as const;
  const messageText = v.messageText.trim();
  const error = contentIssue(content.data, messageText, buttons.data);
  if (error) return { error } as const;
  return { data: { messageText, buttons: buttons.data, content: content.data } } as const;
}
