import { ChatNotApprovedError } from '../../bot-engine/chat-approval';
import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
  OnApplicationShutdown,
} from '@nestjs/common';
import { BotPoolService } from '../../bot-engine/bot-pool.service';
import { ChatSettingsService } from '../../bot-engine/chat-settings.service';
import { SystemSettingsService } from '../../database/system-settings.service';
import { nextZonedOccurrence, safeTimeZone } from '../../common/utils/tz.util';
import { renderTemplate } from '../../common/utils/template.util';
import { MessageScoreModel } from './message-score.model';
import { toScoreScheduleRow } from './message-score.mapper';
import { type ScoreScheduleRow, type LeaderboardEntryEntity } from './message-score.entity';
import { ChatConnectionModel } from '../connections/chat-connection.model';
import { StudioException } from '../../common/errors/studio-error';

export type ScorePeriod = 'daily' | 'weekly' | 'monthly' | 'alltime';
export type ScoreFrequency = 'once' | 'hourly' | 'daily' | 'weekly';
export type ScoreParseMode = 'HTML' | 'Markdown' | 'None';

export { ScoreScheduleRow, LeaderboardEntryEntity as LeaderboardEntryRow };

function rejected(error: unknown) {
  const code = Number((error as { error_code?: number } | null)?.error_code);
  return error instanceof ChatNotApprovedError || (code >= 400 && code < 500);
}

/** Formatting options shared by preview, send-now, and schedules. */
export interface ScoreFormatConfig {
  topLimit: number;
  headerText: string;
  rowTemplate: string;
  footerText: string;
  parseMode: ScoreParseMode;
  medals: boolean;
  disableNotification: boolean;
}

export const DEFAULT_HEADER = '🏆 <b>Most Active Members</b> — {group_name}\n<b>{period_label}</b>';
export const DEFAULT_ROW =
  '{medal} {rank}. {mention} — <b>{score}</b> pts ({messages} msgs, {replies} replies)';
export const DEFAULT_FOOTER = '\n💡 Keep chatting to climb the ranks!';

const TICK_INTERVAL_MS = 30_000;
const ACTIVITY_RETENTION_DAYS = 40;
const MEDALS = ['🥇', '🥈', '🥉'] as const;

const PERIOD_LABELS: Record<ScorePeriod, string> = {
  daily: 'Today',
  weekly: 'Last 7 days',
  monthly: 'Last 30 days',
  alltime: 'All time',
};

