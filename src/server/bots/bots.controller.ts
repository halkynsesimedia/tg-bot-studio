import { StudioAgentAccess } from '../common/decorators/agent-access.decorator';
import { Body, Controller, Delete, Get, Param, Patch, Post, Put, Res } from '@nestjs/common';
import type { Response } from 'express';
import { BotsService } from './bots.service';
import { CreateBotDto, UpdateBotDto, UpdateModuleStateDto, ValidateTokenDto } from './dto/bots.dto';
import { callGetMe } from '../common/utils/telegram.util';
import { callCloudLogOut, isLocalTelegramBotApi } from '../common/utils/telegram-api.util';
import { BotAvatarService } from './bot-avatar.service';

/**
 * Bot registration and per-bot module toggle endpoints. Every route is
 * scoped by the studio JWT guard.
 */
@Controller('bots')
export class BotsController {
  /**
   * @param {BotsService} botsService - Bot CRUD service.
   */
  constructor(
    private readonly botsService: BotsService,
    private readonly avatars: BotAvatarService,
  ) {}

  @Get(':id/connections/:connectionId/avatar')
  async chatAvatar(
    @Param('id') id: string,
    @Param('connectionId') connectionId: string,
    @Res() response: Response,
  ) {
    const image = await this.avatars.get(id, connectionId);
    if (!image) return response.status(404).end();
    return response.type('jpeg').set('Cache-Control', 'private, max-age=300').send(image);
  }

  @Get(':id/support/threads/:telegramId/avatar')
  async supportAvatar(
    @Param('id') id: string,
    @Param('telegramId') telegramId: string,
    @Res() response: Response,
  ) {
    const image = await this.avatars.supportAvatar(id, Number(telegramId));
    response.setHeader('Cache-Control', 'private, max-age=300');
    if (!image) return response.status(404).end();
    return response.type('image/jpeg').send(image);
  }

  @Get(':id/avatar')
  async avatar(@Param('id') id: string, @Res() response: Response) {
    const image = await this.avatars.get(id);
    response.setHeader('Cache-Control', 'private, max-age=120');
    if (!image) return response.status(404).end();
    return response.type('image/jpeg').send(image);
  }

  /**
   * Lists all bots with runtime status and audience metrics.
   * @returns {object[]} Enriched bot records.
   */
  @StudioAgentAccess('read')
  @Get()
  list() {
    return this.botsService.findAll();
  }

  /**
   * Reports whether Studio is connected to a self-hosted local Telegram Bot API server.
   */
  @Get('api-mode')
  apiMode() {
    return { localApi: isLocalTelegramBotApi() };
  }

  /**
   * Validates a BotFather token via Telegram getMe without persisting.
   * @param {ValidateTokenDto} body - Token to verify.
   * @returns {Promise<object>} Validation result with bot profile.
   */
  @Post('validate')
  async validate(@Body() body: ValidateTokenDto) {
    let cloudLoggedOut = false;
    if (body.logoutFromCloud && isLocalTelegramBotApi()) {
      const logout = await callCloudLogOut(body.token);
      cloudLoggedOut = logout.ok;
    }
    const check = await callGetMe(body.token);
    return {
      ok: check.ok,
      bot: check.bot,
      description: check.description,
      localApi: isLocalTelegramBotApi(),
      cloudLoggedOut,
    };
  }

  /**
   * Registers a bot after credential validation.
   * @param {CreateBotDto} body - Token and optional display name.
   * @returns {Promise<object>} Created bot record.
   * @throws {BadRequestException} When Telegram rejects the token.
   */
  @Post()
  create(@Body() body: CreateBotDto) {
    return this.botsService.create(body);
  }

  /**
   * Fetches one bot with metrics.
   * @param {number} id - Studio bot identifier.
   * @returns {object} Enriched bot record.
   * @throws {NotFoundException} When the bot does not exist.
   */
  @StudioAgentAccess('read')
  @Get(':id')
  findOne(@Param('id') id: string) {
    return this.botsService.findOne(id);
  }

  /**
   * Updates bot metadata or enabled state.
   * @param {number} id - Studio bot identifier.
   * @param {UpdateBotDto} body - Patch fields.
   * @returns {Promise<object>} Updated bot record.
   */
  @Patch(':id')
  update(@Param('id') id: string, @Body() body: UpdateBotDto) {
    return this.botsService.update(id, body);
  }

