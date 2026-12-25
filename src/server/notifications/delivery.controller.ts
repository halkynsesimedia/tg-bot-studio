import {
  BadRequestException,
  Body,
  Controller,
  ConflictException,
  Delete,
  ForbiddenException,
  Get,
  HttpCode,
  HttpException,
  NotFoundException,
  Param,
  Patch,
  Post,
  Put,
  Query,
  UseGuards,
  Injectable,
  type CanActivate,
  type ExecutionContext,
} from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import type { Request, Response } from 'express';
import { PrismaService } from '../database/prisma.service';
import { CurrentSession } from '../common/decorators/current-session.decorator';
import { StudioException } from '../common/errors/studio-error';
import { SupportModel } from '../modules/support/support.model';
import { TelegramDestinationService } from './telegram-destination.service';
import { WebPushService, deviceKey, subscription, grantActive } from './web-push.service';
import {
  DeliveryProblem,
  includeTarget,
  readPrefs,
  preferences,
  destination,
  appOrigin,
  type Target,
} from './policy';
import { resolveEvent, digestRows } from './renderer';
import { kinds, defaults, initialQuiet } from './contract';

type Viewer = { sessionId: string };
const name = z.string().trim().min(1).max(100);
const lang = z.enum(['tr', 'en', 'de', 'ru']);
const version = z.number().int().positive();
const id = z.string().max(128);
function parse<T>(schema: z.ZodType<T>, value: unknown) {
  const parsed = schema.safeParse(value);
  if (!parsed.success) throw new BadRequestException('Invalid notification settings');
  return parsed.data;
}
function problem(e: unknown): never {
  if (e instanceof DeliveryProblem)
    throw new StudioException(
      'NOTIFY_' + e.code.toUpperCase(),
      e.code,
      e.code === 'source' ? 404 : 400,
    );
  throw e;
}
const initial = {
  route: { create: { bots: '[]', events: JSON.stringify(defaults) } },
  schedule: { create: { rules: JSON.stringify(initialQuiet) } },
};
function safeTarget(t: Target, sessionId: string) {
  const { id, name, enabled, lang, version, reason, type, grant, telegram } = t;
  return {
    id,
    name,
    enabled,
    lang,
    version,
    reason,
    type,
    telegram: telegram
      ? { chatId: telegram.chatId, topic: telegram.topic, sender: telegram.sender }
      : null,
    persistent: grant?.persistent ?? false,
    current: grant?.sessionId === sessionId,
    expired: type === 'push' && !grantActive(grant),
    ...readPrefs(t),
  };
}
@Injectable()
export class RequestGuard implements CanActivate {
  private rates = new Map<string, { since: number; count: number }>();
  canActivate(ctx: ExecutionContext) {
    const http = ctx.switchToHttp();
    http.getResponse<Response>().setHeader('Cache-Control', 'private, no-store');
    const req = http.getRequest<Request & { user: Viewer }>();
    if (req.method === 'GET' || req.method === 'HEAD') return true;
    // Browsers cannot attach this non-simple header from a cross-site form.
    if (
      req.get('x-studio-notifications') !== '1' ||
      (req.get('sec-fetch-site') && req.get('sec-fetch-site') !== 'same-origin')
    )
      throw new ForbiddenException();
    const now = Date.now();
    for (const [key, r] of this.rates) if (now - r.since >= 60000) this.rates.delete(key);
    const key = req.user.sessionId;
    const r = this.rates.get(key) ?? { since: now, count: 0 };
    this.rates.set(key, r);
    if (++r.count > 40) throw new HttpException('Rate limit', 429);
    return true;
  }
}
@UseGuards(RequestGuard)
@Controller('notifications')
export class DeliveryController {
  constructor(
    private db: PrismaService,
    private push: WebPushService,
    private tg: TelegramDestinationService,
    private support: SupportModel,
  ) {}
  private async session(v: Viewer) {
    const session = await this.db.session.findFirst({ where: { id: v.sessionId, isRevoked: 0 } });
    if (!session) throw new ForbiddenException();
    return { owner: session.operatorId ?? 'master', session };
  }
  private async visible(v: Viewer) {
    const { owner } = await this.session(v);
    return { OR: [{ type: 'telegram' }, { grant: { is: { owner } } }] };
  }
  private async target(v: Viewer, targetId: string, type?: string) {
    const t = await this.db.notificationTarget.findFirst({
      where: { id: targetId, type, ...(await this.visible(v)) },
      include: includeTarget,
    });
    if (!t) throw new NotFoundException();
    return t;
  }
  private async list(v: Viewer, type: string) {
    const targets = await this.db.notificationTarget.findMany({
      where: { type, ...(await this.visible(v)) },
      include: {
        ...includeTarget,
        deliveries: {
          orderBy: { created: 'desc' },
          take: 1,
          select: { created: true, state: true, code: true },
        },
      },
      orderBy: { name: 'asc' },
    });
    return targets.map((t) => ({ ...safeTarget(t, v.sessionId), last: t.deliveries[0] }));
  }
  @Get('catalog') catalog() {
    return { kinds, defaults, initialQuiet, paused: process.env.NOTIFICATIONS_PAUSED === '1' };
  }
  @Get('push/config') async config() {
    try {
      return { key: (await this.push.vapid()).publicKey };
    } catch (e) {
      return problem(e);
    }
  }
  @Get('devices') devices(@CurrentSession() v: Viewer) {
    return this.list(v, 'push');
  }
  @Post('devices') async device(@CurrentSession() v: Viewer, @Body() body: unknown) {
    const b = parse(
      z
        .object({
          name,
          lang,
          subscription,
          persistent: z.boolean(),
          resume: z.boolean().optional(),
        })
        .strict(),
      body,
    );
    const { owner, session } = await this.session(v);
    const physical = deviceKey(b.subscription.endpoint);
    const existing = await this.db.notificationTarget.findUnique({
      where: { physical },
      include: includeTarget,
    });
    // Session identity alone cannot prove control of this browser installation.
    if (existing?.push && !this.push.sameInstallation(existing.push.sealed, b.subscription))
      throw new ForbiddenException();
    if (existing?.grant && existing.grant.owner !== owner) {
      await this.db.notificationTarget.update({
        where: { id: existing.id, version: existing.version },
        data: {
          enabled: false,
          version: { increment: 1 },
          reason: 'expired',
          physical: 'retired/' + randomUUID(),
          ...(existing.push ? { push: { delete: true } } : {}),
        },
      });
      if (b.resume) return { registered: false };
    }
    if (b.resume && (!existing || !existing.push || !existing.grant)) return { registered: false };
    const persistent = b.resume ? existing!.grant!.persistent : b.persistent;
    const grant = {
      owner,
      sessionId: v.sessionId,
      persistent,
      fingerprint: session.operatorTokenFingerprint,
      expires: new Date(Date.parse(session.createdAt || new Date().toISOString()) + 7 * 86400000),
    };
    const push = { sealed: this.push.seal(b.subscription) };
    if (existing?.grant?.owner === owner) {
      const t = await this.db.notificationTarget.update({
        where: { id: existing.id },
        data: {
          ...(!b.resume ? { enabled: true, reason: null, name: b.name, lang: b.lang } : {}),
          push: { upsert: { create: push, update: push } },
          grant: { update: grant },
        },
      });
      return { id: t.id };
    }
    const t = await this.db.notificationTarget.create({
      data: {
        name: b.name,
        lang: b.lang,
        physical,
        type: 'push',
        push: { create: push },
        grant: { create: grant },
        ...initial,
      },
    });
    return { id: t.id };
  }
  @Patch('devices/:id') async updateDevice(
    @CurrentSession() v: Viewer,
    @Param('id') targetId: string,
    @Body() body: unknown,
  ) {
    const t = await this.target(v, targetId, 'push');
    const b = parse(
      z.object({ name, persistent: z.boolean(), enabled: z.boolean(), version, lang }).strict(),
      body,
    );
    if (t.version !== b.version) throw new ConflictException();
    if (b.enabled && (!t.push || t.reason === 'expired' || (!grantActive(t.grant) && b.persistent)))
      throw new BadRequestException();
    const updated = await this.db.notificationTarget.update({
      where: { id: t.id, version: b.version },
      data: {
        name: b.name,
        enabled: b.enabled,
        lang: b.lang,
        version: { increment: 1 },
        reason: null,
        grant: { update: { persistent: b.persistent } },
      },
    });
    return { version: updated.version };
  }
  @Delete('devices/:id') removeDevice(@CurrentSession() v: Viewer, @Param('id') targetId: string) {
    return this.remove(v, targetId, 'push');
  }
  @Get('telegram/senders') async senders() {
    const bots = await this.db.bot.findMany({
      where: { isActive: 1 },
      select: {
        id: true,
        name: true,
        connections: { where: { isActive: 1 }, select: { chatId: true, title: true, type: true } },
      },
    });
    const legacy = await this.db.botSetting.findMany({
      where: {
        key: 'healthAlertChatId',
        value: { not: '' },
        bot: { settings: { some: { key: 'healthAlertsEnabled', value: '1' } } },
      },
      select: { value: true, bot: { select: { name: true } } },
    });
    return {
      bots,
      health: legacy.map((x) => ({ name: x.bot.name, chatId: x.value })),
      operator: !!this.tg.operator,
      sender: await this.tg.defaultSender(),
      origin: appOrigin(),
    };
  }
  @Put('telegram/default-sender') async changeSender(@Body() body: unknown) {
    const { sender } = parse(z.object({ sender: id }).strict(), body);
    if (
      sender === 'default' ||
      !(sender === 'operator'
        ? this.tg.operator
        : await this.db.bot.findFirst({ where: { id: sender, isActive: 1 } }))
    )
      throw new BadRequestException();
    if (sender === (await this.tg.defaultSender())) return { count: 0 };
    return this.db.$transaction(async (tx) => {
      const key = 'notifications_sender';
      await tx.systemSetting.upsert({
        where: { key },
        create: { key, value: sender },
        update: { value: sender },
      });
      return tx.notificationTarget.updateMany({
        where: { enabled: true, telegram: { is: { sender: 'default' } } },
        data: { enabled: false, version: { increment: 1 }, reason: 'sender' },
      });
    });
  }
  @Get('telegram/targets') targets(@CurrentSession() v: Viewer) {
    return this.list(v, 'telegram');
  }
  @Post('telegram/verify') async verify(@Body() body: unknown) {
    try {
      const { name, identity, username } = await this.tg.verify(parse(destination, body));
      return { name, identity, username };
    } catch (e) {
      return problem(e);
    }
  }
  @Post('telegram/targets') async add(@Body() body: unknown) {
    const b = parse(destination.extend({ lang, identity: id }), body);
    const { lang: language, identity, ...d } = b;
    const checked = await this.verify(d);
    if (checked.identity !== identity) throw new ConflictException();
    const physical = 'telegram/' + d.chatId + '/' + d.topic;
    if (await this.db.notificationTarget.findUnique({ where: { physical } }))
      throw new ConflictException();
    const t = await this.db.notificationTarget.create({
      data: {
        name: checked.name.slice(0, 100),
        lang: language,
        physical,
        type: 'telegram',
        enabled: false,
        telegram: { create: { ...d, identity } },
        ...initial,
      },
    });
    return { id: t.id };
  }
  @Patch('telegram/targets/:id') async patch(
    @CurrentSession() v: Viewer,
    @Param('id') targetId: string,
    @Body() body: unknown,
  ) {
    const t = await this.target(v, targetId, 'telegram');
    const b = parse(z.object({ sender: id, enabled: z.boolean(), version, lang }).strict(), body);
    if (b.version !== t.version) throw new ConflictException();
    const { chatId, topic, identity } = t.telegram!;
    if (b.enabled && !appOrigin()) throw new StudioException('NOTIFY_ORIGIN', 'APP_URL');
    const next = b.enabled
      ? await this.verify({ chatId, topic, sender: b.sender })
      : { identity, name: t.name };
    const row = await this.db.notificationTarget.update({
      where: { id: t.id, version: t.version },
      data: {
        enabled: b.enabled,
        reason: b.enabled ? null : t.enabled ? 'paused' : t.reason,
        lang: b.lang,
        name: next.name.slice(0, 100),
        version: { increment: 1 },
        telegram: { update: { identity: next.identity, sender: b.sender } },
      },
    });
    return { version: row.version };
  }
  @Delete('telegram/targets/:id') removeTelegram(
    @CurrentSession() v: Viewer,
    @Param('id') targetId: string,
  ) {
    return this.remove(v, targetId, 'telegram');
  }
  private async remove(v: Viewer, targetId: string, type: string) {
    const t = await this.target(v, targetId, type);
    await this.db.notificationTarget.delete({ where: { id: t.id } });
    return { removed: true };
  }
  @Get('targets/:id/preferences') async prefs(
    @CurrentSession() v: Viewer,
    @Param('id') targetId: string,
  ) {
    return safeTarget(await this.target(v, targetId), v.sessionId);
  }
  @Put('targets/:id/preferences') async savePrefs(
    @CurrentSession() v: Viewer,
    @Param('id') targetId: string,
    @Body() body: unknown,
  ) {
    const t = await this.target(v, targetId);
    const b = parse(
      preferences.extend({
        version,
        settings: z
          .object({
            enabled: z.boolean(),
            lang,
            name,
            persistent: z.boolean(),
            sender: id.optional(),
          })
          .strict()
          .optional(),
      }),
      body,
    );
    if (b.version !== t.version) throw new ConflictException();
    if (
      b.bots.length &&
      (await this.db.bot.count({ where: { id: { in: b.bots } } })) !== b.bots.length
    )
      throw new BadRequestException();
    // Commit the route, schedule and activation as a unit. A failed Telegram
    // check must not widen the scope of an already active destination.
    const data: Prisma.NotificationTargetUpdateInput = {
      version: { increment: 1 },
      route: { update: { bots: JSON.stringify(b.bots), events: JSON.stringify(b.events) } },
      schedule: { update: { rules: JSON.stringify(b.quiet) } },
    };
    const settings = b.settings;
    if (settings) {
      data.enabled = settings.enabled;
      data.lang = settings.lang;
      if (settings.enabled) data.reason = null;
      else if (t.enabled) data.reason = 'paused';
      if (t.telegram) {
        const { chatId, topic } = t.telegram;
        const sender = settings.sender ?? t.telegram.sender;
        if (settings.enabled && !appOrigin()) throw new StudioException('NOTIFY_ORIGIN', 'APP_URL');
        const checked = settings.enabled ? await this.verify({ chatId, topic, sender }) : null;
        data.telegram = { update: { sender, identity: checked?.identity ?? t.telegram.identity } };
        if (checked) data.name = checked.name.slice(0, 100);
      } else {
        if (settings.enabled && (!t.push || (!grantActive(t.grant) && settings.persistent)))
          throw new BadRequestException();
        data.name = settings.name;
        data.grant = { update: { persistent: settings.persistent } };
      }
    }
    const row = await this.db.notificationTarget.update({
      where: { id: targetId, version: t.version },
      data,
    });
    return { version: row.version };
  }
  @Post('targets/:id/test') @HttpCode(202) async test(
    @CurrentSession() v: Viewer,
    @Param('id') targetId: string,
  ) {
    const t = await this.target(v, targetId);
    if (!t.enabled || (t.type === 'push' && !grantActive(t.grant))) throw new BadRequestException();
    return this.db.notificationDelivery.create({
      data: {
        targetId,
        version: t.version,
        kind: 'test',
        state: 'queued',
        source: 'test/' + randomUUID(),
      },
      select: { id: true },
    });
  }
  private async delivery(v: Viewer, id: string) {
    const row = await this.db.notificationDelivery.findFirst({
      where: { id, target: await this.visible(v) },
      include: { attempts: true, target: { include: includeTarget } },
    });
    if (!row) throw new NotFoundException();
    return row;
  }
  @Get('delivery-stats') async stats(@CurrentSession() v: Viewer) {
    const target = await this.visible(v);
    const waiting = { target, state: { in: ['queued', 'sending', 'retry', 'manual'] } };
    const [jobs, outbox, oldest, unknown, invalid] = await this.db.$transaction([
      this.db.notificationDelivery.aggregate({
        where: waiting,
        _count: true,
        _min: { created: true },
      }),
      this.db.notificationOutbox.count({ where: { target } }),
      this.db.notificationOutbox.findFirst({
        where: { target },
        orderBy: { id: 'asc' },
        select: { event: { select: { createdAt: true } } },
      }),
      this.db.notificationDelivery.count({ where: { target, state: 'unknown' } }),
      this.db.notificationTarget.count({ where: { ...target, type: 'push', reason: 'expired' } }),
    ]);
    const now = Date.now();
    return {
      pending: jobs._count + outbox,
      unknown,
      invalid,
      minutes: Math.max(
        0,
        Math.floor(
          (now -
            Math.min(
              jobs._min.created?.getTime() ?? now,
              oldest?.event.createdAt.getTime() ?? now,
            )) /
            60000,
        ),
      ),
    };
  }
  @Get('deliveries') async history(@CurrentSession() v: Viewer, @Query() query: unknown) {
    const q = parse(
      z
        .object({
          targetId: id.optional(),
          state: id.optional(),
          kind: id.optional(),
          botId: id.optional(),
          before: id.optional(),
          date: z.string().date().optional(),
          offset: z.coerce.number().min(-840).max(840).optional(),
        })
        .strict(),
      query,
    );
    const { before, date, offset, ...where } = q;
    const start = date ? Date.parse(date) + (offset ?? 0) * 60000 : 0;
    return this.db.notificationDelivery.findMany({
      where: {
        ...where,
        target: await this.visible(v),
        ...(date ? { created: { gte: new Date(start), lt: new Date(start + 86400000) } } : {}),
      },
      select: {
        id: true,
        created: true,
        kind: true,
        state: true,
        target: { select: { name: true } },
        botId: true,
        code: true,
        tries: true,
        due: true,
        attempts: { orderBy: { sequence: 'desc' } },
      },
      orderBy: [{ created: 'desc' }, { id: 'desc' }],
      take: 30,
      ...(before ? { cursor: { id: before }, skip: 1 } : {}),
    });
  }
  @Get('deliveries/:id') async details(@CurrentSession() v: Viewer, @Param('id') key: string) {
    const { attempts, state, code } = await this.delivery(v, key);
    return { attempts, state, code };
  }
  @Post('deliveries/:id/retry') @HttpCode(202) async retry(
    @CurrentSession() v: Viewer,
    @Param('id') key: string,
    @Body() body: unknown,
  ) {
    const b = parse(z.object({ tries: z.number().int(), confirmed: z.literal(true) }), body);
    const d = await this.delivery(v, key);
    if (
      !d.target.enabled ||
      d.target.version !== d.version ||
      !['unknown', 'failed'].includes(d.state)
    )
      throw new ConflictException();
    const r = await this.db.notificationDelivery.updateMany({
      where: { id: key, state: d.state, tries: b.tries },
      data: { state: 'manual', due: new Date(), code: null },
    });
    if (!r.count) throw new ConflictException();
    return { queued: true };
  }
  @Get(['open/:id', 'digests/:id']) async open(
    @CurrentSession() v: Viewer,
    @Param('id') key: string,
    @Query('page') page: unknown = 0,
  ) {
    const index = parse(z.coerce.number().int().min(0).max(100000), page);
    const d = await this.delivery(v, key);
    try {
      const source = d.source.split('/')[1];
      if (d.kind === 'digest') {
        const { events } = await digestRows(this.db, source, d.target);
        return {
          items: await Promise.all(
            events
              .sort((a, b) => b.id - a.id)
              .slice(index * 30, index * 30 + 30)
              .map(async (e) => (await resolveEvent(this.db, e.id)).item),
          ),
          total: events.length,
        };
      }
      if (!d.source.startsWith('event/')) throw new NotFoundException();
      return { item: (await resolveEvent(this.db, Number(source))).item };
    } catch (e) {
      return problem(e);
    }
  }
  @Post('open/:id/read') async read(@CurrentSession() v: Viewer, @Param('id') key: string) {
    const d = await this.delivery(v, key);
    if (d.kind !== 'support' || !d.botId) throw new BadRequestException();
    try {
      const { item, messageId } = await resolveEvent(this.db, Number(d.source.split('/')[1]));
      if (!messageId || !item.ref || item.botId !== d.botId) throw new NotFoundException();
      return await this.support.changeThreads(d.botId, 'read', [
        { telegramId: Number(item.ref), latestId: messageId },
      ]);
    } catch (e) {
      return problem(e);
    }
  }
}