function escapeHtml(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function dayBucket(offsetDays: number): string {
  const date = new Date(Date.now() - offsetDays * 86_400_000);
  return date.toISOString().slice(0, 10);
}

function computeFirstRun(
  frequency: ScoreFrequency,
  timeOfDay: string,
  dayOfWeek: number,
  timeZone: string,
  runAt?: string,
): string {
  if (frequency === 'once') {
    const parsed = runAt ? new Date(runAt) : new Date();
    return (Number.isNaN(parsed.getTime()) ? new Date() : parsed).toISOString();
  }
  if (frequency === 'hourly') {
    return new Date(Date.now() + 3_600_000).toISOString();
  }
  return nextZonedOccurrence(
    frequency === 'weekly' ? 'weekly' : 'daily',
    timeZone,
    timeOfDay,
    dayOfWeek,
  ).toISOString();
}

function computeNextRun(
  frequency: ScoreFrequency,
  timeOfDay: string,
  dayOfWeek: number,
  timeZone: string,
): string {
  if (frequency === 'hourly') return new Date(Date.now() + 3_600_000).toISOString();
  return nextZonedOccurrence(
    frequency === 'weekly' ? 'weekly' : 'daily',
    timeZone,
    timeOfDay,
    dayOfWeek,
  ).toISOString();
}

/**
 * Message Score & Activity Leaderboard service.
 */
@Injectable()
export class MessageScoreService implements OnApplicationShutdown {
  private readonly logger = new Logger(MessageScoreService.name);
  private readonly ticker: ReturnType<typeof setInterval>;
  private lastPruneAt = 0;
  private isRunning = false;

  constructor(
    private readonly scoreModel: MessageScoreModel,
    private readonly chatConnectionModel: ChatConnectionModel,
    private readonly pool: BotPoolService,
    private readonly settings: SystemSettingsService,
    private readonly chatSettings: ChatSettingsService,
  ) {
    this.ticker = setInterval(() => {
      void this.dispatchDue().catch((error: Error) =>
        this.logger.error(`Score schedule dispatch failed: ${error.message}`),
      );
    }, TICK_INTERVAL_MS);
  }

  /**
   * Resolves the bot-level IANA time zone (falls back to UTC).
   * @param {number} botId - Owning bot id.
   * @returns {string} Zone name.
   */
  private botTimeZone(botId: string): string {
    return safeTimeZone(this.settings.getBotSetting(botId, 'timezone'));
  }

  onApplicationShutdown(): void {
    clearInterval(this.ticker);
  }

  /**
   * Records one activity event for a member in a chat. Fire-and-forget with a
   * contained failure: a transient SQLite error must not become an unhandled
   * rejection on the hot per-message path (scoring loss is non-critical).
   */
  recordActivity(
    botId: string,
    chatId: number,
    telegramId: number,
    flags: { reply: boolean; media: boolean },
  ): void {
    this.scoreModel
      .recordActivity(botId, String(chatId), telegramId, flags)
      .catch((error: unknown) => {
        this.logger.warn(
          `recordActivity failed for bot ${botId}: ${error instanceof Error ? error.message : String(error)}`,
        );
      });
  }

  /**
   * Computes the weighted activity leaderboard.
   */
  async leaderboard(
    botId: string,
    chatId: string | undefined,
    period: ScorePeriod,
    limit: number,
    weights?: { message: number; reply: number; media: number },
  ): Promise<LeaderboardEntryEntity[]> {
    const sinceDay =
      period === 'daily'
        ? dayBucket(0)
        : period === 'weekly'
          ? dayBucket(6)
          : period === 'monthly'
            ? dayBucket(29)
            : '0000-01-01';
    const effectiveWeights = weights ?? (await this.weightsFor(botId, chatId));
    return this.scoreModel.getLeaderboard(botId, chatId, sinceDay, limit, effectiveWeights);
  }

  /**
   * Renders the leaderboard message exactly as it would be posted.
   */
  renderLeaderboardMessage(
    config: ScoreFormatConfig,
    entries: LeaderboardEntryEntity[],
    chatTitle: string,
    botName: string,
    period: ScorePeriod,
  ): string {
    const isHtml = config.parseMode === 'HTML';
    const now = new Date();
    const base = {
      group_name: isHtml ? escapeHtml(chatTitle) : chatTitle,
      period_label: PERIOD_LABELS[period] ?? period,
      bot_name: botName,
      date: now.toISOString().slice(0, 10),
      time: now.toISOString().slice(11, 16),
    };
    const parts: string[] = [renderTemplate(config.headerText || DEFAULT_HEADER, base).trimEnd()];

    if (entries.length === 0) {
      parts.push('\n(None yet — no activity recorded for this period.)');
    }
    for (const [index, entry] of entries.entries()) {
      const rank = index + 1;
      const rawName = entry.first_name || entry.username || `User ${entry.telegram_id}`;
      const safeName = isHtml ? escapeHtml(rawName) : rawName;
      const mdSafeName = rawName.replace(/([[\]\\])/g, '\\$1');
      const mention =
        config.parseMode === 'None'
          ? entry.username
            ? `@${entry.username}`
            : safeName
          : entry.username
            ? `@${entry.username}`
            : config.parseMode === 'HTML'
              ? `<a href="tg://user?id=${entry.telegram_id}">${safeName}</a>`
              : `[${mdSafeName}](tg://user?id=${entry.telegram_id})`;
      const line = renderTemplate(config.rowTemplate || DEFAULT_ROW, {
        ...base,
        rank,
        medal: config.medals && rank <= MEDALS.length ? MEDALS[rank - 1] : '',
        name: safeName,
        username: entry.username ?? '',
        user_id: entry.telegram_id,
        mention,
        score: entry.score,
        messages: entry.messages,
        replies: entry.replies,
        media: entry.media,
      });
      parts.push(line);
    }
    parts.push(renderTemplate(config.footerText || DEFAULT_FOOTER, base).trimEnd());
    return parts.filter((part) => part.length > 0).join('\n');
  }

  formatFromPayload(data: Record<string, unknown>): ScoreFormatConfig {
    const parseModeRaw = String(data.parseMode ?? 'HTML');
    const parseMode: ScoreParseMode =
      parseModeRaw === 'Markdown' || parseModeRaw === 'None' ? parseModeRaw : 'HTML';
    return {
      topLimit: Math.min(Math.max(Math.trunc(Number(data.topLimit ?? 10)) || 10, 1), 50),
      headerText: String(data.headerText ?? '').trim() || DEFAULT_HEADER,
      rowTemplate: String(data.rowTemplate ?? '').trim() || DEFAULT_ROW,
      footerText: String(data.footerText ?? '').trim() || DEFAULT_FOOTER,
      parseMode,
      medals: data.medals !== false,
      disableNotification: data.disableNotification === true,
    };
  }

  async preview(
    botId: string,
    data: Record<string, unknown>,
  ): Promise<Array<{ chatId: string; title: string; text: string }>> {
    const config = this.formatFromPayload(data);
    const period = this.periodFromPayload(data);
    const targets = this.targetChatIds(data);
    const results: Array<{ chatId: string; title: string; text: string }> = [];
    for (const chatId of targets) {
      // No shared weights: leaderboard resolves them per target chat so
      // per-chat overrides apply.
      const entries = await this.leaderboard(botId, chatId, period, config.topLimit);
      const title = await this.titleFor(botId, chatId);
      results.push({
        chatId,
        title,
        text: this.renderLeaderboardMessage(config, entries, title, this.botName(botId), period),
      });
    }
    return results;
  }

  async sendNow(
    botId: string,
    data: Record<string, unknown>,
  ): Promise<Array<{ chatId: string; ok: boolean; retryable?: boolean; error?: string }>> {
    const bot = this.pool.getBot(botId);
    if (!bot)
      throw new StudioException(
        'BOT_NOT_RUNNING',
        'The bot is not running; start it before sending.',
      );
    const config = this.formatFromPayload(data);
    const period = this.periodFromPayload(data);
    const results: Array<{ chatId: string; ok: boolean; retryable?: boolean; error?: string }> = [];
    for (const chatId of this.targetChatIds(data)) {
      let started = false;
      try {
        // No shared weights: leaderboard resolves them per target chat so
        // per-chat overrides apply.
        const entries = await this.leaderboard(botId, chatId, period, config.topLimit);
        const title = await this.titleFor(botId, chatId);
        const text = this.renderLeaderboardMessage(
          config,
          entries,
          title,
          this.botName(botId),
          period,
        );
        started = true;
        await bot.api.sendMessage(chatId, text, this.sendOptions(config));
        results.push({ chatId, ok: true });
      } catch (error) {
        results.push({
          chatId,
          ok: false,
          retryable: !started || rejected(error),
          error: error instanceof Error ? error.message : String(error),
        });
      }
    }
    return results;
  }

  async listSchedules(botId: string): Promise<ScoreScheduleRow[]> {
    const rows = await this.scoreModel.listSchedules(botId);
    return rows.map(toScoreScheduleRow);
  }

  async createSchedule(botId: string, data: Record<string, unknown>): Promise<ScoreScheduleRow> {
    const chatIds = this.targetChatIds(data);
    const frequency = this.frequencyFromPayload(data);
    const timeOfDay = /^\d{1,2}:\d{2}$/.test(String(data.timeOfDay ?? ''))
      ? String(data.timeOfDay)
      : '18:00';
    const dayOfWeek = Math.min(Math.max(Math.trunc(Number(data.dayOfWeek ?? 1)) || 0, 0), 6);
    const config = this.formatFromPayload(data);
    const created = await this.scoreModel.createSchedule({
      botId,
      name: String(data.name ?? '').trim() || 'Activity leaderboard',
      chatIdsJson: JSON.stringify(chatIds),
      period: this.periodFromPayload(data),
      frequency,
      timeOfDay,
      dayOfWeek,
      runAt: computeFirstRun(
        frequency,
        timeOfDay,
        dayOfWeek,
        this.botTimeZone(botId),
        data.runAt ? String(data.runAt) : undefined,
      ),
      topLimit: config.topLimit,
      headerText: config.headerText,
      rowTemplate: config.rowTemplate,
      footerText: config.footerText,
      parseMode: config.parseMode,
      medals: config.medals ? 1 : 0,
      disableNotification: config.disableNotification ? 1 : 0,
    });
    return toScoreScheduleRow(created);
  }

  async updateSchedule(
    botId: string,
    id: string,
    data: Record<string, unknown>,
  ): Promise<ScoreScheduleRow> {
    if (this.runningSchedules.has(id))
      throw new StudioException('PLAN_CHANGED', 'Already sending.', 409);
    const existing = await this.scheduleOrFail(botId, id);
    const frequency =
      data.frequency === undefined
        ? (existing.frequency as ScoreFrequency)
        : this.frequencyFromPayload(data);
    const timeOfDay = /^\d{1,2}:\d{2}$/.test(String(data.timeOfDay ?? ''))
      ? String(data.timeOfDay)
      : (existing.time_of_day ?? '18:00');
    const dayOfWeek = Math.min(
      Math.max(Math.trunc(Number(data.dayOfWeek ?? existing.day_of_week ?? 1)) || 0, 0),
      6,
    );
    const config =
      data.topLimit !== undefined ||
      data.headerText !== undefined ||
      data.rowTemplate !== undefined ||
      data.footerText !== undefined ||
      data.parseMode !== undefined ||
      data.medals !== undefined ||
      data.disableNotification !== undefined
        ? this.formatFromPayload({
            topLimit: data.topLimit ?? existing.top_limit,
            headerText: data.headerText ?? existing.header_text,
            rowTemplate: data.rowTemplate ?? existing.row_template,
            footerText: data.footerText ?? existing.footer_text,
            parseMode: data.parseMode ?? existing.parse_mode,
            medals: data.medals ?? Boolean(existing.medals),
            disableNotification: data.disableNotification ?? Boolean(existing.disable_notification),
          })
        : this.formatFromPayload({
            topLimit: existing.top_limit,
            headerText: existing.header_text,
            rowTemplate: existing.row_template,
            footerText: existing.footer_text,
            parseMode: existing.parse_mode,
            medals: Boolean(existing.medals),
            disableNotification: Boolean(existing.disable_notification),
          });
    const chatIds = Array.isArray(data.chatIds)
      ? this.targetChatIds(data)
      : this.parseChatIds(existing.chat_ids_json);
    let status = existing.status;
    if (data.status === 'done') {
      status = 'done';
    } else if (data.status === 'active' || data.active === true) {
      status = 'active';
    } else if (existing.status === 'done') {
      status = 'active';
    }
    const runAt =
      frequency === 'once'
        ? data.runAt
          ? new Date(String(data.runAt)).toISOString()
          : existing.run_at
        : computeNextRun(frequency, timeOfDay, dayOfWeek, this.botTimeZone(botId));
    if (status === 'active' && new Date(runAt).getTime() <= Date.now()) {
      status = frequency === 'once' ? 'done' : 'active';
    }
    const updated = await this.scoreModel.updateSchedule(id, {
      name: String(data.name ?? '').trim() || existing.name,
      chatIdsJson: JSON.stringify(chatIds),
      period: this.periodFromPayload(data),
      frequency,
      timeOfDay,
      dayOfWeek,
      runAt,
      topLimit: config.topLimit,
      headerText: config.headerText,
      rowTemplate: config.rowTemplate,
      footerText: config.footerText,
      parseMode: config.parseMode,
      medals: config.medals ? 1 : 0,
      disableNotification: config.disableNotification ? 1 : 0,
      status,
    });
    return toScoreScheduleRow(updated);
  }

  async removeSchedule(botId: string, id: string): Promise<void> {
    if (this.runningSchedules.has(id))
      throw new StudioException('PLAN_CHANGED', 'Already sending.', 409);
    await this.scheduleOrFail(botId, id);
    await this.scoreModel.deleteSchedule(id);
  }

  async runScheduleNow(botId: string, id: string): Promise<ScoreScheduleRow> {
    const schedule = await this.scheduleOrFail(botId, id);
    if (!this.pool.getBot(botId)) {
      throw new StudioException(
        'BOT_NOT_RUNNING',
        'The bot is not running; start it before dispatching.',
      );
    }
    await this.dispatchSchedule(schedule);
    return this.scheduleOrFail(botId, id);
  }

  private async scheduleOrFail(botId: string, id: string): Promise<ScoreScheduleRow> {
    const row = await this.scoreModel.findScheduleById(botId, id);
    if (!row) throw new NotFoundException(`Score schedule ${id} not found`);
    return toScoreScheduleRow(row);
  }

  private async dispatchDue(): Promise<void> {
    if (this.isRunning) return;
    this.isRunning = true;
    try {
      await this.pruneOldActivity();
      const now = new Date().toISOString();
      const due = await this.scoreModel.findDueSchedules(now);
      for (const schedule of due) {
        try {
          await this.dispatchSchedule(toScoreScheduleRow(schedule));
        } catch (error) {
          this.logger.warn(
            `Score schedule ${schedule.id} failed: ${error instanceof Error ? error.message : String(error)}`,
          );
        }
      }
    } finally {
      this.isRunning = false;
    }
  }

  async retrySchedule(botId: string, id: string, revision: unknown) {
    const row = await this.scheduleOrFail(botId, id);
    if (revision !== row.revision || !row.delivery.some((r) => r.status === 'failed'))
      throw new StudioException('PLAN_CHANGED', 'Refresh the schedule.', 409);
    if (!this.pool.getBot(botId)) throw new StudioException('BOT_NOT_RUNNING', 'Start the bot.');
    await this.dispatchSchedule(row, true);
    return this.scheduleOrFail(botId, id);
  }

  private readonly runningSchedules = new Set<string>();
  private async dispatchSchedule(schedule: ScoreScheduleRow, retry = false): Promise<void> {
    if (!this.pool.getBot(schedule.bot_id)) return;
    if (this.runningSchedules.has(schedule.id))
      throw new StudioException('PLAN_CHANGED', 'Already sending.', 409);
    this.runningSchedules.add(schedule.id);
    try {
      const frequency = schedule.frequency as ScoreFrequency;
      const nextRun = retry
        ? schedule.run_at
        : frequency === 'once'
          ? null
          : computeNextRun(
              frequency,
              schedule.time_of_day ?? '18:00',
              schedule.day_of_week ?? 1,
              this.botTimeZone(schedule.bot_id),
            );
      const timing = {
        runAt: nextRun ?? schedule.run_at,
        status: retry ? schedule.status : nextRun ? 'active' : 'done',
      };
      const chatIds = retry
        ? schedule.delivery.filter((r) => r.status === 'failed').map((r) => r.chatId)
        : this.parseChatIds(schedule.chat_ids_json);
      const delivery: ScoreScheduleRow['delivery'] = retry
        ? schedule.delivery
        : chatIds.map((chatId) => ({ chatId, status: 'unconfirmed' }));
      // Claim before Telegram writes. A crash may leave unknown results, never replay them automatically.
      for (const row of delivery) if (row.status === 'failed') row.status = 'unconfirmed';
      if (
        !(await this.scoreModel.recordRun(schedule.id, schedule.revision, {
          ...timing,
          deliveryJson: JSON.stringify(delivery),
          lastRunAt: new Date().toISOString(),
          lastResult: null,
        }))
      )
        throw new StudioException('PLAN_CHANGED', 'Refresh the schedule.', 409);
      const results = await this.sendNow(schedule.bot_id, {
        chatIds,
        topLimit: schedule.top_limit,
        headerText: schedule.header_text,
        rowTemplate: schedule.row_template,
        footerText: schedule.footer_text,
        parseMode: schedule.parse_mode,
        medals: Boolean(schedule.medals),
        disableNotification: Boolean(schedule.disable_notification),
        period: schedule.period,
      });
      for (const result of results) {
        const row = delivery.find((item) => item.chatId === result.chatId);
        if (row) row.status = result.ok ? 'done' : result.retryable ? 'failed' : 'unconfirmed';
      }
      const sent = delivery.filter((r) => r.status === 'done').length;
      await this.scoreModel.recordRun(schedule.id, schedule.revision + 1, {
        ...timing,
        deliveryJson: JSON.stringify(delivery),
        lastResult: 'Sent to ' + sent + '/' + delivery.length + ' chats',
      });
    } finally {
      this.runningSchedules.delete(schedule.id);
    }
  }

  private async pruneOldActivity(): Promise<void> {
    if (Date.now() - this.lastPruneAt < 3_600_000) return;
    this.lastPruneAt = Date.now();
    await this.scoreModel.pruneOldActivity(dayBucket(ACTIVITY_RETENTION_DAYS));
  }

  private sendOptions(config: ScoreFormatConfig): Record<string, unknown> {
    return {
      ...(config.parseMode === 'None' ? {} : { parse_mode: config.parseMode }),
      disable_notification: config.disableNotification,
    };
  }

  private periodFromPayload(data: Record<string, unknown>): ScorePeriod {
    const value = String(data.period ?? 'weekly');
    return value === 'daily' || value === 'monthly' || value === 'alltime' ? value : 'weekly';
  }

  private frequencyFromPayload(data: Record<string, unknown>): ScoreFrequency {
    const value = String(data.frequency ?? 'weekly');
    if (['once', 'hourly', 'daily', 'weekly'].includes(value)) {
      return value as ScoreFrequency;
    }
    throw new BadRequestException(`Unknown frequency: ${value}`);
  }

  private targetChatIds(data: Record<string, unknown>): string[] {
    const raw = Array.isArray(data.chatIds)
      ? data.chatIds
      : data.chatId !== undefined && data.chatId !== ''
        ? [data.chatId]
        : [];
    const chatIds = [...new Set(raw.map((entry) => String(entry).trim()).filter(Boolean))];
    if (chatIds.length === 0) {
      throw new StudioException('NO_TARGET_CHAT', 'Select at least one target chat.');
    }
    return chatIds;
  }

  private parseChatIds(json: string): string[] {
    try {
      const parsed = JSON.parse(json) as unknown;
      return Array.isArray(parsed) ? parsed.map((entry) => String(entry)) : [];
    } catch {
      return [];
    }
  }

  private async weightsFor(
    botId: string,
    chatId?: string,
  ): Promise<{ message: number; reply: number; media: number }> {
    // Effective per-chat weights (chat override -> bot config -> defaults).
    // Chat-wide leaderboards pass no chat id; chat id 0 never exists on
    // Telegram, so the override lookup misses and bot-level values apply.
    const config = await this.chatSettings.getEffectiveConfig(botId, chatId ?? 0, 'message-score');
    return {
      message: Math.max(0, Number(config.messageWeight ?? 1)),
      reply: Math.max(0, Number(config.replyWeight ?? 1)),
      media: Math.max(0, Number(config.mediaWeight ?? 2)),
    };
  }

  private async titleFor(botId: string, chatId: string): Promise<string> {
    const conn = await this.chatConnectionModel.findByChatId(botId, chatId);
    return conn?.title ?? chatId;
  }

  private botName(botId: string): string {
    return this.pool.getBot(botId)?.botInfo?.first_name ?? '';
  }
}
