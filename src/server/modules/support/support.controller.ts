import type { Response } from 'express';
import { UploadsService } from '../../uploads/uploads.service';
import { deliverReply, parseSupportReply, prepareReply } from './support-delivery';
import { privateMessageId, readDetails } from './support-content';
import { streamSupportFile } from './support-media';
import { z } from 'zod';
import { Body, Controller, Get, Param, ParseIntPipe, Post, Query, Res, Sse } from '@nestjs/common';
import type { MessageEvent } from '@nestjs/common';
import { BotPoolService } from '../../bot-engine/bot-pool.service';
import {
  AiAssistantService,
  type AiConfig,
  type ChatMessage,
} from '../ai-assistant/ai-assistant.service';
import { DeliveryReceiptsService } from '../../database/delivery-receipts.service';
import { SupportModel } from './support.model';
import { BotModel } from '../../bots/bot.model';
import { SystemSettingsService } from '../../database/system-settings.service';
import { LiveEventsService } from '../../common/live/live-events.service';
import { StudioException } from '../../common/errors/studio-error';

/**
 * Support desk inbox and reply endpoints for the dashboard.
 */
@Controller('bots/:botId/support')
export class SupportController {
  constructor(
    private readonly supportModel: SupportModel,
    private readonly botModel: BotModel,
    private readonly pool: BotPoolService,
    private readonly ai: AiAssistantService,
    private readonly settings: SystemSettingsService,
    private readonly live: LiveEventsService,
    private readonly receipts: DeliveryReceiptsService,
    private readonly uploads: UploadsService,
  ) {}

  /**
   * Server-Sent Events stream pinging whenever support data changes, so the
   * inbox refetches instantly instead of polling on a fixed timer.
   */
  @Sse('stream')
  stream(@Param('botId') botId: string): import('rxjs').Observable<MessageEvent> {
    return this.live.stream('support', botId);
  }

  /**
   * Lists open AI→Human escalations (users the AI classifier routed to a
   * human operator) with the latest message preview per user.
   */
  @Get('escalations')
  async escalations(@Param('botId') botId: string) {
    const open = this.settings
      .listBotSettingsByPrefix(botId, 'escalation_')
      .map(({ key, value }) => ({
        telegramId: Number(key.slice('escalation_'.length)),
        escalatedAt: value,
      }))
      .filter((row) => Number.isFinite(row.telegramId) && row.telegramId !== 0)
      .sort((a, b) => b.escalatedAt.localeCompare(a.escalatedAt));
    if (!open.length) return [];
    const previews = await this.supportModel.listMessages(botId, 300);
    return open.map((row) => {
      const latest = previews.find(
        (message) => message.telegram_id === row.telegramId && message.direction === 'in',
      );
      return {
        ...row,
        senderName: latest?.sender_name ?? null,
        lastMessage: latest?.message_text ?? null,
      };
    });
  }

  /** The dashboard links to a request for help, or the most recent incoming conversation. */
  @Get('attention')
  async attention(@Param('botId') botId: string) {
    const [request] = await this.escalations(botId);
    if (request)
      return { telegramId: request.telegramId, senderName: request.senderName, awaiting: true };
    const [thread] = await this.supportModel.listThreads(botId);
    if (!thread?.unanswered_count) return null;
    return { telegramId: thread.telegram_id, senderName: thread.sender_name, awaiting: true };
  }

  /**
   * Marks an AI→Human escalation as resolved (removes it from the queue).
   */
  @Post('escalations/:telegramId/resolve')
  async resolveEscalation(
    @Param('botId') botId: string,
    @Param('telegramId', ParseIntPipe) telegramId: number,
  ) {
    this.settings.deleteBotSetting(botId, `escalation_${telegramId}`);
    return { success: true };
  }

  /**
   * Lists recent support messages (both directions).
   */
  @Get('messages')
  async messages(@Param('botId') botId: string, @Query('limit') limit?: string) {
    const max = Math.min(2000, Math.max(1, Number(limit ?? 500)));
    return this.supportModel.listMessages(botId, max);
  }

  @Get('threads/:telegramId/messages')
  threadMessages(
    @Param('botId') botId: string,
    @Param('telegramId', ParseIntPipe) telegramId: number,
  ) {
    return this.supportModel.listMessages(botId, 200, telegramId);
  }

  /**
   * Lists conversation threads (one row per user with last activity).
   */
  @Get('threads')
  async threads(@Param('botId') botId: string) {
    return this.supportModel.listThreads(botId);
  }

  @Post('threads/action')
  async changeThreads(@Param('botId') botId: string, @Body() body: unknown) {
    const parsed = z
      .object({
        action: z.enum(['read', 'unread', 'delete']),
        threads: z
          .array(
            z.object({
              telegramId: z.number().int().positive(),
              latestId: z.string().min(1).max(128),
            }),
          )
          .min(1)
          .max(1000),
      })
      .safeParse(body);
    if (
      !parsed.success ||
      new Set(parsed.data.threads.map((row) => row.telegramId)).size !== parsed.data.threads.length
    )
      throw new StudioException('SUPPORT_INVALID', 'Invalid thread selection');
    return this.supportModel.changeThreads(botId, parsed.data.action, parsed.data.threads);
  }

  /**
   * Sends an admin reply to a user directly from the web dashboard.
   */
  @Get('reply/:requestId')
  replyStatus(@Param('botId') botId: string, @Param('requestId') requestId: string) {
    return this.receipts.status(botId, 'support', requestId);
  }

