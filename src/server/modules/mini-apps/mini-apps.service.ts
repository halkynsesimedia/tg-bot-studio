import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma, type MiniApp } from '@prisma/client';
import { csvLine } from '../../common/utils/csv.util';
import { PrismaService } from '../../database/prisma.service';
import { MiniAppModel } from './mini-app.model';
import { BotPoolService } from '../../bot-engine/bot-pool.service';
import { WebhookOutboxService } from '../webhooks/webhook-outbox.service';
import { SupportModel } from '../support/support.model';
import { withDbRetry } from '../../database/db-retry';
import { randomUUID } from 'node:crypto';
import { calculatePrizeWeights, drawPrizeByRoll } from '../../common/utils/spin.util';
import { escapeHtml } from '../../common/utils/telegram-text.util';
import { safeJsonObjectParse } from '../../common/utils/json.util';
import { verifyCatalogOrder } from './catalog-order.util';
import { StudioException } from '../../common/errors/studio-error';

/**
 * Mini App row shape.
 */
export type MiniAppRow = MiniApp;

// Assign deterministic IDs to legacy questions on read. The editor carries
// them through reordering and renaming and persists them on the next save.
function formConfig(template: string, config: unknown): unknown {
  if (
    template !== 'forms' ||
    !config ||
    typeof config !== 'object' ||
    !('fields' in config) ||
    !Array.isArray(config.fields)
  )
    return config;
  const used = new Set<string>();
  const reserved = new Set(config.fields.map((field) => field?.id));
  const fields = config.fields.map((field, index) => {
    let id = field?.id;
    if (typeof id !== 'string' || !id || used.has(id)) {
      id = 'field-' + (index + 1);
      while (used.has(id) || reserved.has(id)) id += '-';
    }
    used.add(id);
    return { ...field, id };
  });
  return { ...config, fields };
}

/** Allowed Mini App template types. */
const TEMPLATE_TYPES = [
  'ecommerce',
  'loyalty',
  'forms',
  'spin',
  'webview',
  'profile',
  'achievements',
  'leaderboard',
  'support',
] as const;

/**
 * Mini App studio service: CRUD, one-click chat menu button publishing,
 * orders, loyalty points with daily check-in, and form submissions.
 * Powered by MiniAppModel and Prisma.
 */
@Injectable()
export class MiniAppsService {
  /**
   * @param {MiniAppModel} miniAppModel - Domain model for mini apps and orders.
   * @param {PrismaService} prisma - Prisma ORM access service.
   * @param {BotPoolService} pool - Multi-bot runtime pool.
   * @param {WebhookOutboxService} webhooks - Outgoing event dispatch.
   */
  constructor(
    private readonly miniAppModel: MiniAppModel,
    private readonly prisma: PrismaService,
    private readonly pool: BotPoolService,
    private readonly webhooks: WebhookOutboxService,
    private readonly support: SupportModel,
  ) {}

  /**
   * Lists Mini Apps for a bot with decoded config.
   */
  async list(botId: string): Promise<Array<Record<string, unknown>>> {
    const rows = await this.miniAppModel.list(botId);
    return rows.map((row) => ({
      ...row,
      config: formConfig(
        row.templateType,
        safeJsonObjectParse(row.configJson, {}, 'mini-app:config'),
      ),
      theme: safeJsonObjectParse(row.themeJson, {}, 'mini-app:theme'),
    }));
  }

