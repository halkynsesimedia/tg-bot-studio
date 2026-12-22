import { z } from 'zod';
import { BadRequestException, Injectable } from '@nestjs/common';
import { MediaAssetModel } from './media-asset.model';
import { MEDIA_KINDS } from './media-asset.constants';
import { toMediaAssetRow } from './media-asset.mapper';
import { BotModel } from '../../bots/bot.model';
import { LiveEventsService } from '../../common/live/live-events.service';

/**
 * Shared media library service: per-bot uploads and reusable URL / file_id assets for
 * every media-capable composer in the studio (welcome, broadcast, drip,
 * autoresponder, scheduled posts).
 */
@Injectable()
export class MediaLibraryService {
  /**
   * @param {MediaAssetModel} mediaModel - Media asset persistence model.
   * @param {BotModel} botModel - Bot existence checks.
   * @param {LiveEventsService} live - Live change bus for SSE pings.
   */
  constructor(
    private readonly mediaModel: MediaAssetModel,
    private readonly botModel: BotModel,
    private readonly live: LiveEventsService,
  ) {}

  /**
   * Lists the library of a bot.
   * @param {number} botId - Owning bot id.
   * @returns {Promise<object[]>} Asset rows, newest first.
   */
  async list(botId: string) {
    const assets = await this.mediaModel.list(botId);
    return assets.map(toMediaAssetRow);
  }

  /**
   * Adds an asset to the library.
   * @param {number} botId - Owning bot id.
   * @param {Record<string, unknown>} body - name, source (url|file_id), value,
   * kind, mimeType, fileSize, tags.
   * @returns {Promise<object>} Created asset row.
   */
  async create(botId: string, body: Record<string, unknown>) {
    await this.botModel.findById(botId);
    const name = String(body.name ?? '').trim();
    const value = String(body.value ?? '').trim();
    if (!name) throw new BadRequestException('name is required');
    if (!value) throw new BadRequestException('value is required');

    const source = String(body.source ?? 'url');
    if (source !== 'url' && source !== 'file_id') {
      throw new BadRequestException('source must be url or file_id');
    }
    if (source === 'url' && !/^https?:\/\//i.test(value)) {
      throw new BadRequestException('url assets must start with http(s)://');
    }
    if (source === 'file_id' && !/^[\w-]+$/.test(value))
      throw new BadRequestException('Invalid Telegram file ID');
    const kind = String(body.kind ?? 'photo');
    if (!(MEDIA_KINDS as readonly string[]).includes(kind)) {
      throw new BadRequestException(`kind must be one of: ${MEDIA_KINDS.join(', ')}`);
    }

    const created = await this.mediaModel.create({
      botId,
      name,
      source,
      value,
      kind,
      mimeType: body.mimeType ? String(body.mimeType) : null,
      fileSize: Number.isFinite(Number(body.fileSize)) ? Number(body.fileSize) : null,
      tags: body.tags ? String(body.tags) : null,
    });
    this.live.emit('media', botId);
    return toMediaAssetRow(created);
  }

  async modify(botId: string, body: unknown) {
    const parsed = z
      .object({
        ids: z.array(z.string().min(1).max(128)).min(1).max(500),
        patch: z
          .object({
            name: z.string().trim().min(1).max(255).optional(),
            favorite: z.boolean().optional(),
            folder: z.string().trim().max(80).nullable().optional(),
            tags: z.string().trim().max(300).nullable().optional(),
          })
          .strict()
          .nullable(),
      })
      .strict()
      .safeParse(body);
    if (!parsed.success) throw new BadRequestException('Invalid selection');
    const { ids, patch } = parsed.data;
    if (
      new Set(ids).size !== ids.length ||
      (patch && (!Object.keys(patch).length || (patch.name && ids.length !== 1)))
    )
      throw new BadRequestException('Invalid selection');
    const result = await this.mediaModel.modify(botId, ids, patch);
    this.live.emit('media', botId);
    return result;
  }
  /**
   * Deletes an asset.
   * @param {number} botId - Owning bot id.
   * @param {number} id - Asset id.
   * @returns {Promise<{success: boolean}>} Confirmation payload.
   */
  async remove(botId: string, id: string) {
    await this.mediaModel.remove(botId, id);
    this.live.emit('media', botId);
    return { success: true };
  }
}
