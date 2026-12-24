import { Injectable, Logger } from '@nestjs/common';
import { InlineKeyboard, type Context } from 'grammy';
import { BotModuleHandler, type ModuleRuntimeContext } from '../../bot-engine/bot-module-handler';
import { ModuleHandlerRegistry } from '../../bot-engine/module-handler-registry';
import { renderTemplate, type TemplateContext } from '../../common/utils/template.util';
import { escapeHtml } from '../../common/utils/telegram-text.util';
import { StartMenuService, type MenuItemRow } from './start-menu.service';

/**
 * Runtime for the consolidated Start Menu module. Renders the /start menu
 * (and an optional /menu re-open command) from active items — chat folder
 * (addlist) links, channels, groups, and web destinations — in flat or
 * sectioned style with configurable button layout, placeholder-aware header
 * text, and click tracking through the redirect endpoint when a public base
 * URL is configured.
 */
@Injectable()
export class StartMenuRuntime extends BotModuleHandler {
  private readonly logger = new Logger(StartMenuRuntime.name);
  /** Registry key of the module. */
  readonly moduleKey = 'start-menu';

  /**
   * @param {StartMenuService} menuService - Menu item CRUD service.
   * @param {ModuleHandlerRegistry} registry - Handler registry (self sign-up).
   */
  constructor(
    private readonly menuService: StartMenuService,
    registry: ModuleHandlerRegistry,
  ) {
    super();
    registry.register(this);
  }

  /**
   * Attaches the start menu commands to the bot.
   * @param {ModuleRuntimeContext} ctx - Runtime context with bot and config.
   * @returns {void}
   */
  register(ctx: ModuleRuntimeContext): void {
    const bot = ctx.routes ?? ctx.bot;

    bot.command('start', async (update: Context, next) => {
      try {
        if (update.chat?.type !== 'private') return;
        await this.sendMenu(ctx, update);
      } catch (err) {
        this.logger.warn(
          `Start-menu /start handling error for bot ${ctx.botId}: ${err instanceof Error ? err.message : String(err)}`,
        );
      } finally {
        await next();
      }
    });

    if (ctx.config.contactLabel && ctx.config.contactText) {
      bot.callbackQuery(/^menu:(contact|home|folders|channels|groups|all)$/, async (update) => {
        await update.answerCallbackQuery().catch(() => undefined);
        if (update.chat?.type !== 'private') return;
        const page = update.match[1];
        if (page === 'contact') {
          await update.editMessageText(String(ctx.config.contactText), {
            reply_markup: new InlineKeyboard().text(
              String(ctx.config.backLabel || 'Back'),
              'menu:home',
            ),
          });
          return;
        }
        await this.sendMenu(ctx, update, page);
      });
    }
    if (ctx.config.enableMenuCommand) {
      bot.command('menu', async (update: Context, next) => {
        try {
          await this.sendMenu(ctx, update);
        } catch (err) {
          this.logger.warn(
            `Start-menu /menu handling error for bot ${ctx.botId}: ${err instanceof Error ? err.message : String(err)}`,
          );
        } finally {
          await next();
        }
      });
    }
  }

