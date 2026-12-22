import { BadRequestException } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { deflateSync } from 'node:zlib';
import { getUploadId, type UploadsService } from '../../uploads/uploads.service';
import { contentIssue, contentSchema, keyboardSchema, type Content } from './announcement';

function invalid(): never {
  throw new BadRequestException('Invalid announcement content');
}
export function parseAnnouncement(value: unknown) {
  if (!value || typeof value !== 'object') invalid();
  const v = value as Record<string, unknown>;
  const parsed = contentSchema.safeParse(v.content ?? {});
  const buttons = keyboardSchema.safeParse(v.buttons ?? []);
  if (!parsed.success || !buttons.success) invalid();
  const content = parsed.data;
  const messageText = String(v.messageText ?? '');
  if (v.mediaUrl) {
    if (content.files.length) invalid();
    const legacy = contentSchema.safeParse({ files: [{ kind: 'photo', value: v.mediaUrl }] });
    if (!legacy.success) invalid();
    content.files = legacy.data.files;
  }
  if (contentIssue(content, messageText, buttons.data)) invalid();
  if (content.extra?.kind === 'widget') {
    const html = content.extra.html;
    if (Buffer.byteLength(html) > 32768 || deflateSync(html, { level: 9 }).length > 4096) invalid();
  }
  return {
    messageText,
    mediaUrl: v.mediaUrl ? String(v.mediaUrl) : null,
    label: v.label ? String(v.label) : undefined,
    contentJson: v.content ? JSON.stringify(content) : null,
    buttonsJson: buttons.data.length ? JSON.stringify(buttons.data) : null,
  };
}

export function storedContent(row: {
  contentJson: string | null;
  mediaUrl: string | null;
}): Content {
  if (row.contentJson) return contentSchema.parse(JSON.parse(row.contentJson));
  return contentSchema.parse({
    files: row.mediaUrl ? [{ kind: 'photo', value: row.mediaUrl }] : [],
  });
}

// Called only for a freshly claimed review. Retry and winner delivery use the saved snapshot.
export async function freezeContent(
  tx: Prisma.TransactionClient,
  botId: string,
  json: string,
  uploads?: UploadsService,
) {
  const content = contentSchema.parse(JSON.parse(json));
  for (const [index, f] of content.files.entries()) {
    if ('uploadId' in f) {
      if (!uploads) invalid();
      const file = await uploads.claimAttachment(f.uploadId, tx);
      if (file.libraryBotId && file.libraryBotId !== botId) invalid();
      if (['photo', 'live_photo'].includes(f.kind) && file.size > 10_000_000) invalid();
      uploads.inputFile(file);
    } else if ('assetId' in f) {
      const asset = await tx.mediaAsset.findFirst({
        where: { botId, id: f.assetId, kind: f.kind },
      });
      if (!asset) invalid();
      const id = getUploadId(asset.value);
      if (id) {
        if (!uploads || asset.source !== 'upload') invalid();
        const file = await uploads.claimAttachment(id, tx);
        if (
          (file.libraryBotId && file.libraryBotId !== botId) ||
          (['photo', 'live_photo'].includes(f.kind) && file.size > 10_000_000)
        )
          invalid();
        uploads.inputFile(file);
        content.files[index] = { kind: f.kind, uploadId: id };
      } else content.files[index] = { kind: f.kind, value: asset.value };
    }
  }
  if (
    !contentSchema.safeParse(content).success ||
    content.files.some(
      (f) =>
        'value' in f &&
        /^https?:/i.test(f.value) &&
        (f.kind === 'video_note' || content.files[0].kind === 'live_photo'),
    )
  )
    invalid();
  return JSON.stringify(content);
}
