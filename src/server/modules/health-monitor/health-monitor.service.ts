import {
  BadRequestException,
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import type { Bot } from 'grammy';
import { BotPoolService } from '../../bot-engine/bot-pool.service';
import { HealthModel } from './health.model';
import { BotModel } from '../../bots/bot.model';
import { SystemSettingsService } from '../../database/system-settings.service';
import { LiveEventsService } from '../../common/live/live-events.service';
import { createTelegramBot } from '../../common/utils/telegram-api.util';

/** Alert settings for one bot. */
export interface HealthAlertSettings {
  enabled: boolean;
  /** Telegram chat id receiving the alerts (group, channel, or private). */
  alertChatId: string;
}

/** Studio-global fallback alert transport (settable in env or system settings). */
export interface OperatorAlertSettings {
  botToken: string;
  chatId: string;
}

/** Runtime status remembered between sweeps. */
type SweepStatus = 'active' | 'starting' | 'failed' | 'stopped' | 'inactive' | 'retrying';

/**
 * Bot health monitor: periodically reconciles every active bot's runtime
 * status, records state transitions as health events, and pushes Telegram
 * alerts to a configured chat when a bot fails, starts recovering, or
 * recovers.
 *
 * Delivery never depends solely on the sick bot: when the bot's own API
 * cannot send (exactly the token_revoked case an operator must hear about),
 * the alert falls back to the studio-wide operator bot
 * (`HEALTH_ALERT_BOT_TOKEN` + `HEALTH_ALERT_CHAT_ID`, or system settings), and
 * undelivered alerts retry on the next sweeps for 24 hours.
 */
@Injectable()
export class HealthMonitorService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(HealthMonitorService.name);
  private readonly lastStatus = new Map<string, SweepStatus>();
  private readonly sweepTimer: ReturnType<typeof setInterval>;
  private operatorBot: { token: string; bot: Bot } | null = null;
  private isRunning = false;

  /**
   * @param {BotModel} botModel - Bot rows and existence checks.
   * @param {BotPoolService} pool - Runtime status source.
   * @param {HealthModel} healthModel - Health event persistence.
   * @param {SystemSettingsService} settings - Per-bot alert settings.
   * @param {LiveEventsService} live - Live change bus for SSE pings.
   */
  constructor(
    private readonly botModel: BotModel,
    private readonly pool: BotPoolService,
    private readonly healthModel: HealthModel,
    private readonly settings: SystemSettingsService,
    private readonly live: LiveEventsService,
  ) {
    this.sweepTimer = setInterval(() => void this.sweep(), 60_000);
  }

  /**
   * Runs the first sweep once the app finished booting (pool populated).
   * @returns {Promise<void>} Resolves after the initial sweep.
   */
  async onModuleInit(): Promise<void> {
    await this.sweep();
  }

  /**
   * Stops the sweeper.
   * @returns {void}
   */
  onModuleDestroy(): void {
    clearInterval(this.sweepTimer);
  }

  /**
   * Reconciles runtime statuses, records transitions, and dispatches alerts.
   * @returns {Promise<void>} Resolves after one full sweep.
   */
  async sweep(): Promise<void> {
    if (this.isRunning) return;
    this.isRunning = true;
    try {
      const bots = await this.botModel.findAll();
      for (const bot of bots) {
        const status = this.pool.getStatus(bot.id, bot.isActive === 1);
        const previous = this.lastStatus.get(bot.id);
        this.lastStatus.set(bot.id, status);
        if (previous === undefined || previous === status) continue;

        if (status === 'failed') {
          await this.recordAndNotify(
            bot.id,
            bot.name,
            'failed',
            'Bot polling failed',
            `Poller gave up after repeated crashes. ${this.pool.getRuntimeInfo(bot.id).lastError ?? ''}`.trim(),
          );
        } else if (status === 'retrying') {
          await this.recordAndNotify(
            bot.id,
            bot.name,
            'recovering',
            'Bot is recovering',
            'Poller crashed and auto-restart is in progress.',
          );
        } else if (status === 'active' && (previous === 'failed' || previous === 'retrying')) {
          await this.recordAndNotify(
            bot.id,
            bot.name,
            'recovered',
            'Bot recovered',
            'Polling is healthy again.',
          );
        } else if (status === 'stopped' && ['active', 'retrying', 'starting'].includes(previous)) {
          // Informational only — the operator paused it, no Telegram alert.
          await this.healthModel.create({
            botId: bot.id,
            level: 'stopped',
            reason: null,
            message: 'Bot paused by operator.',
            notified: 1,
          });
          this.live.emit('health', bot.id);
        }
      }
      await this.retryUndelivered();
    } catch (error) {
      this.logger.warn(
        `Health sweep failed: ${error instanceof Error ? error.message : String(error)}`,
      );
    } finally {
      this.isRunning = false;
    }
  }

  /**
   * Re-attempts delivery of alerts that failed on their first pass (the sick
   * bot itself, transient network) while the condition persisted — deduped by
   * the notified flag.
   * @returns {Promise<void>} Resolves after the retry pass.
   */
  private async retryUndelivered(): Promise<void> {
    const undelivered = await this.healthModel.listUndelivered();
    for (const event of undelivered) {
      const config = await this.getSettings(event.botId);
      if (
        !config.enabled ||
        !config.alertChatId ||
        (await this.healthModel.managed(config.alertChatId))
      )
        continue;
      const bot = await this.botModel.findById(event.botId);
      const text = `🔁 ${event.message} (${bot?.name ?? `bot ${event.botId}`})`;
      if (await this.deliver(event.botId, config.alertChatId, text)) {
        await this.healthModel.markNotified(event.id);
      }
    }
  }

  /**
   * Reads alert settings of a bot (disabled until configured).
   * @param {number} botId - Owning bot id.
   * @returns {Promise<HealthAlertSettings>} Effective settings.
   */
  async getSettings(botId: string): Promise<HealthAlertSettings> {
    return {
      enabled: this.settings.getBotSetting(botId, 'healthAlertsEnabled') === '1',
      alertChatId: this.settings.getBotSetting(botId, 'healthAlertChatId') ?? '',
    };
  }

  /**
   * Updates alert settings of a bot.
   * @param {number} botId - Owning bot id.
   * @param {HealthAlertSettings} body - Patch payload.
   * @returns {Promise<HealthAlertSettings>} Effective settings after the update.
   */
  async updateSettings(botId: string, body: HealthAlertSettings): Promise<HealthAlertSettings> {
    const chatId = String(body.alertChatId ?? '').trim();
    if (chatId && !/^-?\d+$/.test(chatId)) {
      throw new BadRequestException('alertChatId must be a numeric Telegram chat id');
    }
    await this.settings.setBotSetting(botId, 'healthAlertsEnabled', body.enabled ? '1' : '0');
    await this.settings.setBotSetting(botId, 'healthAlertChatId', chatId);
    return this.getSettings(botId);
  }

  /**
   * Reads the studio-global operator alert transport. Environment wins over
   * system settings so Docker deployments can configure it without a login.
   * @returns {Promise<OperatorAlertSettings>} Operator bot token + chat id.
   */
  async getOperatorSettings(): Promise<OperatorAlertSettings> {
    return {
      botToken:
        process.env.HEALTH_ALERT_BOT_TOKEN ||
        this.settings.getSetting('health_operator_bot_token') ||
        '',
      chatId:
        process.env.HEALTH_ALERT_CHAT_ID ||
        this.settings.getSetting('health_operator_chat_id') ||
        '',
    };
  }

  /**
   * Persists the studio-global operator alert transport (system settings).
   * @param {OperatorAlertSettings} body - Operator bot token + chat id.
   * @returns {Promise<OperatorAlertSettings>} Stored values.
   */
  async updateOperatorSettings(body: OperatorAlertSettings): Promise<OperatorAlertSettings> {
    const chatId = String(body.chatId ?? '').trim();
    const token = String(body.botToken ?? '').trim();
    if (chatId && !/^-?\d+$/.test(chatId)) {
      throw new BadRequestException('chatId must be a numeric Telegram chat id');
    }
    await this.settings.setSetting('health_operator_bot_token', token);
    await this.settings.setSetting('health_operator_chat_id', chatId);
    this.operatorBot = null;
    return this.getOperatorSettings();
  }

  /**
   * Sends a test alert through the bot to verify delivery.
   * @param {number} botId - Owning bot id.
   * @returns {Promise<{delivered: boolean; detail: string}>} Delivery outcome.
   */
  async sendTestAlert(botId: string): Promise<{ delivered: boolean; detail: string }> {
    const config = await this.getSettings(botId);
    if (!config.alertChatId) {
      return { delivered: false, detail: 'No alert chat configured yet.' };
    }
    const delivered = await this.deliver(
      botId,
      config.alertChatId,
      '✅ Test alert from Telegram Bot Studio health monitor. If you can read this, alerting works.',
    );
    return {
      delivered,
      detail: delivered ? 'Test alert delivered.' : 'Delivery failed — check the bot chat access.',
    };
  }

  /**
   * Lists recent health events.
   * @param {number} [botId] - Optional bot filter.
   * @returns {Promise<object[]>} Newest events first.
   */
  async listEvents(botId?: string) {
    const events = await this.healthModel.listRecent(botId, 50);
    return events.map((event) => ({
      id: event.id,
      botId: event.botId,
      level: event.level,
      reason: event.reason,
      message: event.message,
      notified: event.notified === 1,
      createdAt: event.createdAt,
    }));
  }

  /**
   * Persists a health event and, when alerting is enabled, pushes a
   * Telegram message to the configured chat.
   */
  private async recordAndNotify(
    botId: string,
    botName: string,
    level: 'failed' | 'recovering' | 'recovered',
    title: string,
    detail: string,
  ): Promise<void> {
    const config = await this.getSettings(botId);
    // The database trigger routes managed destinations. Never let the legacy
    // fallback bypass quiet hours, visibility checks or a paused subscription.
    const managed = config.alertChatId && (await this.healthModel.managed(config.alertChatId));
    const event = await this.healthModel.create({
      botId,
      level,
      reason: managed ? 'managed' : null,
      message: `${title}: ${detail}`,
      notified: 0,
    });
    if (!managed && config.enabled && config.alertChatId) {
      const emoji = level === 'failed' ? '🚨' : level === 'recovering' ? '⚠️' : '✅';
      if (await this.deliver(botId, config.alertChatId, `${emoji} ${title}: ${botName}\n${detail}`))
        await this.healthModel.markNotified(event.id);
    }
    this.live.emit('health', botId);
    this.logger.log(`Health event (${level}) for bot ${botId}: ${title}`);
  }

  /**
   * Sends one alert message, falling back to the studio-wide operator bot
   * when the bot's own instance is missing or failing — a revoked token (the
   * most urgent alert) can never deliver through itself.
   * @returns {Promise<boolean>} True when delivered through any transport.
   */
  private async deliver(botId: string, chatId: string, text: string): Promise<boolean> {
    const bot = this.pool.getBot(botId);
    if (bot) {
      try {
        await bot.api.sendMessage(chatId, text);
        return true;
      } catch (error) {
        this.logger.warn(
          `Alert delivery failed for bot ${botId}: ${error instanceof Error ? error.message : String(error)}`,
        );
      }
    }
    return this.deliverViaOperator(chatId, text);
  }

  /**
   * Sends an alert through the operator bot (cached instance).
   * @param {string} chatId - Target chat.
   * @param {string} text - Alert text.
   * @returns {Promise<boolean>} True when delivered.
   */
  private async deliverViaOperator(chatId: string, text: string): Promise<boolean> {
    const { botToken, chatId: operatorChat } = await this.getOperatorSettings();
    if (!botToken) return false;
    const target = chatId || operatorChat;
    if (!target) return false;
    try {
      if (!this.operatorBot || this.operatorBot.token !== botToken) {
        this.operatorBot = { token: botToken, bot: createTelegramBot(botToken) };
        await this.operatorBot.bot.init();
      }
      await this.operatorBot.bot.api.sendMessage(target, text);
      return true;
    } catch (error) {
      this.logger.warn(
        `Operator-bot alert delivery failed: ${error instanceof Error ? error.message : String(error)}`,
      );
      return false;
    }
  }
}
