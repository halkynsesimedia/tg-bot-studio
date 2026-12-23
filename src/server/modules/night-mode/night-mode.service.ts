import { recordRuntimeNotice } from '../../notifications/runtime';
import {
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnApplicationShutdown,
} from '@nestjs/common';
import type { NightModeLock } from '@prisma/client';
import { GrammyError, type Api } from 'grammy';
import type { ChatPermissions } from 'grammy/types';
import { BotPoolService } from '../../bot-engine/bot-pool.service';
import { StudioException } from '../../common/errors/studio-error';
import { safeJsonObjectParse } from '../../common/utils/json.util';
import { PrismaService } from '../../database/prisma.service';
import { inNightWindow, nightDefaults, validSchedule } from './schedule';

const sendKeys = [
  'can_send_messages',
  'can_send_audios',
  'can_send_documents',
  'can_send_photos',
  'can_send_videos',
  'can_send_video_notes',
  'can_send_voice_notes',
  'can_send_polls',
  'can_send_other_messages',
  'can_add_web_page_previews',
] as const;
const closed = (permissions: ChatPermissions) => sendKeys.every((key) => !permissions[key]);

async function readPermissions(api: Api, chatId: string) {
  const chat = await api.getChat(chatId);
  if (
    String(chat.id) !== chatId ||
    (chat.type !== 'group' && chat.type !== 'supergroup') ||
    !chat.permissions
  )
    throw new Error('Missing group permissions');
  // Telegram derives reactions from send_messages when the field is omitted.
  return {
    ...chat.permissions,
    can_react_to_messages:
      chat.permissions.can_react_to_messages ?? !!chat.permissions.can_send_messages,
  };
}

@Injectable()
export class NightModeService implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger(NightModeService.name);
  private ticker?: ReturnType<typeof setInterval>;
  private queue: Promise<void> = Promise.resolve();
  private checking = false;

  constructor(
    private readonly db: PrismaService,
    private readonly pool: BotPoolService,
  ) {}

  onApplicationBootstrap() {
    const check = () => void this.tick().catch(() => this.logger.error('Night mode check failed'));
    this.ticker = setInterval(check, 15000);
    check();
  }

  async onApplicationShutdown() {
    clearInterval(this.ticker);
    await this.queue;
  }

  private serialize<T>(work: () => Promise<T>) {
    const task = this.queue.then(work);
    this.queue = task.then(
      () => undefined,
      () => undefined,
    );
    return task;
  }

  /** Restore before withdrawing the bot's access, without racing a scheduled close. */
  beforeDisconnect<T>(botId: string, chatId: string | undefined, change: () => Promise<T>) {
    return this.serialize(async () => {
      const locks = await this.db.nightModeLock.findMany({ where: { botId, chatId } });
      for (const lock of locks) {
        try {
          await this.restore(lock);
        } catch {
          throw new StudioException(
            'NIGHT_RESTORE',
            'Restore group permissions before disconnecting.',
          );
        }
      }
      return change();
    });
  }

  async tick(now = new Date()) {
    if (this.checking) return;
    this.checking = true;
    try {
      await this.serialize(async () => {
        const rows = await this.db.chatModuleSetting.findMany({
          orderBy: { botId: 'asc' },
          where: {
            moduleKey: 'night-mode',
            bot: { isActive: 1, modules: { some: { moduleKey: 'night-mode', isEnabled: 1 } } },
          },
        });
        const desired = new Map<string, string>();
        for (const { botId, chatId, configJson } of rows) {
          const config = {
            ...nightDefaults,
            ...safeJsonObjectParse(configJson, { enabled: false }, 'night-mode'),
          };
          if (
            !validSchedule(config) ||
            !inNightWindow(config, now) ||
            !(await this.approved(botId, chatId))
          )
            continue;
          if (!desired.has(chatId)) desired.set(chatId, botId);
        }
        for (const lock of await this.db.nightModeLock.findMany()) {
          if (desired.get(lock.chatId) === lock.botId) {
            if (lock.applied) desired.delete(lock.chatId);
            continue;
          }
          try {
            await this.restore(lock);
          } catch {
            desired.delete(lock.chatId);
            await recordRuntimeNotice(this.db, 'nightRestore', lock.botId, lock.chatId);
            this.logger.warn(
              'Night mode could not restore group ' +
                lock.chatId +
                ' for bot ' +
                lock.botId +
                '. Check group access and restriction rights.',
            );
          }
        }
        for (const [chatId, botId] of desired) {
          try {
            await this.close(botId, chatId);
          } catch {
            await recordRuntimeNotice(this.db, 'nightClose', botId, chatId);
            this.logger.warn(
              'Night mode could not close group ' +
                chatId +
                ' for bot ' +
                botId +
                '. Check restriction rights.',
            );
          }
        }
      });
    } finally {
      this.checking = false;
    }
  }

  private async approved(botId: string, chatId: string) {
    if (!/^-[1-9]\d*$/.test(chatId)) return false;
    const group = await this.db.chatConnection.findUnique({
      where: { botId_chatId: { botId, chatId } },
    });
    if (group?.isActive !== 1 || !['group', 'supergroup'].includes(group.type)) return false;
    const limit = await this.db.botSetting.findUnique({
      where: { botId_key: { botId, key: 'allowed_group_id' } },
    });
    return !limit || (group.type === 'supergroup' && limit.value === chatId);
  }

  private async close(botId: string, chatId: string) {
    const api = this.pool.getBot(botId)?.api;
    if (!api) return;
    const current = await readPermissions(api, chatId);
    const where = { chatId };
    if (!closed(current)) {
      // Persist first: an interrupted Telegram response must not lose the original settings.
      const permissions = JSON.stringify(current);
      await this.db.nightModeLock.upsert({
        where,
        create: { botId, chatId, permissions },
        update: { permissions },
      });
      const next: ChatPermissions = { ...current };
      for (const key of sendKeys) next[key] = false;
      try {
        await api.setChatPermissions(chatId, next, { use_independent_chat_permissions: true });
      } catch (error) {
        // A rejection is definitive. A lost response can mean the group is
        // already locked, so keep the snapshot for reconciliation in that case.
        if (error instanceof GrammyError && error.error_code >= 400 && error.error_code < 500) {
          await this.db.nightModeLock.deleteMany({ where: { botId, chatId, applied: false } });
        }
        throw error;
      }
    }
    // Already closed before we arrived? Never claim or reopen another admin's lock.
    await this.db.nightModeLock.updateMany({
      where: { botId, chatId, applied: false },
      data: { applied: true },
    });
  }

  private async restore({ botId, chatId, permissions }: NightModeLock) {
    const api = this.pool.getBot(botId)?.api;
    if (!api || !(await this.approved(botId, chatId))) throw new Error('Group unreachable');
    const current: ChatPermissions = await readPermissions(api, chatId);
    // An admin reopened the group manually. Respect that decision. Otherwise
    // restore only sending rights, retaining unrelated changes made overnight.
    if (closed(current)) {
      const original: ChatPermissions = JSON.parse(permissions);
      for (const key of sendKeys) current[key] = original[key] === true;
      await api.setChatPermissions(chatId, current, { use_independent_chat_permissions: true });
    }
    await this.db.nightModeLock.delete({ where: { chatId } });
  }
}
