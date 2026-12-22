# Telegram community tools and Studio operator access

In Chat Connections, review newly discovered groups and channels under **Awaiting approval**. Automatic approval is off by default and applies only to new discoveries. Open an approved chat to see its enabled modules or connect a new one. You can restrict an individual bot to one active supergroup from the same page. To test admission without contacting Telegram, select the group surface and simulate a join request. Live join requests require a bot with invite rights and join request integration enabled.

Use [Night mode](https://sametcn99.github.io/tg-bot-studio/#modules/night-mode) to set daily quiet hours and a time zone for each group. [Chat Locks](https://sametcn99.github.io/tg-bot-studio/#modules/locks) restricts content types. [Moderation](https://sametcn99.github.io/tg-bot-studio/#modules/moderation) can remove files forwarded from other groups while keeping direct uploads. For group or channel delivery, use [Channel Post Scheduler](https://sametcn99.github.io/tg-bot-studio/#modules/scheduler).

Enable Social rating and Achievements independently for a connected group. In the chat workspace, set the gratitude phrases, reaction, notifications and achievement thresholds. In Mini App Studio, choose **Member profile** and select the same group. If you publish the profile as the bot's main Mini App through BotFather, set its Telegram link in the Achievements settings to open it from `/profile`. `/achievements` is an alias. The profile checks group membership before returning results.

## Private Telegram operator bot

Set `ADMIN_CLIENT_BOT_TOKEN` to a dedicated BotFather token, `ADMIN_CLIENT_USER_IDS` to the allowed numeric Telegram IDs separated by commas, and `APP_URL` to the HTTPS Studio URL. Open a private chat with the management bot and use `/start`. The dashboard, `/bots`, `/status`, and `/favorites` use the same Studio data. To remove access, remove that ID from the allowlist and restart Studio. Rotating the bot token invalidates existing operator sessions.

## Machine API

Set independent `STUDIO_AGENT_READ_TOKEN` and `STUDIO_AGENT_WRITE_TOKEN` values of 32–512 characters for the access you need. Machine clients send the selected key in `X-Studio-Agent-Token` over HTTPS. Use the read key with `GET /api/bots`, `GET /api/bots/:id/modules` or `GET /api/templates`. The write key also covers the explicitly authorized module, template, scheduler, flow, autoresponder and broadcast operations. Remove the configured key to revoke it.

## Group AI and data

In AI Assistant, choose group targets before enabling group replies, then enable any additional capabilities individually. Use `group:<numeric-chat-id>` to make a knowledge document available for that group's answers. Set member memory and recent context only for chats where you intend to retain that data. Send `/me` in the selected group to receive your profile privately. In the group, `/forget` clears that profile and your AI chat history and game memory for this bot. The Studio profile editor lets an administrator inspect and edit the saved profile.

To publish generated games, set `AI_GAME_ORIGIN` to a separate HTTPS origin. Route only `/api/ai-games/` from that host to Studio. The host should not receive Studio cookies. Produced HTML runs in an isolated frame. Play links expire after seven days. The group AI works with Telegram file downloads even when the separate game origin is absent.

Follow the [preflight, backup and recovery guide](../website/deployment/backups.md) before upgrading. Preserve all data, encrypted archives and independent key versions. Store the keys separately from the archives. The Studio SQLite snapshot includes achievement icons. To retain published games and saved game conversations during a volume restore, include the `ai-games` and `ai-conversations` directories. Use one Studio replica for Telegram polling and SQLite. To roll back a schema upgrade, restore the pre-upgrade SQLite backup and matching volumes with the previous app image.
