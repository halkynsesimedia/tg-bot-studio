import { SupportModel } from '../support/support.model';
import {
  Body,
  Controller,
  ForbiddenException,
  Get,
  Header,
  NotFoundException,
  Param,
  Post,
} from '@nestjs/common';
import { GrammyError } from 'grammy';
import { z } from 'zod';
import { BotPoolService } from '../../bot-engine/bot-pool.service';
import { ChatNotApprovedError } from '../../bot-engine/chat-approval';
import { StudioException } from '../../common/errors/studio-error';
import { PrismaService } from '../../database/prisma.service';
import { DeliveryReceiptsService } from '../../database/delivery-receipts.service';
import { UploadsService } from '../../uploads/uploads.service';
import { freezeContent, parseAnnouncement, storedContent } from '../broadcast/admission';
import { keyboardSchema, contentSchema } from '../broadcast/announcement';
import {
  actions,
  checkFields,
  compatible,
  requiredRight,
  routing,
  visible,
  type Action,
  type ChatInfo,
} from './telegram-contract';
import { flags, runAction } from './telegram-actions';
import { recent, recentRequests } from './telegram-recent';
import { invalid, prepareSend, type Envelope } from './telegram-send';

const request = z
  .object({
    action: z.enum(Object.keys(actions) as [Action, ...Action[]]),
    values: z.record(z.string(), z.string().max(65536)).default({}),
    requestId: z.string().regex(/^[a-zA-Z0-9_-]{1,100}$/),
    support: z.boolean().optional(),
    draft: z.unknown().optional(),
    route: routing.default({}),
    at: z.string().datetime().optional(),
  })
  .strict();

function fail(error: unknown): never {
  if (error instanceof GrammyError)
    throw new StudioException('TELEGRAM_REJECTED', 'Telegram rejected this operation');
  if (error instanceof ChatNotApprovedError) throw new ForbiddenException();
  throw error;
}

@Controller('bots/:botId/telegram/:target')
export class TelegramController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly pool: BotPoolService,
    private readonly uploads: UploadsService,
    private readonly receipts: DeliveryReceiptsService,
    private readonly support: SupportModel,
  ) {}
  private async context(botId: string, target: string, details = false) {
    if (!/^-?[1-9]\d{0,15}$/.test(target) || !Number.isSafeInteger(Number(target))) invalid();
    const id = Number(target);
    const known =
      id < 0
        ? await this.prisma.chatConnection.findFirst({
            where: { botId, chatId: target, isActive: 1 },
          })
        : await this.prisma.botUser.findFirst({
            where: { botId, telegramId: BigInt(target), isSimulated: false },
          });
    if (!known) throw new NotFoundException('Unknown or inactive chat');
    const bot = this.pool.getBot(botId);
    if (!bot) throw new StudioException('BOT_NOT_RUNNING', 'Start the bot first');
    const chat = await bot.api.getChat(id);
    if (chat.id !== id || (chat.type === 'private') !== id > 0) throw new ForbiddenException();
    const self = id < 0 ? await bot.api.getChatMember(id, bot.botInfo.id) : null;
    if (
      self &&
      (self.status === 'left' ||
        self.status === 'kicked' ||
        (self.status === 'restricted' && !self.is_member))
    )
      throw new ForbiddenException();
    const info: ChatInfo = {
      id,
      type: chat.type,
      title: chat.type === 'private' ? chat.first_name : chat.title,
      forum: !!chat.is_forum || (id > 0 && !!bot.botInfo.has_topics_enabled),
      direct: !!chat.is_direct_messages,
      role: self?.status ?? 'private',
      rights: flags(self ?? {}),
      defaults: flags('permissions' in chat ? (chat.permissions ?? {}) : {}),
      description: ('description' in chat && chat.description) || '',
      requests: details && id < 0 ? recentRequests(bot, id) : [],
      recent: details ? recent(bot, id) : [],
      pinned: chat.pinned_message?.message_id,
      count:
        details && id < 0 ? await bot.api.getChatMemberCount(id).catch(() => undefined) : undefined,
    };
    return { info, bot, chat };
  }
  @Get()
  @Header('Cache-Control', 'private, no-store')
  async inspect(@Param('botId') botId: string, @Param('target') target: string) {
    try {
      return (await this.context(botId, target, true)).info;
    } catch (error) {
      fail(error);
    }
  }
  @Post()
  @Header('Cache-Control', 'private, no-store')
  async execute(
    @Param('botId') botId: string,
    @Param('target') target: string,
    @Body() body: unknown,
  ) {
    try {
      const parsed = request.safeParse(body);
      if (!parsed.success) invalid();
      const { action, values, draft, at, route, requestId } = parsed.data;
      const { bot, info, chat } = await this.context(botId, target);
      if (!visible(action, info) || requiredRight(action, info)) throw new ForbiddenException();
      if (!checkFields(action, values, info)) invalid();
      if (action !== 'send') {
        if (draft || at || Object.keys(route).length) invalid();
        const result = await runAction(bot, botId, info, action, values, this.prisma, this.uploads);
        if (typeof result === 'object' && result) {
          if ('members' in result || 'ids' in result) return result;
          if ('invite_link' in result) return { link: result.invite_link };
          if ('message_thread_id' in result && 'name' in result)
            return { topic: result.message_thread_id };
        }
        return { ok: true };
      }
      if (
        parsed.data.support &&
        (info.id < 0 || !(await this.support.listMessages(botId, 1, info.id)).length)
      )
        invalid();
      const row = parseAnnouncement(draft);
      const content = storedContent(row),
        buttons = keyboardSchema.parse(JSON.parse(row.buttonsJson ?? '[]'));
      if (!compatible(info, content, buttons, route)) invalid();
      const payload: Envelope = {
        support: parsed.data.support,
        text: row.messageText,
        content,
        buttons,
        route,
        direct: info.direct,
        name: info.title,
        username: 'username' in chat ? chat.username : undefined,
        last: chat.type === 'private' ? chat.last_name : undefined,
      };
      if (at) {
        if (Date.parse(at) <= Date.now())
          throw new StudioException('SCHEDULE_FUTURE', 'Choose a future time');
        const id = 'tg-' + botId + '-' + target + '-' + requestId;
        return await this.prisma.$transaction(async (tx) => {
          const existing = await tx.scheduledPost.findFirst({
            where: { id, botId, targetChatId: target },
          });
          if (existing) return { scheduled: existing.scheduledAt };
          const frozen = await freezeContent(tx, botId, JSON.stringify(content), this.uploads);
          const snapshot = { ...payload, content: contentSchema.parse(JSON.parse(frozen)) };
          await tx.scheduledPost.create({
            data: {
              id,
              botId,
              targetChatId: target,
              scheduledAt: at,
              status: 'pending',
              messageText: payload.text || content.extra?.kind || content.files[0]?.kind || '',
              telegramJson: JSON.stringify(snapshot),
            },
          });
          return { scheduled: at };
        });
      }
      const deliver = await prepareSend(
        bot,
        botId,
        info.id,
        payload,
        this.uploads,
        this.support,
        this.prisma,
      );
      return await this.receipts.send(
        botId,
        'telegram/' + target,
        requestId,
        { draft, route, support: payload.support },
        async () => {
          const result = await deliver();
          const ids = (Array.isArray(result) ? result : [result]).map((m) => m.message_id);
          return { messageId: ids[0], ids };
        },
      );
    } catch (error) {
      fail(error);
    }
  }
}
