import { z } from 'zod';

// Pure contract used both before audience review and at queue admission.
import { mediaKinds } from '../../common/utils/media-kinds';
const field = z.string().trim().min(1).max(256);
const link = z
  .string()
  .max(2048)
  .url()
  .regex(/^https?:\/\//i);
const ref = z
  .string()
  .trim()
  .max(2048)
  .refine((s) => /^[\w-]+$/.test(s) || link.safeParse(s).success);
const media = z.union([
  z.object({ kind: z.enum(mediaKinds), uploadId: z.string().uuid() }).strict(),
  z.object({ kind: z.enum(mediaKinds), assetId: field }).strict(),
  z.object({ kind: z.enum(mediaKinds), value: ref }).strict(),
]);
const coords = { latitude: z.number().min(-90).max(90), longitude: z.number().min(-180).max(180) };
const source = {
  source: z.string().regex(/^@[a-zA-Z0-9_]{4,32}$/),
  messageId: z.number().int().positive(),
};
const extra = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('location'), ...coords }),
  z.object({ kind: z.literal('venue'), ...coords, title: field, address: field }),
  z.object({
    kind: z.literal('contact'),
    name: field,
    phone: field,
    lastName: field.optional(),
    vcard: z.string().max(2048).optional(),
  }),
  z.object({
    kind: z.literal('poll'),
    question: field.max(300),
    options: z.array(field.max(100)).min(1).max(12),
    multiple: z.boolean().optional(),
    anonymous: z.boolean().optional(),
    shuffle: z.boolean().optional(),
    hideResults: z.boolean().optional(),
    correct: z.array(z.number().int().min(0)).min(1).max(12).optional(),
    explanation: field.max(200).optional(),
    duration: z.number().int().min(5).max(2628000).optional(),
  }),
  z.object({ kind: z.literal('dice'), emoji: z.enum(['🎲', '🎯', '🏀', '⚽', '🎳', '🎰']) }),
  z.object({ kind: z.literal('copy'), ...source }),
  z.object({ kind: z.literal('forward'), ...source }),
  z.object({ kind: z.literal('game'), game: z.string().regex(/^[a-zA-Z0-9_]{1,64}$/) }),
  z.object({ kind: z.literal('widget'), html: z.string().trim().min(1).max(32768) }),
  z.object({ kind: z.literal('sharedWidget'), widgetId: field }),
]);
const bytes = (s: string) => new TextEncoder().encode(s).length;
const button = z
  .object({
    text: field.max(64),
    style: z.enum(['primary', 'success', 'danger']).optional(),
    icon_custom_emoji_id: z.string().regex(/^\d+$/).optional(),
    url: z
      .string()
      .max(2048)
      .url()
      .regex(/^(https?|tg):\/\//i)
      .optional(),
    callback_data: z
      .string()
      .min(1)
      .refine((s) => bytes(s) <= 64)
      .optional(),
    web_app: z.object({ url: link.regex(/^https:\/\//i) }).optional(),
    copy_text: z.object({ text: field }).optional(),
    switch_inline_query: z.string().max(256).optional(),
    switch_inline_query_current_chat: z.string().max(256).optional(),
  })
  .strict()
  .refine(
    (b) =>
      [
        b.url,
        b.callback_data,
        b.copy_text,
        b.web_app,
        b.switch_inline_query,
        b.switch_inline_query_current_chat,
      ].filter((v) => v !== undefined).length === 1,
  );
export const keyboardSchema = z
  .union([z.array(button).max(100), z.array(z.array(button).min(1).max(8)).max(100)])
  .refine((a) => a.flat().length <= 100);
export type Buttons = z.infer<typeof keyboardSchema>;
export function keyboardRows(buttons: Buttons) {
  return buttons.map((item) => (Array.isArray(item) ? item : [item]));
}

export const contentSchema = z
  .object({
    files: z.array(media).max(10).default([]),
    extra: extra.optional(),
    format: z.enum(['HTML', 'MarkdownV2', 'plain', 'richHTML', 'richMarkdown']).default('HTML'),
    silent: z.boolean().optional(),
    protect: z.boolean().optional(),
    spoiler: z.boolean().optional(),
    above: z.boolean().optional(),
    effect: z
      .string()
      .regex(/^\d{1,24}$/)
      .optional(),
    stars: z.number().int().min(1).max(25000).optional(),
    preview: z.enum(['off', 'above', 'small', 'large']).optional(),
    keyboard: z.enum(['remove', 'force', 'custom']).optional(),
    keys: z
      .array(z.array(field.max(64)).min(1).max(8))
      .min(1)
      .max(12)
      .optional(),
  })
  .strict();
export type Content = z.infer<typeof contentSchema>;
export type FileRef = Content['files'][number];
export function contentIssue(c: Content, text: string, buttons: Buttons) {
  const { files, extra, stars, spoiler, above, keyboard, keys } = c;
  const hasButtons = !!buttons.length || !!keyboard;
  const kind = files[0]?.kind;
  const rich = c.format.startsWith('rich');
  const album = files.length > 1 && kind !== 'live_photo' && !stars;
  if (!text.trim() && !files.length && !extra) return 'empty';
  if (rich && (extra || files.length)) return 'richOnly';
  if (c.preview && (extra || files.length || rich)) return 'previewOnly';
  if (
    (keyboard && buttons.length) ||
    (keyboard === 'custom' && !keys) ||
    (keyboard !== 'custom' && keys)
  )
    return 'keyboardError';
  if (extra && files.length) return 'oneType';
  if (extra?.kind === 'poll') {
    const { correct, options, multiple, explanation } = extra;
    if (
      correct?.some((n, i) => n >= options.length || (i > 0 && correct[i - 1] >= n)) ||
      (!multiple && (correct?.length ?? 0) > 1) ||
      (!correct && explanation)
    )
      return 'quizError';
  }
  if (hasButtons && (album || extra?.kind === 'forward' || extra?.kind === 'game'))
    return 'buttonConflict';
  if (
    text.trim() &&
    (kind === 'video_note' ||
      kind === 'sticker' ||
      (extra && !['copy', 'widget', 'sharedWidget'].includes(extra.kind)))
  )
    return 'captionError';
  if (text.length > (files.length || extra ? 1024 : 4096)) return 'limit';
  if (
    stars &&
    (!files.length ||
      !files.every((f) => ['photo', 'video'].includes(f.kind)) ||
      spoiler ||
      c.effect)
  )
    return 'starsError';
  if (
    files.some(
      (f) =>
        'value' in f && /^https?:/i.test(f.value) && ['live_photo', 'video_note'].includes(f.kind),
    )
  )
    return 'uploadOnly';
  if (
    kind === 'live_photo' &&
    (files.length !== 2 ||
      files[1].kind !== 'photo' ||
      files.some((f) => 'value' in f && /^https?:/i.test(f.value)))
  )
    return 'liveHint';
  if (
    album &&
    ![['photo', 'video'], ['document'], ['audio']].some((types) =>
      files.every((f) => types.includes(f.kind)),
    )
  )
    return 'albumHint';
  const visual =
    files.length > 0 &&
    files.every((f) => ['video', 'photo', 'animation', 'live_photo'].includes(f.kind));
  if (
    (spoiler && !visual) ||
    (above && !visual && !['widget', 'sharedWidget', 'copy'].includes(extra?.kind ?? ''))
  )
    return 'visualOnly';
  return null;
}
