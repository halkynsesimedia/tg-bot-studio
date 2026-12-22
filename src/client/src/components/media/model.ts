import type { MediaAssetRow } from '../../../../server/modules/media-library/media-asset.entity';
import { uploadFileUrl, uploadReferenceId } from '../../services/upload';
import { describeAttachment } from '../../utils/mediaAttachment';
import { fileKinds, type ComposerFile } from '../../pages/modules/composer/files';
export type Asset = MediaAssetRow;
export type Changes = Partial<Pick<Asset, 'name' | 'folder' | 'tags' | 'favorite'>>;
export type PickerOptions = {
  botId: string;
  max?: number;
  excluded?: string[];
  allowed?: (file: Asset) => boolean;
  hint?: string;
  localOnly?: boolean;
  album?: boolean;
  onPick?: (assets: Asset[]) => void;
};
export const libraryUrl = (botId: string) => '/api/bots/' + botId + '/media';
export const localId = (file: Asset) =>
  file.source === 'upload' ? uploadReferenceId(file.value) : undefined;
export function attachment(file: Asset) {
  const id = localId(file);
  return {
    fileName: file.name,
    src: id ? uploadFileUrl(id) : undefined,
    mime: file.mimeType,
    size: file.fileSize,
  };
}
export function composerFiles(assets: Asset[]): ComposerFile[] {
  return assets.map((file) => {
    const id = localId(file);
    return {
      id: id ?? file.id,
      library: !id,
      saved: true,
      kind: fileKinds.find((k) => k === file.kind) ?? 'document',
      size: file.fileSize ?? 0,
      mime: file.mimeType ?? '',
      name: file.name,
    };
  });
}
export function category(file: Asset) {
  if (['photo', 'sticker', 'live_photo'].includes(file.kind)) return 'images';
  if (['video', 'video_note', 'animation'].includes(file.kind)) return 'videos';
  if (['audio', 'voice'].includes(file.kind)) return 'audio';
  const { kind } = describeAttachment(attachment(file));
  return kind === 'archive'
    ? 'archives'
    : kind === 'code'
      ? 'code'
      : kind === 'file'
        ? 'other'
        : 'documents';
}
export const groups = ['images', 'videos', 'audio', 'documents', 'archives', 'code', 'other'];
export function selectFiles(
  files: Asset[],
  { max = 1, excluded = [], localOnly, allowed, album }: PickerOptions,
) {
  return (
    files.length > 0 &&
    files.length <= max &&
    new Set(files.map((f) => f.id)).size === files.length &&
    files.every((f) => {
      const id = localId(f);
      return (
        !excluded.includes(id ?? f.id) &&
        (!localOnly || !!id) &&
        (!album || files.length === 1 || !!id) &&
        (!allowed || allowed(f))
      );
    })
  );
}
export function filterFiles(
  rows: Asset[],
  filter: {
    query: string;
    kind: string;
    folder: string;
    starred: boolean;
    source: string;
    sort: string;
  },
) {
  const fold = (text: string) =>
    text
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replaceAll('ı', 'i');
  const words = fold(filter.query.trim()).split(/\s+/);
  const items = rows.filter((r) => {
    if (
      (filter.starred && !r.favorite) ||
      (filter.kind && category(r) !== filter.kind) ||
      (filter.source && r.source !== filter.source) ||
      (filter.folder && r.folder !== filter.folder)
    )
      return false;
    const index = fold(
      [r.name, r.folder, r.tags, r.mimeType, r.kind, r.source === 'url' ? r.value : ''].join(' '),
    );
    return words.every((w) => index.includes(w));
  });
  if (filter.sort === 'size') return items.sort((a, b) => (b.fileSize ?? 0) - (a.fileSize ?? 0));
  if (filter.sort === 'name')
    return items.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
  return items.sort(
    (a, b) =>
      (b.createdAt ?? '').localeCompare(a.createdAt ?? '') * (filter.sort === 'oldest' ? -1 : 1),
  );
}
