import { recordRuntimeNotice } from '../notifications/runtime';
import { GameMemory } from '../modules/ai-assistant/game-memory';
import { pruneGames } from '../modules/ai-assistant/ai-games.controller';
import { Injectable, Logger, OnApplicationShutdown, OnModuleInit } from '@nestjs/common';
import { PrismaService } from './prisma.service';
import { BackupService } from './backup.service';

/** Default retention windows in days (0 disables pruning for the table). */
const DEFAULTS = {
  aiChatDays: 90,
  supportMessagesDays: 180,
  securityLogsDays: 180,
  ordersDays: 365,
  linksDays: 90,
  healthEventsDays: 30,
  broadcastsDays: 180,
  sessionsDays: 30,
  flowStateOrphanDays: 30,
  volumeKeysDays: 7,
} as const;

/**
 * Periodic cleanup for unbounded growth tables. Windows are configurable
 * through environment variables (RETENTION_AI_CHAT_DAYS, ...); `0` disables
 * pruning for that table. Runs on startup, once more after 1 minute, then every 6 hours,
 * and additionally triggers a nightly database backup.
 */
@Injectable()
export class RetentionService implements OnModuleInit, OnApplicationShutdown {
  private readonly logger = new Logger(RetentionService.name);
  private readonly timer: ReturnType<typeof setInterval>;
  private readonly startupTimer: ReturnType<typeof setTimeout>;
  private running = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly backupService: BackupService,
  ) {
    this.timer = setInterval(() => void this.runOnce(), 6 * 3_600_000);
    this.startupTimer = setTimeout(() => void this.runOnce(), 60_000);
  }

  /** Kicks off the first pruning pass shortly after boot. */
  onModuleInit(): void {
    void this.runOnce();
  }

  /** Clears timers on shutdown. */
  onApplicationShutdown(): void {
    clearInterval(this.timer);
    clearTimeout(this.startupTimer);
  }

  /**
   * Reads a retention window from the environment.
   * @param {string} env - Environment variable name.
   * @param {number} fallback - Default window in days.
   * @returns {number} Window in days (0 = disabled).
   */
  private window(env: string, fallback: number): number {
    const parsed = Number(process.env[env]);
    return Number.isFinite(parsed) && parsed >= 0 ? Math.floor(parsed) : fallback;
  }

  /**
   * Executes one pruning pass across the retention-managed tables and fires
   * the nightly backup when the UTC day rolled over.
   * @returns {Promise<void>} Resolves after all deletions complete.
   */
  private async runOnce(): Promise<void> {
    if (this.running) return;
    this.running = true;
    try {
      const lt = (days: number): string | null =>
        days > 0 ? new Date(Date.now() - days * 86_400_000).toISOString() : null;

      const passes: Array<[string, number, () => Promise<number>]> = [['ai_games', 7, pruneGames]];

      // Outstanding chat approvals stay visible until the chat is reviewed or leaves.
      passes.push([
        'studio_notifications',
        30,
        () => this.prisma.$executeRaw`
        DELETE FROM studio_notifications WHERE kind<>'discovery' AND created_at<datetime('now','-30 days')`,
      ]);
      const cutoff = new Date(Date.now() - 30 * 86400000);
      passes.push(
        [
          'notification_deliveries',
          30,
          () =>
            this.prisma.notificationDelivery
              .deleteMany({
                where: {
                  created: { lt: cutoff },
                  state: { notIn: ['queued', 'manual', 'retry', 'sending'] },
                },
              })
              .then((r) => r.count),
        ],
        [
          'notification_digests',
          30,
          () =>
            this.prisma.notificationDigest
              .deleteMany({ where: { until: { lt: cutoff }, queued: true } })
              .then((r) => r.count),
        ],
      );
      const formDays = this.window('RETENTION_FORMS_DAYS', 0);
      const formCutoff = lt(formDays);
      // Failed deliveries can still contain answers or support messages. Apply the same
      // retention window as the source record without removing financial events.
      if (formCutoff)
        passes.push([
          'form_submissions',
          formDays,
          () =>
            this.prisma.$transaction(async (tx) => {
              await tx.webhookDelivery.deleteMany({
                where: { event: 'form_submitted', createdAt: { lt: new Date(formCutoff) } },
              });
              return (
                await tx.formSubmission.deleteMany({ where: { createdAt: { lt: formCutoff } } })
              ).count;
            }),
        ]);
      passes.push([
        'reward_claims',
        7,
        () =>
          this.prisma.rewardClaim
            .deleteMany({ where: { day: { lt: lt(7)!.slice(0, 10) } } })
            .then((r) => r.count),
      ]);
      passes.push([
        'webhook_deliveries',
        30,
        () =>
          this.prisma.webhookDelivery
            .deleteMany({ where: { state: 'delivered', updatedAt: { lt: new Date(lt(30)!) } } })
            .then((r) => r.count),
      ]);
      const aiDays = this.window('RETENTION_AI_CHAT_DAYS', DEFAULTS.aiChatDays);
      const aiCutoff = lt(aiDays);
      if (aiCutoff) {
        passes.push(
          ['ai_game_conversations', aiDays, () => GameMemory.prune(Date.parse(aiCutoff))],
          [
            'group_ai_usage',
            aiDays,
            () =>
              this.prisma.groupAiUsage
                .deleteMany({ where: { createdAt: { lt: aiCutoff } } })
                .then((result) => result.count),
          ],
          [
            'ai_chat_history',
            aiDays,
            () =>
              this.prisma.aiChatHistory
                .deleteMany({ where: { createdAt: { lt: aiCutoff } } })
                .then((r) => r.count),
          ],
          [
            'ai_chat_messages',
            aiDays,
            () =>
              this.prisma.aiChatMessage
                .deleteMany({ where: { createdAt: { lt: aiCutoff } } })
                .then((r) => r.count),
          ],
        );
      }

      // Expire unused budgets while keeping deletion markers that invalidate on-disk history.
      passes.push([
        'ai_member_extractions',
        2,
        () =>
          this.prisma.aiMemberExtraction
            .deleteMany({
              where: { deletedAt: null, updatedAt: { lt: Date.now() - 2 * 86_400_000 } },
            })
            .then((r) => r.count),
      ]);

      const supportCutoff = lt(this.window('RETENTION_SUPPORT_DAYS', DEFAULTS.supportMessagesDays));
      if (supportCutoff) {
        passes.push([
          'support_messages',
          DEFAULTS.supportMessagesDays,
          () =>
            this.prisma.$transaction(async (tx) => {
              await tx.webhookDelivery.deleteMany({
                where: { event: 'support_message', createdAt: { lt: new Date(supportCutoff) } },
              });
              return (
                await tx.supportMessage.deleteMany({ where: { createdAt: { lt: supportCutoff } } })
              ).count;
            }),
        ]);
      }

      const logsCutoff = lt(this.window('RETENTION_SECURITY_LOGS_DAYS', DEFAULTS.securityLogsDays));
      if (logsCutoff) {
        passes.push([
          'security_logs',
          DEFAULTS.securityLogsDays,
          () =>
            this.prisma.securityLog
              .deleteMany({ where: { createdAt: { lt: logsCutoff } } })
              .then((r) => r.count),
        ]);
      }

      // Keep a bot-scoped charge tombstone so a late Telegram replay cannot be fulfilled twice.
      const detailDays = this.window('RETENTION_PAYMENT_DETAILS_DAYS', 0);
      const detailCutoff = lt(detailDays);
      if (detailCutoff)
        passes.push([
          'payment_details',
          detailDays,
          () =>
            this.prisma.starsPayment
              .updateMany({
                where: {
                  state: 'paid',
                  settledAt: { lt: new Date(detailCutoff) },
                  telegramId: { not: 0n },
                },
                data: {
                  telegramId: 0n,
                  orderId: '',
                  totalAmount: 0,
                  currency: '',
                  reason: 'ARCHIVED',
                },
              })
              .then((r) => r.count),
        ]);
      const ordersCutoff = lt(this.window('RETENTION_ORDERS_DAYS', DEFAULTS.ordersDays));
      if (ordersCutoff) {
        passes.push([
          'mini_app_orders',
          DEFAULTS.ordersDays,
          () =>
            this.prisma.miniAppOrder
              .deleteMany({
                where: { createdAt: { lt: ordersCutoff }, status: { not: 'pending_payment' } },
              })
              .then((r) => r.count),
        ]);
      }

      // CTR tracking links of pruned broadcasts (RETENTION_LINKS_DAYS).
      const linksCutoff = lt(this.window('RETENTION_LINKS_DAYS', DEFAULTS.linksDays));
      if (linksCutoff) {
        passes.push([
          'links',
          DEFAULTS.linksDays,
          () =>
            this.prisma.link
              .deleteMany({
                where: { createdAt: { lt: linksCutoff }, type: { not: 'broadcast-tracking' } },
              })
              .then((r) => r.count),
        ]);
      }

      // Health events (RETENTION_HEALTH_DAYS).
      const healthCutoff = lt(this.window('RETENTION_HEALTH_DAYS', DEFAULTS.healthEventsDays));
      if (healthCutoff) {
        passes.push([
          'health_events',
          DEFAULTS.healthEventsDays,
          () =>
            this.prisma.healthEvent
              .deleteMany({ where: { createdAt: { lt: healthCutoff } } })
              .then((r) => r.count),
        ]);
      }

      // Broadcast history (RETENTION_BROADCASTS_DAYS).
      const broadcastCutoff = lt(this.window('RETENTION_BROADCASTS_DAYS', DEFAULTS.broadcastsDays));
      if (broadcastCutoff) {
        passes.push([
          'broadcasts',
          DEFAULTS.broadcastsDays,
          () => pruneBroadcasts(this.prisma, broadcastCutoff),
        ]);
      }

      // Stale dashboard sessions (RETENTION_SESSIONS_DAYS since last activity).
      const sessionCutoff = lt(this.window('RETENTION_SESSIONS_DAYS', DEFAULTS.sessionsDays));
      if (sessionCutoff) {
        passes.push([
          'sessions',
          DEFAULTS.sessionsDays,
          () =>
            this.prisma.session
              .deleteMany({ where: { lastActiveAt: { lt: sessionCutoff } } })
              .then((r) => r.count),
        ]);
      }

      for (const [label, , run] of passes) {
        try {
          const deleted = await run();
          if (deleted > 0) this.logger.log(`Pruned ${deleted} ${label} rows`);
        } catch {
          this.logger.warn(
            `Retention failed for ${label}. Other cleanup and backups will continue.`,
          );
        }
      }

      await this.pruneOrphanFlowStates();
      await this.pruneVolumeKeys();
      await this.nightlyBackup();
    } catch (error) {
      this.logger.warn(
        `Retention pass failed: ${error instanceof Error ? error.message : String(error)}`,
      );
    } finally {
      this.running = false;
    }
  }

  /**
   * Sweeps flow sessions abandoned on a waiting-input node — they never
   * expire otherwise (only delay-node sessions have a resumeAt sweep).
   * @returns {Promise<void>} Resolves after the sweep.
   */
  private async pruneOrphanFlowStates(): Promise<void> {
    const days = this.window('RETENTION_FLOW_STATE_ORPHAN_DAYS', DEFAULTS.flowStateOrphanDays);
    if (days <= 0) return;
    const cutoff = new Date(Date.now() - days * 86_400_000).toISOString();
    const result = await this.prisma.flowState.deleteMany({
      where: { waitInput: 1, updatedAt: { lt: cutoff } },
    });
    if (result.count > 0) {
      this.logger.log(`Pruned ${result.count} abandoned flow_states rows`);
    }
  }

  /**
   * Deletes per-day message-volume counter keys (`msg_volume_YYYY-MM-DD`)
   * older than the window — one row per bot per day adds up for years.
   * @returns {Promise<void>} Resolves after the prune.
   */
  private async pruneVolumeKeys(): Promise<void> {
    const days = this.window('RETENTION_VOLUME_KEYS_DAYS', DEFAULTS.volumeKeysDays);
    if (days <= 0) return;
    const cutoff = Date.now() - days * 86_400_000;
    const rows = await this.prisma.botSetting.findMany({
      where: { key: { startsWith: 'msg_volume_' } },
      select: { botId: true, key: true },
      take: 5_000,
    });
    let deleted = 0;
    for (const row of rows) {
      const dayMs = Date.parse(`${row.key.slice('msg_volume_'.length)}T00:00:00Z`);
      if (Number.isFinite(dayMs) && dayMs < cutoff) {
        await this.prisma.botSetting
          .delete({ where: { botId_key: { botId: row.botId, key: row.key } } })
          .catch(() => undefined);
        deleted++;
      }
    }
    if (deleted > 0) this.logger.log(`Pruned ${deleted} msg_volume_* setting keys`);
  }

  /**
   * Creates one database backup per UTC day (skip when DISABLE_NIGHTLY_BACKUP=1).
   * @returns {Promise<void>} Resolves once the backup (if due) completed.
   */
  private async nightlyBackup(): Promise<void> {
    if (process.env.DISABLE_NIGHTLY_BACKUP === '1') return;
    const today = new Date().toISOString().slice(0, 10);
    const last = await this.prisma.systemSetting
      .findUnique({ where: { key: 'last_nightly_backup' } })
      .catch(() => null);
    if (last?.value === today) return;
    try {
      const info = await this.backupService.createBackup();
      await this.prisma.systemSetting.upsert({
        where: { key: 'last_nightly_backup' },
        create: { key: 'last_nightly_backup', value: today },
        update: { value: today },
      });
      this.logger.log(`Nightly backup created: ${info.filename}`);
    } catch (error) {
      await recordRuntimeNotice(this.prisma, 'backupFailed', null, today);
      this.logger.warn(
        `Nightly backup failed: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }
}

/** Keep complete experiment groups and their audience until every related send has aged out. */
export async function pruneBroadcasts(db: PrismaService, cutoff: string) {
  return db.$transaction(async (tx) => {
    const removed = await tx.$executeRaw`DELETE FROM broadcasts AS b
      WHERE b.created_at<${cutoff} AND b.status IN ('done','failed','cancelled')
      AND NOT EXISTS (
        SELECT 1 FROM broadcasts x WHERE x.bot_id=b.bot_id AND x.experiment_id=b.experiment_id
        AND (x.status NOT IN ('done','failed','cancelled') OR x.created_at>=${cutoff} OR x.created_at IS NULL)
      )`;
    await tx.$executeRaw`DELETE FROM broadcast_reviews AS r
      WHERE (r.result_ids IS NOT NULL OR r.created_at<${new Date(Date.now() - 86400000).toISOString()})
      AND NOT EXISTS (SELECT 1 FROM broadcasts b WHERE b.review_id=r.id)`;
    await tx.$executeRaw`DELETE FROM bot_settings AS s WHERE s.key GLOB 'ab_experiment_*'
      AND NOT EXISTS (SELECT 1 FROM broadcasts b WHERE b.bot_id=s.bot_id AND b.experiment_id=substr(s.key,15))`;
    await tx.$executeRaw`DELETE FROM links AS l WHERE l.type='broadcast-tracking' AND l.title GLOB 'bc:*:*'
      AND NOT EXISTS (SELECT 1 FROM broadcasts b WHERE b.id=substr(l.title,4,instr(substr(l.title,4),':')-1) AND b.bot_id=l.bot_id)`;
    return removed;
  });
}
