import { z } from 'zod';
import { fileSchema, type ComposerFile as SupportFile } from '../composer/files';
export { fileKinds } from '../composer/files';
export const extraKinds = ['contact', 'location', 'venue', 'poll', 'dice'] as const;
export const draftSchema = z.object({
  files: z.array(fileSchema).default([]),
  reply: z.object({ id: z.string(), summary: z.string() }).optional(),
  silent: z.boolean().optional(),
  spoiler: z.boolean().optional(),
  link: z.object({ label: z.string(), url: z.string() }).optional(),
  extra: z
    .object({ kind: z.enum(extraKinds), fields: z.record(z.string(), z.string()) })
    .optional(),
});
export type Options = z.infer<typeof draftSchema>;
export const empty: Options = { files: [] };
export interface ReplyDrafts {
  drafts: Record<string, string>;
  options: Record<string, Options>;
}

export function validation(options: Options, body: string) {
  const { files, extra, link } = options;
  const text = body.trim();
  const kind = files[0]?.kind;
  if (!text && !files.length && !extra) return 'empty';
  if (text.length > (files.length ? 1024 : 4096)) return 'limit';
  if (text && (extra || kind === 'sticker' || kind === 'video_note')) return 'noCaption';
  if (files.length > 10 || (files.length && extra)) return 'albumHint';
  if (files.some((f) => ['photo', 'live_photo'].includes(f.kind) && f.size > 10_000_000))
    return 'photoLimit';
  if (kind === 'live_photo' && (files.length !== 2 || files[1].kind !== 'photo')) return 'liveHint';
  if (
    files.length > 1 &&
    kind !== 'live_photo' &&
    (link ||
      !(
        files.every((f) => ['photo', 'video'].includes(f.kind)) ||
        files.every((f) => f.kind === 'document') ||
        files.every((f) => f.kind === 'audio')
      ))
  )
    return 'albumHint';
  if (link && (!link.label.trim() || !/^https?:\/\//i.test(link.url) || !URL.canParse(link.url)))
    return 'linkHint';
  if (extra) {
    const f = extra.fields;
    if (extra.kind === 'contact' && (!f.name?.trim() || !f.phone?.trim())) return 'incomplete';
    if (extra.kind === 'venue' && (!f.title?.trim() || !f.address?.trim())) return 'incomplete';
    if (
      ['location', 'venue'].includes(extra.kind) &&
      (!f.latitude?.trim() ||
        !f.longitude?.trim() ||
        !(Math.abs(Number(f.latitude)) <= 90 && Math.abs(Number(f.longitude)) <= 180))
    )
      return 'coordinates';
    if (extra.kind === 'poll') {
      const count = (f.options ?? '').split('\n').filter((v) => v.trim()).length;
      if (!f.question?.trim() || count < 2 || count > 10) return 'pollHint';
    }
  }
  return null;
}
export function payload(options: Options, body: string) {
  const { extra, files, reply, link, silent, spoiler } = options;
  const fields = extra?.fields;
  return {
    text: body.trim(),
    replyTo: reply?.id,
    link,
    silent: silent || undefined,
    spoiler: spoiler && canSpoil(files) ? true : undefined,
    files: files.map(({ kind, id, library }) =>
      library ? { kind, assetId: id } : { kind, uploadId: id },
    ),
    extra:
      extra && fields
        ? {
            kind: extra.kind,
            ...fields,
            ...(extra.kind === 'poll'
              ? {
                  options: fields.options
                    .split('\n')
                    .map((v) => v.trim())
                    .filter(Boolean),
                }
              : extra.kind === 'location' || extra.kind === 'venue'
                ? { latitude: Number(fields.latitude), longitude: Number(fields.longitude) }
                : extra.kind === 'dice'
                  ? { emoji: fields.emoji || '🎲' }
                  : {}),
          }
        : undefined,
  };
}
export function canSpoil(files: SupportFile[]) {
  return (
    files.length > 0 &&
    files.every((f) => ['photo', 'video', 'animation', 'live_photo'].includes(f.kind))
  );
}