  /**
   * Creates a Mini App.
   */
  async create(botId: string, data: Record<string, unknown>): Promise<Record<string, unknown>> {
    const templateType = String(data.templateType ?? '');
    if (!TEMPLATE_TYPES.includes(templateType as (typeof TEMPLATE_TYPES)[number])) {
      throw new BadRequestException(`templateType must be one of: ${TEMPLATE_TYPES.join(', ')}`);
    }
    const slug = String(data.slug ?? '')
      .toLowerCase()
      .replace(/[^a-z0-9-]/g, '-');
    if (!slug) throw new StudioException('SLUG_REQUIRED', 'slug is required');

    const existing = await this.miniAppModel.findBySlug(slug);
    if (existing) {
      throw new StudioException('SLUG_IN_USE', 'slug is already in use');
    }

    if (templateType === 'profile' || templateType === 'achievements') {
      await this.validateProfileChat(botId, data.config);
    }
    const name = String(data.name ?? '').trim();
    if (!name) throw new StudioException('APP_NAME_REQUIRED', 'Enter an app name');
    const config = formConfig(templateType, data.config ?? {});
    const created = await this.miniAppModel.create({
      botId,
      name,
      slug,
      templateType,
      title: String(data.title ?? data.name ?? 'Mini App'),
      description: (data.description as string) ?? null,
      iconUrl: (data.iconUrl as string) ?? null,
      configJson: JSON.stringify(config),
      themeJson: JSON.stringify(data.theme ?? {}),
    });

    return {
      ...created,
      config,
      theme: data.theme ?? {},
    };
  }

  /**
   * Updates a Mini App.
   */
  async update(
    botId: string,
    id: string,
    data: Record<string, unknown>,
  ): Promise<Record<string, unknown>> {
    const existing = await this.miniAppModel.findById(id);
    if (!existing || existing.botId !== botId) {
      throw new NotFoundException(`Mini app ${id} not found`);
    }

    if (
      data.config &&
      (existing.templateType === 'profile' || existing.templateType === 'achievements')
    ) {
      await this.validateProfileChat(botId, data.config);
    }
    if (data.name !== undefined && !String(data.name).trim())
      throw new StudioException('APP_NAME_REQUIRED', 'Enter an app name');
    const updated = await this.miniAppModel.update(botId, id, {
      name: data.name !== undefined ? String(data.name).trim() : undefined,
      title: data.title !== undefined ? String(data.title) : undefined,
      description: data.description !== undefined ? (data.description as string) : undefined,
      iconUrl: data.iconUrl !== undefined ? (data.iconUrl as string) : undefined,
      configJson: data.config
        ? JSON.stringify(formConfig(existing.templateType, data.config))
        : undefined,
      expectedConfigJson:
        typeof data.expectedConfigJson === 'string' || data.expectedConfigJson === null
          ? data.expectedConfigJson
          : undefined,
      themeJson: data.theme ? JSON.stringify(data.theme) : undefined,
      isActive: data.isActive === undefined ? undefined : data.isActive ? 1 : 0,
    });

    return {
      ...updated,
      config: updated.configJson ? JSON.parse(updated.configJson) : {},
      theme: updated.themeJson ? JSON.parse(updated.themeJson) : {},
    };
  }

  /**
   * Deletes a Mini App.
   */
  private async validateProfileChat(botId: string, config: unknown): Promise<void> {
    const chatId =
      config && typeof config === 'object' && 'chatId' in config ? config.chatId : null;
    if (typeof chatId !== 'string' || !/^-[1-9]\d*$/.test(chatId)) {
      throw new BadRequestException('Select an active group for this profile');
    }
    const connection = await this.prisma.chatConnection.findFirst({
      where: { botId, chatId, type: { in: ['group', 'supergroup'] }, isActive: 1 },
    });
    if (!connection) throw new BadRequestException('Select an active group for this profile');
  }

  async remove(botId: string, id: string): Promise<void> {
    const existing = await this.miniAppModel.findById(id);
    if (!existing || existing.botId !== botId) {
      throw new NotFoundException(`Mini app ${id} not found`);
    }
    await this.miniAppModel.delete(id);
  }

