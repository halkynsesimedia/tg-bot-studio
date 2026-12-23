import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  PayloadTooLargeException,
} from '@nestjs/common';
import type { Prisma, StoredUpload } from '@prisma/client';
import { greetingKeys, greetings, greetingSchema, greetingIssue } from '../modules/welcome/message';
import { detectMediaKind } from '../common/utils/media-kinds';
import { InputFile } from 'grammy';
import { withDbRetry } from '../database/db-retry';
import { PrismaService } from '../database/prisma.service';
import { parseAlbumFiles, parseAttachmentUpload } from '../common/utils/attachment-upload.util';
import { telegramUploadLimit } from '../common/utils/telegram-api.util';

export const UPLOAD_LIMIT = 512 * 1024 * 1024;
export const UPLOAD_CHUNK_SIZE = 4 * 1024 * 1024;
const UUID = '[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}';
const uploadReferencePattern = new RegExp(`^upload:(${UUID})$`);
const temporaryLifetime = 24 * 60 * 60_000;

export function getUploadId(value: string | null | undefined): string | undefined {
  return value?.match(uploadReferencePattern)?.[1];
}

@Injectable()
export class UploadsService {
  constructor(private readonly prisma: PrismaService) {}

  async create(body: Record<string, unknown>): Promise<StoredUpload> {
    const { fileName, size } = body;
    if (
      typeof fileName !== 'string' ||
      !fileName.trim() ||
      fileName === '.' ||
      fileName === '..' ||
      Buffer.byteLength(fileName) > 255 ||
      /[\p{Cc}/\\\u202a-\u202e\u2066-\u2069]/u.test(fileName) ||
      typeof size !== 'number' ||
      !Number.isSafeInteger(size) ||
      size <= 0
    ) {
      throw new BadRequestException('A nonempty file with a valid file name is required');
    }
    if (size > UPLOAD_LIMIT) throw new PayloadTooLargeException('File exceeds the 512 MB limit');
    const mime =
      typeof body.mime === 'string' && /^[\w.+-]{1,48}\/[\w.+-]{1,80}$/.test(body.mime)
        ? body.mime.toLowerCase()
        : 'application/octet-stream';
    const purpose = body.purpose === 'import' ? 'import' : 'attachment';
    const libraryBotId = body.botId;
    if (libraryBotId !== undefined) {
      if (purpose !== 'attachment' || typeof libraryBotId !== 'string' || !libraryBotId)
        throw new BadRequestException('Invalid attachment owner');
      if (
        !(await this.prisma.bot.findUnique({ where: { id: libraryBotId }, select: { id: true } }))
      )
        throw new NotFoundException('Missing bot');
    }
    await this.prisma.storedUpload.deleteMany({
      where: { retained: false, updatedAt: { lt: new Date(Date.now() - temporaryLifetime) } },
    });
    return this.prisma.storedUpload.create({
      data: { fileName, mime, size, purpose, libraryBotId },
    });
  }

  async get(id: string, db: Prisma.TransactionClient = this.prisma): Promise<StoredUpload> {
    const file = await db.storedUpload.findUnique({ where: { id } });
    if (!file) throw new NotFoundException('Upload not found');
    return file;
  }

  async requireComplete(
    id: string,
    db: Prisma.TransactionClient = this.prisma,
  ): Promise<StoredUpload> {
    const file = await this.get(id, db);
    if (!file.complete) throw new ConflictException('Upload is still in progress');
    return file;
  }

  async claimAttachment(
    id: string,
    db: Prisma.TransactionClient = this.prisma,
    botId?: string,
  ): Promise<StoredUpload> {
    const file = await this.requireComplete(id, db);
    if (botId && file.libraryBotId && file.libraryBotId !== botId)
      throw new NotFoundException('Attachment not found');
    if (file.purpose !== 'attachment')
      throw new BadRequestException('An attachment upload is required');
    if (file.retained && !file.orphanedAt) return file;
    return db.storedUpload.update({ where: { id }, data: { retained: true, orphanedAt: null } });
  }

  async claimConfigUploads(
    config: Record<string, unknown>,
    db: Prisma.TransactionClient = this.prisma,
    botId?: string,
  ): Promise<void> {
    for (const key of greetingKeys) {
      const spec = greetings[key];
      const raw = config[spec.message];
      if (raw == null) continue;
      const parsed = greetingSchema.safeParse(raw);
      const text = config[spec.text] ?? '';
      if (!parsed.success || typeof text !== 'string' || greetingIssue(parsed.data, text))
        throw new BadRequestException('Invalid ' + key + ' message');
      for (const file of parsed.data.content.files) {
        if ('uploadId' in file) {
          const stored = await this.claimAttachment(file.uploadId, db, botId);
          if (
            stored.size > telegramUploadLimit() ||
            (['photo', 'live_photo'].includes(file.kind) && stored.size > 10_000_000)
          )
            throw new BadRequestException('Attachment exceeds the Telegram size limit');
        } else if ('assetId' in file) {
          if (
            !botId ||
            !(await db.mediaAsset.findFirst({
              where: { botId, kind: file.kind, id: file.assetId },
              select: { id: true },
            }))
          )
            throw new BadRequestException('Unavailable library attachment');
        }
      }
    }
    for (const value of [config.mediaUrl, config.goodbyeMediaUrl]) {
      const id = getUploadId(typeof value === 'string' ? value : null);
      if (id) await this.claimAttachment(id, db, botId);
    }
  }

