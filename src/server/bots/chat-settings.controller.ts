import { validDomain } from '../modules/moderation/message-filters';
import { nightDefaults, validSchedule } from '../modules/night-mode/schedule';
import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  NotFoundException,
  Param,
  Put,
} from '@nestjs/common';
import { validModerationDuration } from '../common/utils/duration.util';
import { StudioException } from '../common/errors/studio-error';
import { PrismaService } from '../database/prisma.service';
import { ChatSettingsService } from '../bot-engine/chat-settings.service';
import { findModule, MODULE_REGISTRY } from '../bot-engine/module-registry';
import { safeJsonObjectParse } from '../common/utils/json.util';

/**
 * Per-chat module override endpoints powering the dashboard's per-group and
 * per-channel editors. Overrides merge on top of bot-level module config;
 * effective values apply to the live chat within the ChatSettingsService
 * cache TTL.
 */
@Controller('bots/:botId')
export class ChatSettingsController {
  /**
   * @param {PrismaService} prisma - Prisma ORM access service.
   * @param {ChatSettingsService} chatSettings - Per-chat settings layer.
   */
  constructor(
    private readonly prisma: PrismaService,
    private readonly chatSettings: ChatSettingsService,
  ) {}

  @Get('connections/:connectionId/modules')
  async forConnection(@Param('botId') botId: string, @Param('connectionId') connectionId: string) {
    const connection = await this.prisma.chatConnection.findFirst({
      where: { id: connectionId, botId },
    });
    if (!connection) throw new NotFoundException('Chat connection not found');
    const [rows, allowedGroup] = await Promise.all([
      this.prisma.botModule.findMany({
        where: { botId, isEnabled: 1 },
        select: { moduleKey: true },
      }),
      this.prisma.botSetting.findUnique({
        where: { botId_key: { botId, key: 'allowed_group_id' } },
      }),
    ]);
    const enabled = new Set(rows.map((row) => row.moduleKey));
    const available =
      Boolean(connection.isActive) &&
      /^-?\d+$/.test(connection.chatId) &&
      (!allowedGroup ||
        (connection.type === 'supergroup' && connection.chatId === allowedGroup.value));
    const modules = MODULE_REGISTRY.filter(
      (module) =>
        module.chatScoped && (connection.type !== 'channel' || module.key === 'reactions'),
    );
    return Promise.all(
      modules.map(async (module) => ({
        key: module.key,
        available,
        active:
          available &&
          enabled.has(module.key) &&
          (await this.chatSettings.isTargeted(botId, connection.chatId, module.key)),
        enabledForBot: enabled.has(module.key),
      })),
    );
  }

  @Get('modules/:moduleKey/chat-overrides')
  async listForModule(@Param('botId') botId: string, @Param('moduleKey') moduleKey: string) {
    this.assertChatScoped(moduleKey);
    const rows = await this.prisma.chatModuleSetting.findMany({
      where: { botId, moduleKey },
      orderBy: { chatId: 'asc' },
    });
    return rows.map((row) => ({
      chatId: row.chatId,
      override: safeJsonObjectParse(row.configJson, {}, 'chat-settings:list'),
    }));
  }

  /**
   * Reads one chat's override snapshot, the effective values (bot defaults
   * merged under the override), and whether anything is overridden.
   *
   * @param {number} botId - Owning bot id.
   * @param {string} chatId - Telegram chat id (numeric form).
   * @param {string} moduleKey - Module registry key.
   * @returns {Promise<object>} `{ moduleKey, chatId, override, effective, overridden }`.
   */
  @Get('chat-settings/:chatId/:moduleKey')
  async read(
    @Param('botId') botId: string,
    @Param('chatId') chatId: string,
    @Param('moduleKey') moduleKey: string,
  ) {
    this.assertChatScoped(moduleKey);
    this.assertNumericChatId(chatId);
    const override = await this.chatSettings.getOverride(botId, chatId, moduleKey);
    const effective = await this.chatSettings.getEffectiveConfig(botId, chatId, moduleKey);
    return {
      moduleKey,
      chatId,
      override: override ?? {},
      effective,
      overridden: override !== null,
    };
  }