  /**
   * Renders and sends the menu for a triggering update.
   * @param {ModuleRuntimeContext} ctx - Runtime context with bot and config.
   * @param {Context} update - grammY context of the triggering command.
   * @returns {Promise<void>} Resolves once the menu is delivered.
   */
  private async sendMenu(ctx: ModuleRuntimeContext, update: Context, page?: string): Promise<void> {
    const from = update.from;
    const header = renderTemplate(
      String(ctx.config.startMessage ?? 'Welcome. Choose a destination:'),
      this.templateContextFor(update, from, ctx),
    );

    const items = (await this.menuService.list(ctx.botId)).filter(
      (item) =>
        item.is_active && (!page || page === 'home' || page === 'all' || page === item.type + 's'),
    );
    const label = (item: MenuItemRow) =>
      ctx.config.linkIcons === true
        ? (({ folder: '📁', channel: '📢', group: '👥' } as Record<string, string>)[item.type] ??
            '🔗') +
          ' ' +
          item.title
        : item.title;
    const render = async (text: string, keyboard: InlineKeyboard) => {
      if (page && page !== 'home')
        keyboard.text(String(ctx.config.backLabel || 'Back'), 'menu:home');
      else if (update.chat?.type === 'private' && ctx.config.contactLabel && ctx.config.contactText)
        keyboard.text(String(ctx.config.contactLabel), 'menu:contact');
      if (!keyboard.inline_keyboard.at(-1)?.length) keyboard.inline_keyboard.pop();
      const options = {
        parse_mode: 'HTML' as const,
        ...(keyboard.inline_keyboard.length ? { reply_markup: keyboard } : {}),
      };
      if (page) await update.editMessageText(text, options);
      else await update.reply(text, options);
    };
    if (items.length === 0) {
      await render(header, new InlineKeyboard());
      return;
    }

    const publicBaseUrl = String(ctx.config.publicBaseUrl ?? '').replace(/\/+$/, '');
    const track = Boolean(ctx.config.trackClicks) && publicBaseUrl.length > 0;
    const buildUrl = (item: MenuItemRow): string =>
      track ? `${publicBaseUrl}/api/go/${item.id}` : item.url;
    const perRow = Math.min(4, Math.max(1, Number(ctx.config.buttonsPerRow ?? 1) || 1));

    if (String(ctx.config.menuStyle) === 'categorized') {
      const groups = new Map<string, MenuItemRow[]>();
      for (const item of items) {
        const bucket = groups.get(item.type) ?? [];
        bucket.push(item);
        groups.set(item.type, bucket);
      }
      let text = `${header}\n`;
      for (const [type, groupItems] of groups) {
        text += `\n<b>${this.labelForType(type)}</b>\n`;
        text += groupItems.map((item) => `- ${item.title}`).join('\n');
      }
      const keyboard = new InlineKeyboard();
      for (const groupItems of groups.values()) {
        groupItems.forEach((item, index) => {
          keyboard.url(label(item), buildUrl(item));
          if ((index + 1) % perRow === 0 || index === groupItems.length - 1) keyboard.row();
        });
      }
      await render(text, keyboard);
      return;
    }

    const keyboard = new InlineKeyboard();
    items.forEach((item, index) => {
      keyboard.url(label(item), buildUrl(item));
      if ((index + 1) % perRow === 0 || index === items.length - 1) keyboard.row();
    });
    await render(header, keyboard);
  }

  /**
   * Builds placeholder values for the header template.
   * @param {Context} update - Triggering update.
   * @param {Context['from'] | undefined} from - Author of the update, when present.
   * @param {ModuleRuntimeContext} ctx - Runtime context (bot identity).
   * @returns {TemplateContext} Placeholder values.
   */
  private templateContextFor(
    update: Context,
    from: Context['from'] | undefined,
    ctx: ModuleRuntimeContext,
  ): TemplateContext {
    const now = new Date().toISOString();
    const rawFirst = from?.first_name ?? '';
    const rawLast = from?.last_name ?? '';
    return {
      first_name: rawFirst ? escapeHtml(rawFirst) : undefined,
      last_name: rawLast ? escapeHtml(rawLast) : undefined,
      username: from?.username,
      user_id: from?.id,
      mention: from
        ? from.username
          ? `@${from.username}`
          : `<a href="tg://user?id=${from.id}">${escapeHtml(from.first_name)}</a>`
        : undefined,
      group_name: update.chat?.title ? escapeHtml(update.chat.title) : undefined,
      bot_name: ctx.bot.botInfo?.first_name ? escapeHtml(ctx.bot.botInfo.first_name) : '',
      date: now.slice(0, 10),
      time: now.slice(11, 16),
    };
  }

  /**
   * Maps an item type to a human-readable section label.
   * @param {string} type - Raw item type.
   * @returns {string} Display label.
   */
  private labelForType(type: string): string {
    switch (type) {
      case 'folder':
        return 'Chat Folders';
      case 'channel':
        return 'Channels';
      case 'group':
        return 'Groups';
      default:
        return 'Links';
    }
  }
}