  async requireImport(id: string): Promise<StoredUpload> {
    const file = await this.requireComplete(id);
    if (file.purpose !== 'import') throw new BadRequestException('An import upload is required');
    return file;
  }

  async *textLines(file: StoredUpload): AsyncGenerator<string> {
    const decoder = new TextDecoder();
    let tail = '';
    for await (const chunk of this.read(file)) {
      const lines = (tail + decoder.decode(chunk, { stream: true })).split('\n');
      tail = lines.pop() ?? '';
      for (const line of [...lines, tail]) {
        if (line.length > 1024 * 1024)
          throw new PayloadTooLargeException('Import line exceeds 1 MB');
      }
      for (const line of lines) yield line.replace(/\r$/, '');
    }
    tail += decoder.decode();
    if (tail) yield tail.replace(/\r$/, '');
  }

  async resolveAlbum(
    value: unknown,
    db: Prisma.TransactionClient = this.prisma,
    botId?: string,
  ): Promise<
    | { position: number; fileName: string; uploadId?: string; data: Buffer<ArrayBuffer> }[]
    | undefined
  > {
    if (!Array.isArray(value) || !value.some((item) => item?.uploadId))
      return parseAlbumFiles(value);
    if (value.length === 1 || value.length > 10) {
      throw new BadRequestException('An album must contain 2 to 10 files');
    }
    let bytes = 0;
    const files = [];
    for (const [position, item] of value.entries()) {
      if (typeof item?.uploadId === 'string') {
        const file = await this.claimAttachment(item.uploadId, db, botId);
        bytes += file.size;
        files.push({ position, fileName: file.fileName, uploadId: file.id, data: Buffer.alloc(0) });
      } else {
        const file = parseAttachmentUpload(item);
        bytes += file.data.length;
        files.push({ position, ...file });
      }
      if (bytes > UPLOAD_LIMIT)
        throw new PayloadTooLargeException('Album exceeds the 512 MB limit');
    }
    return files;
  }

  async acceptChunk(
    id: string,
    offset: number,
    body: AsyncIterable<Buffer>,
  ): Promise<StoredUpload> {
    const file = await this.get(id);
    if (file.complete || offset !== file.received) {
      throw new ConflictException('Upload offset has changed');
    }
    const expected = Math.min(UPLOAD_CHUNK_SIZE, file.size - offset);
    const data = Buffer.allocUnsafe(expected);
    let received = 0;
    for await (const part of body) {
      if (received + part.length > expected)
        throw new PayloadTooLargeException('Upload chunk is too large');
      data.set(part, received);
      received += part.length;
    }
    if (received !== expected) throw new BadRequestException('Upload chunk is incomplete');

    const nextOffset = offset + expected;
    return withDbRetry(
      () =>
        this.prisma.$transaction(async (tx) => {
          const result = await tx.storedUpload.updateMany({
            where: { id, received: offset, complete: false },
            data: {
              received: nextOffset,
              complete: nextOffset === file.size,
              ...(nextOffset === file.size && file.libraryBotId && { retained: true }),
            },
          });
          if (result.count !== 1) throw new ConflictException('Upload offset has changed');
          await tx.storedUploadChunk.create({ data: { uploadId: id, offset, data } });
          // Publishing the last chunk and indexing its attachment are one transaction.
          // A lost chunk response can safely be recovered via GET /uploads/:id.
          if (nextOffset === file.size && file.libraryBotId) {
            await tx.mediaAsset.create({
              data: {
                botId: file.libraryBotId,
                name: file.fileName,
                source: 'upload',
                value: 'upload:' + id,
                kind: detectMediaKind(file.fileName, file.mime, file.size),
                mimeType: file.mime,
                fileSize: file.size,
                createdAt: new Date().toISOString(),
              },
            });
          }
          return tx.storedUpload.findUniqueOrThrow({ where: { id } });
        }),
      'upload chunk',
    );
  }

  async cancel(id: string): Promise<void> {
    await this.prisma.storedUpload.deleteMany({ where: { id, retained: false } });
  }

  async *read(
    file: StoredUpload,
    start = 0,
    end = file.size - 1,
    db: Prisma.TransactionClient = this.prisma,
  ): AsyncGenerator<Uint8Array> {
    for (
      let offset = Math.floor(start / UPLOAD_CHUNK_SIZE) * UPLOAD_CHUNK_SIZE;
      offset <= end;
      offset += UPLOAD_CHUNK_SIZE
    ) {
      const chunk = await db.storedUploadChunk.findUnique({
        where: { uploadId_offset: { uploadId: file.id, offset } },
        select: { data: true },
      });
      if (!chunk) throw new Error('Stored upload is missing a chunk');
      yield chunk.data.subarray(
        Math.max(0, start - offset),
        Math.min(end - offset + 1, chunk.data.length),
      );
    }
  }

  inputFile(file: StoredUpload): InputFile {
    if (file.size > telegramUploadLimit()) {
      throw new PayloadTooLargeException(
        'This file exceeds the configured Telegram Bot API upload limit',
      );
    }
    return new InputFile(() => this.read(file), file.fileName);
  }
}