  /**
   * Deletes a bot and all bot-scoped data.
   * @param {number} id - Studio bot identifier.
   * @returns {Promise<{success: boolean}>} Confirmation payload.
   */
  @Delete(':id')
  async remove(@Param('id') id: string) {
    await this.botsService.remove(id);
    return { success: true };
  }

  /**
   * Reads bot-level operational settings (IANA time zone).
   */
  @Get(':id/settings')
  getSettings(@Param('id') id: string) {
    return this.botsService.getBotSettings(id);
  }

  /**
   * Updates bot-level operational settings (IANA time zone).
   */
  @Patch(':id/settings')
  updateSettings(
    @Param('id') id: string,
    @Body() body: { timezone?: string; allowedGroupId?: string | null },
  ) {
    return this.botsService.updateBotSettings(id, body);
  }

  /**
   * Logs an existing bot out from Telegram Cloud Bot API so it can switch over
   * to the configured local telegram-bot-api server, then restarts its poller.
   */
  @Post(':id/cloud-logout')
  cloudLogOut(@Param('id') id: string) {
    return this.botsService.cloudLogOut(id);
  }

  /**
   * Lists all modules with effective state and config for a bot.
   * @param {number} id - Studio bot identifier.
   * @returns {object[]} Module descriptors.
   */
  @StudioAgentAccess('read')
  @Get(':id/modules')
  listModules(@Param('id') id: string) {
    return this.botsService.listModules(id);
  }

  /**
   * Toggles or reconfigures a module and hot-reloads the runtime.
   * @param {number} id - Studio bot identifier.
   * @param {string} moduleKey - Module registry key.
   * @param {UpdateModuleStateDto} body - Enabled flag and config.
   * @returns {Promise<object>} Updated module descriptor.
   */
  @StudioAgentAccess('write')
  @Put(':id/modules/:moduleKey')
  updateModule(
    @Param('id') id: string,
    @Param('moduleKey') moduleKey: string,
    @Body() body: UpdateModuleStateDto,
  ) {
    return this.botsService.updateModule(id, moduleKey, body);
  }

  /**
   * Runs diagnostic permission and health checks for a bot.
   * @param {number} id - Studio bot identifier.
   * @returns {Promise<object>} Diagnostic report.
   */
  @Get(':id/diagnostics')
  getDiagnostics(@Param('id') id: string) {
    return this.botsService.getDiagnostics(id);
  }

  /**
   * Applies a one-click starter feature bundle for a bot.
   * @param {number} id - Studio bot identifier.
   * @param {string} presetKey - Bundle key.
   * @returns {Promise<object>} Result.
   */
  @Post(':id/presets/:presetKey')
  applyPreset(@Param('id') id: string, @Param('presetKey') presetKey: string) {
    return this.botsService.applyPreset(id, presetKey);
  }

  /**
   * Simulates a message exchange in the in-studio sandbox simulator.
   * @param {number} id - Studio bot identifier.
   * @param {object} body - Payload with message text.
   * @returns {Promise<object>} Bot simulated response.
   */
  @Post(':id/simulator/send')
  simulateMessage(
    @Param('id') id: string,
    @Body()
    body: {
      message: string;
      flowId?: string;
      chatType?: 'private' | 'supergroup' | 'group';
      event?: 'message' | 'join' | 'leave' | 'chat_member';
    },
  ) {
    return this.botsService.simulateMessage(id, body.message, {
      chatType: body.chatType,
      event: body.event,
      flowId: body.flowId,
    });
  }

  /**
   * Simulates an inline callback button press through the real module chain.
   */
  @Post(':id/simulator/callback')
  simulateCallback(
    @Param('id') id: string,
    @Body() body: { callbackData: string; chatType?: 'private' | 'supergroup' | 'group' },
  ) {
    return this.botsService.simulateCallback(id, String(body.callbackData ?? ''), body.chatType);
  }

  /**
   * Clones a bot configuration to a new bot.
   */
  @Post(':id/clone')
  clone(@Param('id') id: string, @Body() body: { name?: string; token: string }) {
    return this.botsService.cloneBot(id, body);
  }

  /**
   * Exports a bot configuration bundle as JSON.
   */
  @Get(':id/export')
  export(@Param('id') id: string) {
    return this.botsService.exportConfig(id);
  }

  /**
   * Imports a bot configuration bundle into an existing bot.
   */
  @Post(':id/import')
  import(@Param('id') id: string, @Body() bundle: Record<string, unknown>) {
    return this.botsService.importConfig(id, bundle);
  }
}
