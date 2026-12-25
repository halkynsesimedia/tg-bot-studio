import { Injectable, Logger, type OnModuleInit, type OnModuleDestroy } from '@nestjs/common';
import type { NotificationDelivery } from '@prisma/client';
import { PrismaService } from '../database/prisma.service';
import { TelegramDestinationService } from './telegram-destination.service';
import { WebPushService, grantActive } from './web-push.service';
import { renderDelivery } from './renderer';
import { DeliveryProblem, quietPeriod, readPrefs, includeTarget } from './policy';
@Injectable()
export class NotificationWorker implements OnModuleInit, OnModuleDestroy {
  private timer?: ReturnType<typeof setInterval>;
  private active?: Promise<void>;
  private stopped = false;
  private nextSweep = 0;
  constructor(
    private db: PrismaService,
    private push: WebPushService,
    private telegram: TelegramDestinationService,
  ) {}
  onModuleInit() {
    if (process.env.NOTIFICATIONS_PAUSED === '1') return;
    this.timer = setInterval(() => {
      if (!this.active)
        this.active = this.tick()
          .catch(() => Logger.warn('Notification pass failed', 'Notifications'))
          .finally(() => {
            this.active = undefined;
          });
    }, 2500);
  }
  async onModuleDestroy() {
    this.stopped = true;
    clearInterval(this.timer);
    await this.active;
  }
  async tick() {
    const now = new Date();
    if (Date.now() > this.nextSweep) {
      this.nextSweep = Date.now() + 60000;
      const stale = { state: 'sending', due: { lt: now } };
      await this.db.notificationAttempt.updateMany({
        where: { result: 'sending', delivery: stale },
        data: { result: 'unknown', code: 'interrupted' },
      });
      await this.db.notificationDelivery.updateMany({
        where: stale,
        data: { state: 'unknown', code: 'interrupted' },
      });
    }
    await this.route();
    const digests = await this.db.notificationDigest.findMany({
      where: { queued: false, until: { lte: now } },
      take: 32,
      orderBy: { until: 'desc' },
    });
    for (const digest of digests) {
      await this.db.$transaction(async (tx) => {
        // A delayed batch may include more than 64 events from the same night.
        // Do not close its digest while earlier events still await routing.
        if (
          await tx.notificationOutbox.findFirst({
            where: {
              targetId: digest.targetId,
              version: digest.version,
              event: { createdAt: { lt: digest.until } },
            },
          })
        )
          return;
        const won = await tx.notificationDigest.updateMany({
          where: { id: digest.id, queued: false },
          data: { queued: true },
        });
        if (!won.count) return;
        const later = await tx.notificationDigest.findFirst({
          where: {
            targetId: digest.targetId,
            version: digest.version,
            until: { gt: digest.until, lte: now },
          },
        });
        await tx.notificationDelivery.create({
          data: {
            targetId: digest.targetId,
            version: digest.version,
            source: 'digest/' + digest.id,
            kind: 'digest',
            state: later ? 'skipped' : 'queued',
          },
        });
      });
    }
    const jobs = await this.db.notificationDelivery.findMany({
      where: { state: { in: ['queued', 'retry', 'manual'] }, due: { lte: new Date() } },
      orderBy: { due: 'asc' },
      take: 24,
    });
    // Share the load across targets without simultaneously writing to the same target.
    const queues = new Map<string, NotificationDelivery[]>();
    for (const j of jobs) {
      const q = queues.get(j.targetId) ?? [];
      q.push(j);
      queues.set(j.targetId, q);
    }
    const remaining = [...queues.values()];
    const run = async () => {
      while (remaining.length && !this.stopped) {
        const group = remaining.shift()!;
        for (const d of group) {
          if (this.stopped) return;
          await this.dispatch(d).catch(() =>
            Logger.warn('Notification delivery interrupted', 'Notifications'),
          );
        }
      }
    };
    await Promise.all([run(), run(), run()]);
  }
  async route() {
    const jobs = await this.db.notificationOutbox.findMany({
      include: { event: true, target: { include: includeTarget } },
      orderBy: { id: 'asc' },
      take: 64,
    });
    for (const job of jobs) {
      const { target: t, event: e } = job;
      const quiet = readPrefs(t).quiet;
      const period = quietPeriod(quiet, e.createdAt, e.kind);
      await this.db.$transaction(async (tx) => {
        const claimed = await tx.notificationOutbox.deleteMany({ where: { id: job.id } });
        if (!claimed.count || !t.enabled || t.version !== job.version) return;
        if (t.type === 'push' && !grantActive(t.grant)) return;
        const state = period ? (quiet.digest ? 'digest' : 'skipped') : 'queued';
        const key = { targetId: t.id, version: t.version };
        await tx.notificationDelivery.create({
          data: { ...key, source: 'event/' + e.id, kind: e.kind, botId: e.botId, state },
        });
        if (period && quiet.digest) {
          const group = await tx.notificationDigest.upsert({
            where: { targetId_version_until: { ...key, until: period.until } },
            create: { ...key, ...period },
            update: {},
          });
          await tx.notificationDigestItem.create({ data: { digestId: group.id, eventId: e.id } });
        }
      });
    }
  }
  private async dispatch(d: NotificationDelivery) {
    // A lease covers rendering and read-only provider checks. A crash here
    // leaves the job eligible for automatic recovery without a second send.
    const lease = new Date(Date.now() + 120000);
    const original = { id: d.id, state: d.state, tries: d.tries };
    const lock = await this.db.notificationDelivery.updateMany({
      where: { ...original, due: { lte: new Date() } },
      data: { due: lease },
    });
    if (!lock.count) return;
    const claim = (sending = false) =>
      this.db.$transaction(async (tx) => {
        // The final ownership check runs in the same transaction as the attempt.
        // A revocation during Telegram verification must invalidate this job.
        if (
          sending &&
          !(await tx.notificationTarget.findFirst({
            where: { id: d.targetId, version: d.version, enabled: true },
            select: { id: true },
          }))
        ) {
          await tx.notificationDelivery.updateMany({
            where: { ...original, due: lease },
            data: { state: 'cancelled', code: 'changed' },
          });
          return;
        }
        const won = await tx.notificationDelivery.updateMany({
          where: { ...original, due: lease },
          data: { state: 'sending', tries: { increment: 1 }, due: new Date(Date.now() + 120000) },
        });
        if (!won.count) return;
        return tx.notificationAttempt.create({
          data: {
            deliveryId: d.id,
            sequence: d.tries + 1,
            manual: d.state === 'manual',
            result: 'sending',
          },
        });
      });
    let attempt: { id: string } | undefined;
    let state: string,
      code: string | null = null,
      due = new Date(),
      started = false;
    try {
      const t = await this.db.notificationTarget.findUnique({
        where: { id: d.targetId },
        include: includeTarget,
      });
      if (!t?.enabled || t.version !== d.version) throw new DeliveryProblem('changed', 'cancelled');
      if (t.type === 'push' && !grantActive(t.grant))
        throw new DeliveryProblem('expired', 'cancelled');
      const period = quietPeriod(readPrefs(t).quiet, new Date(), d.kind);
      if (period && d.kind !== 'test') {
        // The event was outside quiet hours when routed. Defer a late
        // attempt without consuming the retry budget or creating a duplicate.
        await this.db.notificationDelivery.updateMany({
          where: { ...original, due: lease },
          data: { due: period.until, code: 'quiet' },
        });
        return;
      }
      const payload = await renderDelivery(this.db, t, d);
      const send = t.telegram
        ? await this.telegram.prepare(t, payload)
        : await this.push.prepare(t, payload);
      attempt = await claim(true);
      if (!attempt) return;
      started = true;
      state = await send();
    } catch (error) {
      const problem =
        error instanceof DeliveryProblem
          ? error
          : new DeliveryProblem(started ? 'network' : 'source', started ? 'unknown' : 'failed');
      code = problem.code;
      state = problem.state;
      if (state === 'retry') {
        if (d.tries >= 3) state = 'failed';
        else due = new Date(Date.now() + 1000 * Math.max(2 ** d.tries * 5, problem.seconds));
      }
    }
    attempt ??= await claim();
    if (attempt) await this.finish(d, attempt.id, state, code, due);
  }
  private async finish(
    d: NotificationDelivery,
    id: string,
    state: string,
    code: string | null,
    due: Date,
  ) {
    await this.db.$transaction(async (tx) => {
      const changed = await tx.notificationDelivery.updateMany({
        where: { id: d.id, state: 'sending', tries: d.tries + 1 },
        data: { state, code, due },
      });
      if (!changed.count) return;
      await tx.notificationAttempt.update({ where: { id }, data: { result: state, code } });
      if (state === 'blocked') {
        const updated = await tx.notificationTarget.updateMany({
          where: { id: d.targetId, version: d.version },
          data: { enabled: false, version: { increment: 1 }, reason: code },
        });
        if (updated.count && code === 'expired')
          await tx.pushSubscription.deleteMany({ where: { targetId: d.targetId } });
      }
      if (state === 'sent' && d.kind.startsWith('health_')) {
        const e = await tx.studioNotification.findUnique({
          where: { id: Number(d.source.split('/')[1]) },
        });
        if (e?.ref)
          await tx.healthEvent.updateMany({
            where: { id: e.ref, reason: 'managed' },
            data: { notified: 1 },
          });
      }
    });
  }
}