  /**
   * Publishes a Mini App by pointing the chat bottom-left menu button at
   * its public URL via `setChatMenuButton`.
   */
  async publish(botId: string, id: string, publicBaseUrl: string): Promise<{ menuUrl: string }> {
    const app = await this.miniAppModel.findById(id);
    if (!app || app.botId !== botId) throw new NotFoundException(`Mini app ${id} not found`);
    const bot = this.pool.getBot(botId);
    if (!bot) throw new StudioException('BOT_NOT_RUNNING', 'Bot is not running');
    const rawBase =
      publicBaseUrl ||
      process.env.APP_URL ||
      process.env.COOLIFY_URL ||
      process.env.SERVICE_FQDN_STUDIO ||
      '';
    const base = rawBase.replace(/\/+$/, '');
    if (!base) {
      throw new BadRequestException(
        'Public base URL is required to publish Mini App. Provide publicBaseUrl or set APP_URL / COOLIFY_URL in environment.',
      );
    }
    const menuUrl = `${base}/tma/${app.slug}`;
    try {
      await bot.api.setChatMenuButton({
        menu_button: { type: 'web_app', text: app.title.slice(0, 64), web_app: { url: menuUrl } },
      });
    } catch (error) {
      throw new BadRequestException(
        `setChatMenuButton failed: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
    return { menuUrl };
  }

  /**
   * Fetches the public runtime config for the TMA shell (no secrets).
   */
  async getPublicConfig(slug: string): Promise<Record<string, unknown>> {
    const app = await this.miniAppModel.findBySlug(slug);
    if (!app || app.isActive !== 1)
      throw new StudioException('MINI_APP_NOT_FOUND', 'Mini App not found');
    return {
      slug: app.slug,
      templateType: app.templateType,
      title: app.title,
      description: app.description,
      config: formConfig(app.templateType, app.configJson ? JSON.parse(app.configJson) : {}),
      theme: app.themeJson ? JSON.parse(app.themeJson) : {},
    };
  }

  /**
   * Reads loyalty points for a Mini App user (bot-scoped).
   */
  async getLoyalty(botId: string, telegramId: number): Promise<Record<string, unknown>> {
    const user = await this.prisma.botUser.findUnique({
      where: {
        botId_telegramId: {
          botId,
          telegramId: BigInt(telegramId),
        },
      },
      select: { points: true },
    });
    const today = new Date().toISOString().slice(0, 10);
    const claim = await this.prisma.rewardClaim.findUnique({
      where: {
        botId_scope_telegramId_day: {
          botId,
          scope: 'checkin',
          telegramId: BigInt(telegramId),
          day: today,
        },
      },
    });
    return {
      points: user?.points ?? 0,
      checkedInToday: !!claim,
    };
  }

  /**
   * Points leaderboard for the `leaderboard` Mini App template: top members
   * by points plus the requesting user's own rank when outside the top list.
   */
  async getLeaderboard(
    botId: string,
    telegramId: number,
    limit = 20,
  ): Promise<Record<string, unknown>> {
    const take = Math.max(3, Math.min(50, limit));
    const top = await this.prisma.botUser.findMany({
      where: { botId, isSimulated: false, points: { gt: 0 } },
      orderBy: [{ points: 'desc' }, { lastSeenAt: 'desc' }],
      take,
    });
    const total = await this.prisma.botUser.count({
      where: { botId, isSimulated: false, points: { gt: 0 } },
    });
    const entries = top.map((user, index) => ({
      rank: index + 1,
      name: user.firstName ?? user.username ?? `#${user.telegramId}`,
      username: user.username,
      points: user.points,
      isMe: Number(user.telegramId) === telegramId,
    }));
    let myRank: number | null = null;
    let myPoints = entries.find((e) => e.isMe)?.points ?? 0;
    if (!entries.some((entry) => entry.isMe)) {
      const mine = await this.prisma.botUser.findUnique({
        where: { botId_telegramId: { botId, telegramId: BigInt(telegramId) } },
        select: { points: true },
      });
      if (mine && mine.points > 0) {
        myPoints = mine.points;
        myRank = await this.prisma.botUser.count({
          where: { botId, isSimulated: false, points: { gt: mine.points } },
        });
        myRank += 1;
      }
    }
    return { entries, myRank, total, myPoints };
  }

  /**
   * Stores a support request from the `support` Mini App template and, when
   * the support module is configured, relays it to the admin chat.
   */
  async submitSupport(
    botId: string,
    telegramId: number,
    message: string,
    senderName?: string,
  ): Promise<Record<string, unknown>> {
    const clean = message.trim().slice(0, 3_500);
    if (!clean) throw new BadRequestException('Message text is required');

    const adminChatId = await this.support.activeAdminChat(botId);
    const bot = adminChatId ? this.pool.getBot(botId) : null;
    const groupReplies = bot && (await this.support.groupReplies(botId));
    const topicId =
      bot && !groupReplies
        ? await this.support
            .ensureTopic(
              bot,
              botId,
              adminChatId,
              telegramId,
              senderName ?? String(telegramId),
              null,
            )
            .catch(() => null)
        : null;
    const record = await this.support.createMessage(
      {
        botId,
        telegramId,
        direction: 'in',
        adminChatId: adminChatId || null,
        forumTopicId: topicId,
        senderName,
        messageText: clean,
        mediaType: 'text',
      },
      (tx, id) =>
        this.webhooks.enqueue(tx, botId, 'support_message', {
          id,
          telegramId,
          message: clean,
          senderName,
        }),
    );
    let relayed = false;
    if (bot) {
      relayed = await bot.api
        .sendMessage(
          adminChatId,
          `🆘 <b>Mini App support request</b>\nFrom: ${escapeHtml(senderName ?? String(telegramId))} (<code>${telegramId}</code>)\n\n${escapeHtml(clean)}`,
          {
            parse_mode: 'HTML',
            message_thread_id: topicId ?? undefined,
          },
        )
        .then(
          async (sent) => {
            if (groupReplies)
              await this.prisma
                .$executeRaw`INSERT INTO support_replies(bot_id,admin_chat_id,admin_message_id,message_id) VALUES(${botId},${BigInt(adminChatId)},${sent.message_id},${record.id})`;
            return true;
          },
          () => false,
        );
    }
    return { success: true, relayed };
  }

  private async awardOnce(botId: string, telegramId: number, scope: string, points: number) {
    const day = new Date().toISOString().slice(0, 10);
    return withDbRetry(
      () =>
        this.prisma.$transaction(async (tx) => {
          const claimed =
            await tx.$executeRaw`INSERT INTO reward_claims(bot_id,scope,telegram_id,day,points)
        VALUES (${botId},${scope},${BigInt(telegramId)},${day},${points}) ON CONFLICT DO NOTHING`;
          if (!claimed)
            throw scope === 'checkin'
              ? new StudioException('ALREADY_CHECKED_IN', 'Already checked in today')
              : new StudioException('ALREADY_SPUN', 'Already spun today');
          const now = new Date().toISOString();
          const user = await tx.botUser.upsert({
            where: { botId_telegramId: { botId, telegramId: BigInt(telegramId) } },
            update: { points: { increment: points } },
            create: {
              botId,
              telegramId: BigInt(telegramId),
              points,
              firstSeenAt: now,
              lastSeenAt: now,
            },
            select: { points: true },
          });
          await this.webhooks.enqueue(tx, botId, 'points_updated', {
            telegramId,
            scope,
            award: points,
            points: user.points,
          });
          return user.points;
        }),
      'Daily reward',
    );
  }

  async checkin(botId: string, telegramId: number, configured: unknown = 5) {
    const award = Number(configured);
    if (!Number.isSafeInteger(award) || award < 0 || award > 100000)
      throw new BadRequestException('Invalid loyalty award');
    const points = await this.awardOnce(botId, telegramId, 'checkin', award);
    return { awarded: award, points, checkedInToday: true };
  }

  /**
   * Performs the daily spin for the gamification wheel using server-side prizes and weights.
   */
  async spin(botId: string, appId: string, telegramId: number): Promise<Record<string, unknown>> {
    const app = await this.miniAppModel.findById(appId);
    if (!app || app.botId !== botId || app.isActive !== 1) {
      throw new StudioException('MINI_APP_NOT_FOUND', 'Mini App not found or inactive');
    }

    let prizes: Array<{ label: string; points: number; weight?: number }> = [];
    if (app.configJson) {
      try {
        const parsed = JSON.parse(app.configJson);
        if (Array.isArray(parsed.prizes)) {
          prizes = parsed.prizes;
        }
      } catch {}
    }

    if (prizes.length === 0) throw new StudioException('NO_PRIZES', 'No prizes configured');
    // Calculate weight: higher points = lower odds (inverse weight), or explicit weight if configured
    const prizeWeights = calculatePrizeWeights(prizes);
    const totalWeight = prizeWeights.reduce((sum, w) => sum + w, 0);
    const roll = Math.random() * totalWeight;
    const drawn = drawPrizeByRoll(prizes, prizeWeights, roll);

    const pointsAward = Math.max(0, Math.trunc(drawn.points));
    await this.awardOnce(botId, telegramId, `spin:${appId}`, pointsAward);
    return { prize: drawn, ...(await this.getLoyalty(botId, telegramId)) };
  }

  /**
   * Verifies client-submitted order items against the server-side catalog.
   * @param {Record<string, unknown>} app - Mini App row (configJson parsed here).
   * @param {Array<{id: string; quantity: number}>} clientItems - Client cart.
   * @returns {{verifiedItems: Array<{id: string; title: string; price: number; quantity: number}>, total: number}} Verified cart.
   * @throws {StudioException} When nothing in the cart matches the catalog.
   */
  private verifyCatalogOrder(
    app: { configJson: string | null },
    clientItems: Array<{ id: string; quantity: number }>,
  ): {
    verifiedItems: Array<{ id: string; title: string; price: number; quantity: number }>;
    total: number;
  } {
    try {
      return verifyCatalogOrder(app.configJson, clientItems);
    } catch {
      throw new StudioException('ORDER_NO_PRODUCTS', 'No valid products found in order');
    }
  }

  /**
   * Records a Mini App order with total calculated securely from server-side catalog.
   */
  async createOrder(
    botId: string,
    appId: string,
    telegramId: number,
    clientItems: Array<{ id: string; title?: string; price?: number; quantity: number }>,
  ): Promise<Record<string, unknown>> {
    const app = await this.miniAppModel.findById(appId);
    if (!app || app.botId !== botId || app.isActive !== 1) {
      throw new StudioException('MINI_APP_NOT_FOUND', 'Mini App not found or inactive');
    }

    const { verifiedItems, total } = this.verifyCatalogOrder(app, clientItems);

    const orderId = randomUUID();
    await this.saveOrder({
      id: orderId,
      botId,
      appId,
      telegramId,
      total,
      items: verifiedItems,
      status: 'pending',
    });
    return { orderId, total, currency: 'XTR' };
  }

  private async saveOrder(order: {
    id: string;
    botId: string;
    appId: string;
    telegramId: number;
    total: number;
    items: ReturnType<typeof verifyCatalogOrder>['verifiedItems'];
    status: 'pending' | 'pending_payment';
  }) {
    const { id, botId, appId, telegramId, total, items, status } = order;
    await this.prisma.$transaction(async (tx) => {
      await tx.miniAppOrder.create({
        data: {
          id,
          botId,
          appId,
          telegramId: BigInt(telegramId),
          totalAmount: total,
          currency: 'XTR',
          itemsJson: JSON.stringify(items),
          status,
          createdAt: new Date().toISOString(),
        },
      });
      await this.webhooks.enqueue(tx, botId, 'order_created', {
        orderId: id,
        telegramId,
        total,
        items,
        status,
      });
    });
  }

  /**
   * Creates a Telegram Stars invoice for a verified cart and stores the
   * order as `pending_payment`. The engine's pre-checkout handler validates
   * the payload (`order:<id>`) before Telegram collects the payment.
   * @returns {Promise<{orderId: string, invoiceLink: string, total: number}>} Checkout payload.
   */
  async createStarsCheckout(
    botId: string,
    appId: string,
    telegramId: number,
    clientItems: Array<{ id: string; quantity: number }>,
  ): Promise<{ orderId: string; invoiceLink: string; total: number }> {
    const bot = this.pool.getBot(botId);
    if (!bot) {
      throw new StudioException('BOT_NOT_RUNNING', 'Bot is not running');
    }
    const app = await this.miniAppModel.findById(appId);
    if (!app || app.botId !== botId || app.isActive !== 1) {
      throw new StudioException('MINI_APP_NOT_FOUND', 'Mini App not found or inactive');
    }
    const { verifiedItems, total } = this.verifyCatalogOrder(app, clientItems);

    if (!Number.isSafeInteger(total) || total < 1 || total > 2147483647)
      throw new BadRequestException('Invalid Stars amount');
    const orderId = randomUUID();
    const invoiceLink = await bot.api.createInvoiceLink(
      `${app.title} — Order #${orderId}`.slice(0, 32),
      verifiedItems
        .map((item) => `${item.quantity}× ${item.title}`)
        .join(', ')
        .slice(0, 255),
      `order:${orderId}`,
      '',
      'XTR',
      [{ label: 'Total', amount: total }],
    );
    await this.saveOrder({
      id: orderId,
      botId,
      appId,
      telegramId,
      total,
      items: verifiedItems,
      status: 'pending_payment',
    });
    return { orderId, invoiceLink, total };
  }

  /**
   * Public order status for the TMA shell after an invoice is opened.
   * Only visible to the owning Telegram user.
   */
  async getOrderStatus(
    botId: string,
    appId: string,
    orderId: string,
    telegramId: number,
  ): Promise<{ id: string; status: string; totalAmount: number } | null> {
    const order = await this.prisma.miniAppOrder.findFirst({
      where: { id: orderId, botId, appId, telegramId: BigInt(telegramId) },
      select: { id: true, status: true, totalAmount: true },
    });
    return order;
  }

  /**
   * Lists orders for a Mini App.
   */
  async listOrders(botId: string, appId: string) {
    return this.miniAppModel.listOrders(botId, appId);
  }

  async orderPage(botId: string, appId: string, page: number) {
    const rows = await this.miniAppModel.listOrders(botId, appId, 25, page * 25);
    const total = await this.prisma.miniAppOrder.count({ where: { appId, botId } });
    return { rows, total };
  }

  async submitForm(
    botId: string,
    appId: string,
    telegramId: number,
    answers: Record<string, unknown>,
    fields?: Array<{ id: string; label: string; value: string }>,
  ) {
    const app = await this.prisma.miniApp.findFirst({
      where: { id: appId, botId, isActive: 1, templateType: 'forms' },
    });
    if (!app) throw new NotFoundException('Unknown form');
    const config = formConfig('forms', safeJsonObjectParse(app.configJson, {}, 'forms')) as {
      fields?: Array<{
        id: string;
        label: string;
        required?: boolean;
        type?: string;
        options?: string[];
      }>;
    };
    const definitions = config.fields ?? [];
    if (
      !answers ||
      Array.isArray(answers) ||
      typeof answers !== 'object' ||
      (fields !== undefined && !Array.isArray(fields))
    )
      throw new BadRequestException('Invalid answers');
    const unique = new Set(definitions.map((d) => d.label)).size === definitions.length;
    const byId = new Map(fields?.map((f) => [f?.id, f?.value]));
    const canonical = definitions.map((d) => {
      const value = fields
        ? byId.get(d.id)
        : (answers[unique ? d.label : d.id] ?? answers[d.id] ?? '');
      if (
        typeof value !== 'string' ||
        (d.required && !value.trim()) ||
        (value && d.type === 'select' && Array.isArray(d.options) && !d.options.includes(value))
      )
        throw new BadRequestException('Incomplete or invalid form');
      return { id: d.id, label: d.label, value };
    });
    if (!canonical.length) throw new BadRequestException('No form fields configured');
    const values = Object.fromEntries(canonical.map((f) => [unique ? f.label : f.id, f.value]));
    return this.prisma.$transaction(async (tx) => {
      const row = await tx.formSubmission.create({
        data: {
          appId,
          telegramId: BigInt(telegramId),
          createdAt: new Date().toISOString(),
          answersJson: JSON.stringify(values),
          fieldsJson: JSON.stringify(canonical),
        },
      });
      await this.webhooks.enqueue(tx, botId, 'form_submitted', {
        id: row.id,
        appId,
        telegramId,
        answers: values,
        fields: canonical,
      });
      return { received: true, id: row.id };
    });
  }

  async listFormSubmissions(botId: string, appId: string, page?: number) {
    const where = { appId, app: { botId } };
    const rows = await this.prisma.formSubmission.findMany({
      where,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      ...(page !== undefined ? { skip: page * 25, take: 25 } : {}),
    });
    return rows.map((row) => ({
      id: row.id,
      at: row.createdAt,
      telegramId: Number(row.telegramId),
      answers: JSON.parse(row.answersJson) as Record<string, unknown>,
      fields: row.fieldsJson ? JSON.parse(row.fieldsJson) : undefined,
    }));
  }

  /** Pin the upper row id before discovering historical labels. The download uses
   * bounded reads and releases SQLite between batches instead of holding a read
   * transaction across a potentially slow connection. */
  async *formCsv(botId: string, appId: string, withBom = false): AsyncGenerator<string> {
    const scope = Prisma.sql`FROM form_submissions f JOIN mini_apps a ON a.id=f.app_id`;
    const owner = Prisma.sql`f.app_id=${appId} AND a.bot_id=${botId}`;
    const [snapshot] = await this.prisma.$queryRaw<
      { last: bigint | null }[]
    >`SELECT max(f.rowid) AS last ${scope} WHERE ${owner}`;
    if (!snapshot?.last) return;
    const filter = Prisma.sql`${owner} AND f.rowid<=${snapshot.last}`;
    const keys = await this.prisma.$queryRaw<
      { label: string }[]
    >`SELECT DISTINCT answer.key AS label
       ${scope},json_each(f.answers_json) answer WHERE ${filter} ORDER BY label`;
    yield (
      (withBom ? '\ufeff' : '') +
      csvLine(['submissionId', 'telegramId', 'at', ...keys.map((k) => 'answer.' + k.label)])
    );
    type Row = { id: string; at: string; telegramId: bigint; answers: string };
    let cursor = Prisma.empty;
    while (true) {
      const rows: Row[] = await this.prisma
        .$queryRaw`SELECT f.id, f.created_at AS at,f.telegram_id AS telegramId,f.answers_json AS answers
        ${scope} WHERE ${filter} ${cursor} ORDER BY f.created_at DESC,f.id DESC LIMIT 100`;
      if (!rows.length) break;
      for (const row of rows) {
        const answers: Record<string, unknown> = JSON.parse(row.answers);
        const cells = keys.map(({ label }) => {
          if (!Object.hasOwn(answers, label)) return '';
          const value = answers[label];
          const text =
            typeof value === 'object' && value !== null
              ? JSON.stringify(value)
              : String(value ?? '');
          return /^\s*[=+\-@]/.test(text) ? "'" + text : text;
        });
        yield '\r\n' + csvLine([row.id, row.telegramId, row.at, ...cells]);
      }
      if (rows.length < 100) break;
      const last = rows[rows.length - 1];
      cursor = Prisma.sql`AND (f.created_at,f.id)<(${last.at},${last.id})`;
    }
  }

  async formPage(botId: string, appId: string, page: number) {
    const rows = await this.listFormSubmissions(botId, appId, page);
    const total = await this.prisma.formSubmission.count({ where: { appId, app: { botId } } });
    const days = Number(process.env.RETENTION_FORMS_DAYS ?? 0);
    return { rows, total, retentionDays: Number.isFinite(days) && days > 0 ? Math.floor(days) : 0 };
  }
}