  /**
   * Saves a chat-level override (replaces the previous one wholesale).
   *
   * @param {number} botId - Owning bot id.
   * @param {string} chatId - Telegram chat id (numeric form).
   * @param {string} moduleKey - Module registry key.
   * @param {Record<string, unknown>} body - Override fields to persist.
   * @returns {Promise<{success: boolean}>} Confirmation payload.
   */
  @Put('chat-settings/:chatId/:moduleKey')
  async save(
    @Param('botId') botId: string,
    @Param('chatId') chatId: string,
    @Param('moduleKey') moduleKey: string,
    @Body() body: Record<string, unknown>,
  ) {
    this.assertChatScoped(moduleKey);
    this.assertNumericChatId(chatId);
    this.assertOverrideFields(moduleKey, body ?? {});
    if (moduleKey === 'locks') {
      if (body?.lockWarns !== undefined && typeof body.lockWarns !== 'boolean')
        throw new BadRequestException('Invalid lock warning setting');
      for (const field of ['lockedTypes', 'allowlist']) {
        const list = body?.[field];
        if (list === undefined) continue;
        if (!Array.isArray(list) || list.some((item) => typeof item !== 'string'))
          throw new BadRequestException('Expected a list of strings for ' + field);
        body = {
          ...body,
          [field]: [
            ...new Set(list.map((item: string) => item.trim().toLowerCase()).filter(Boolean)),
          ],
        };
      }
      const previous = await this.chatSettings.getOverride(botId, chatId, moduleKey);
      if (previous && typeof body?.enabled === 'boolean' && Object.keys(body).length === 1) {
        body = { ...previous, enabled: body.enabled };
      }
      // Only Telegram commands can set penalties. Removing a lock also removes its penalty.
      if (previous?.lockRules && typeof previous.lockRules === 'object') {
        const selected = body?.lockedTypes;
        const rules = Object.entries(previous.lockRules);
        body = {
          ...body,
          lockRules: Object.fromEntries(
            rules.filter(([key]) => !Array.isArray(selected) || selected.includes(key)),
          ),
        };
      }
    }
    if (moduleKey === 'night-mode') {
      const config = { ...nightDefaults, ...body };
      if (!validSchedule(config))
        throw new StudioException(
          'NIGHT_SCHEDULE',
          'Use different HH:mm times and a valid time zone.',
        );
      const group = await this.prisma.chatConnection.findFirst({
        where: { botId, chatId, isActive: 1, type: { in: ['group', 'supergroup'] } },
      });
      if (config.enabled && (!group || !/^-[1-9]\d*$/.test(chatId)))
        throw new StudioException('NIGHT_GROUP', 'Select an active group.');
      body = config;
    }
    if (moduleKey === 'moderation') {
      for (const key of ['blockLinks', 'deleteForwardedFiles', 'deleteUnknownForwardedFiles']) {
        if (body?.[key] !== undefined && typeof body[key] !== 'boolean')
          throw new BadRequestException('Invalid filter switch');
      }
      if (
        body?.allowedDomains !== undefined &&
        (!Array.isArray(body.allowedDomains) ||
          body.allowedDomains.some((value) => typeof value !== 'string' || !validDomain(value)))
      ) {
        throw new StudioException('FILTER_DOMAIN', 'Enter one domain per line, without paths.');
      }
      for (const key of ['blocklistDurationSeconds', 'floodDurationSeconds']) {
        if (body?.[key] !== undefined && !validModerationDuration(body[key]))
          throw new StudioException(
            'MODERATION_DURATION',
            'Use 0 or a duration between 60 seconds and 365 days.',
          );
      }
    }
    await this.chatSettings.setOverride(botId, chatId, moduleKey, body ?? {});
    return { success: true };
  }

  /**
   * Removes a chat-level override so the chat falls back to bot defaults.
   *
   * @param {number} botId - Owning bot id.
   * @param {string} chatId - Telegram chat id (numeric form).
   * @param {string} moduleKey - Module registry key.
   * @returns {Promise<{success: boolean}>} Confirmation payload.
   */
  @Delete('chat-settings/:chatId/:moduleKey')
  async clear(
    @Param('botId') botId: string,
    @Param('chatId') chatId: string,
    @Param('moduleKey') moduleKey: string,
  ) {
    this.assertChatScoped(moduleKey);
    this.assertNumericChatId(chatId);
    await this.chatSettings.clearOverride(botId, chatId, moduleKey);
    return { success: true };
  }

  /**
   * Rejects module keys whose runtime never reads per-chat config, so the
   * API cannot store overrides that would silently do nothing.
   *
   * @param {string} moduleKey - Module registry key.
   * @returns {void}
   */
  private assertChatScoped(moduleKey: string): void {
    if (!findModule(moduleKey)?.chatScoped) {
      throw new BadRequestException(`Module "${moduleKey}" does not support per-chat settings.`);
    }
  }

  /**
   * Registry-driven field whitelist: an override may only set keys the module
   * actually defines (defaultConfig). Previously an arbitrary JSON blob could
   * be persisted and would ride along in every effective-config merge.
   *
   * @param {string} moduleKey - Module registry key.
   * @param {Record<string, unknown>} body - Submitted override fields.
   * @returns {void}
   */
  private assertOverrideFields(moduleKey: string, body: Record<string, unknown>): void {
    const definition = findModule(moduleKey);
    if (!definition) return; // assertChatScoped already rejected unknown modules
    const allowed = new Set(Object.keys(definition.defaultConfig ?? {}));
    if (typeof body.enabled === 'boolean') allowed.add('enabled');
    const unknown = Object.keys(body).filter((key) => !allowed.has(key));
    if (unknown.length > 0) {
      throw new BadRequestException(
        `Unknown override field(s) for "${moduleKey}": ${unknown.join(', ')}`,
      );
    }
  }

  /**
   * Rejects username chat ids: Telegram update events only address numeric
   * chat ids, so a `@username` override could never be applied.
   *
   * @param {string} chatId - Chat id from the URL.
   * @returns {void}
   */
  private assertNumericChatId(chatId: string): void {
    if (!/^-?\d+$/.test(chatId)) {
      throw new BadRequestException(
        'Only numeric chat ids support per-chat settings. Sync the bot first.',
      );
    }
  }
}