  @Get('messages/:id/file')
  async media(
    @Param('botId') botId: string,
    @Param('id') id: string,
    @Query('download') download: string | undefined,
    @Res() res: Response,
  ) {
    const row = await this.supportModel.getMessage(botId, id);
    const bot = await this.botModel.findById(botId);
    if (!bot) throw new StudioException('SUPPORT_FILE', 'Bot unavailable', 404);
    return streamSupportFile(res, bot.token, readDetails(row), download === '1');
  }

  @Post('reply')
  async reply(@Param('botId') botId: string, @Body() body: unknown) {
    const bot = this.pool.getBot(botId);
    if (!bot) throw new StudioException('BOT_NOT_RUNNING', 'Bot is not running', 404);
    const data = parseSupportReply(body);
    const { requestId, telegramId, text, ...rest } = data;
    const fingerprint =
      data.files.length || data.replyTo || data.extra || data.link || data.silent || data.spoiler
        ? [telegramId, text, rest]
        : [telegramId, text];
    // A completed delivery can outlive its temporary upload and must remain replayable.
    const exists =
      requestId && (await this.receipts.status(botId, 'support', requestId)).state !== 'missing';
    const prepared = exists
      ? null
      : await prepareReply(this.supportModel, this.uploads, botId, data);
    const result = await this.receipts.send(botId, 'support', requestId, fingerprint, async () =>
      deliverReply(
        bot,
        this.supportModel,
        botId,
        data,
        prepared ?? (await prepareReply(this.supportModel, this.uploads, botId, data)),
      ),
    );
    return { success: true, ...result };
  }

  @Post('messages/:id/action')
  async act(@Param('botId') botId: string, @Param('id') id: string, @Body() body: unknown) {
    const parsed = z
      .discriminatedUnion('action', [
        z.object({
          action: z.literal('react'),
          emoji: z.enum(['', '👍', '❤', '🙏', '👏', '🔥', '👀']),
        }),
        z.object({ action: z.literal('edit'), text: z.string().trim().min(1).max(4096) }),
        z.object({ action: z.literal('delete') }),
      ])
      .safeParse(body);
    if (!parsed.success) throw new StudioException('SUPPORT_INVALID', 'Invalid action');
    const action = parsed.data;
    const bot = this.pool.getBot(botId);
    if (!bot) throw new StudioException('BOT_NOT_RUNNING', 'Bot is not running', 404);
    const row = await this.supportModel.getMessage(botId, id);
    const chat = Number(row.telegramId);
    const mid = privateMessageId(row);
    const meta = readDetails(row);
    if (!mid || (action.action !== 'react' && (row.direction !== 'out' || !meta.web)))
      throw new StudioException('SUPPORT_TARGET', 'Message unavailable', 409);
    if (action.action === 'react') {
      await bot.api.setMessageReaction(
        chat,
        mid,
        action.emoji ? [{ type: 'emoji', emoji: action.emoji }] : [],
      );
      await this.supportModel.updateMessage(row, { ...meta, reaction: action.emoji });
    } else if (action.action === 'delete') {
      await bot.api.deleteMessage(chat, mid);
      await this.supportModel.updateMessage(row, { deleted: true }, null);
    } else {
      const reply_markup = meta.link
        ? { inline_keyboard: [[{ text: meta.link.label, url: meta.link.url }]] }
        : undefined;
      if (row.mediaType === 'text')
        await bot.api.editMessageText(chat, mid, action.text, { reply_markup });
      else if (
        ['photo', 'video', 'animation', 'document', 'audio', 'voice', 'live_photo'].includes(
          row.mediaType ?? '',
        ) &&
        action.text.length <= 1024
      )
        await bot.api.editMessageCaption(chat, mid, { caption: action.text, reply_markup });
      else throw new StudioException('SUPPORT_INVALID', 'Invalid caption');
      await this.supportModel.updateMessage(row, { ...meta, edited: true }, action.text);
    }
    return { success: true };
  }

  /**
   * Uses AI Copilot to generate a suggested support reply draft based on thread history.
   */
  @Post('copilot/draft')
  async copilotDraft(@Param('botId') botId: string, @Body() body: { telegramId: number }) {
    const historyRows = await this.supportModel.getThreadHistory(botId, body.telegramId, 10);

    if (historyRows.length === 0) {
      return { draft: 'Hello! How can I assist you today?' };
    }

    // Check if AI module is configured
    const aiModuleRow = await this.botModel.getModule(botId, 'ai-assistant');
    const aiConfig = aiModuleRow?.configJson
      ? (JSON.parse(aiModuleRow.configJson) as AiConfig)
      : null;

    if (aiConfig && this.ai.isConfigured(aiConfig)) {
      const messages: ChatMessage[] = historyRows.map((row) => ({
        role: row.direction === 'out' ? 'assistant' : 'user',
        content: row.message_text,
      }));
      const promptConfig: AiConfig = {
        ...aiConfig,
        systemPrompt:
          'You are an expert customer support agent. Generate a concise, friendly, and professional resolution reply for the user based on the chat history. Provide only the reply message.',
        maxTokens: 250,
      };
      try {
        const reply = await this.ai.complete(promptConfig, messages);
        return { draft: reply.trim() };
      } catch {
        // Fallback on provider error
      }
    }

    // Fallback contextual template when AI assistant key is not set
    const lastUserMsg =
      [...historyRows].reverse().find((r) => r.direction === 'in')?.message_text ?? '';
    const fallbackDraft = `Hello! Thank you for reaching out regarding "${lastUserMsg.slice(0, 40)}...". We are looking into this for you right away.`;
    return { draft: fallbackDraft };
  }
}
