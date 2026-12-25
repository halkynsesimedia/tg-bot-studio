# Changelog

## 1.0.17

### Web Push and private Telegram notifications

- Register trusted browsers in **Notifications → My devices** and decide per device whether delivery continues after session expiry. Sign-out and revocation stop future sends. On iOS and iPadOS, launch Studio from the Home Screen.
- Connect multiple private channels, groups, supergroups and forum topics for all of Studio or selected bots. Choose a default sender and override it per destination. Public chats and linked discussions are blocked. Studio checks posting rights before each delivery.
- Choose from 36 events, with 18 enabled by default. Set quiet weekdays, local times, immediate exceptions and one optional end-of-period summary. Detailed previews can appear on lock screens and are visible to destination members.
- Open the matching screen from an alert. Support messages include a conversation shortcut and a separate read action that requires confirmation and protects newer messages.

### Delivery and recovery

- Review attempts, queue age, invalid subscriptions and uncertain results in **Delivery history**. Temporary refusals get up to three automatic retries. Check for an existing copy before manually retrying an uncertain outcome.
- Back up the database, data files and key directory before applying the SQLite migration. Existing notifications are not replayed externally. Set `APP_URL` to your full HTTPS origin. Preserve the versioned push keys in `STUDIO_KEYS_DIR`. Use `NOTIFICATIONS_PAUSED=1` while reviewing a restored installation.
- Activating the main topic of an existing health alert chat applies the new delivery rules. Removing that destination restores the previous health settings.

### Verification

- Checked upgrades from v1.0.16, the event matrix, retries, quiet hours and four panel languages. Telegram and push providers were simulated. The Chromium service worker was tested with a local push event. Live provider delivery and physical mobile devices were not tested.

## 1.0.16

### Support inbox

- Search by sender, Telegram ID or last message. Combine the unread and awaiting reply filters. Choose from 11 sort options, including last read time and last incoming message, and reverse the order. Studio remembers the order for each bot.
- Open a conversation to mark it read for the team. Reading keeps the request in the awaiting reply queue until staff answer. Use the row menu or select up to 1,000 matching chats to mark them read or unread, or delete their Studio history.
- Deleting a conversation removes its saved support messages and old staff card reply links. Telegram messages and scheduled deliveries remain. A new message arriving during confirmation stops the batch so you can review it again.
- See Telegram profile photos in the list and conversation header, with initials for unavailable photos. The list now fills the height of the conversation panel.

### Replies and routing

- Use **Advanced sending** in the reply area to format, schedule and review Telegram messages inline. Quick replies and advanced messages have separate drafts. Use quick reply to send a copy to the staff topic.
- Bots restricted to a single supergroup can opt in to private support with staff group replies. Studio saves incoming tickets before relaying them so staff can reply from the inbox if forwarding fails.

### Upgrade

- Back up the data directory and keys before upgrading. Apply the bundled SQLite migration before starting the new server. Existing conversations ending in an incoming message start unread. Earlier read times are unknown.

## 1.0.15

### Group Welcome & Goodbye

- Compose separate welcome and goodbye messages for each group. Use formatted text, media library files and albums, voice and video notes, stickers, live photos, paid media, polls and quizzes, locations, venues, contacts, dice, games, widgets and copied or forwarded channel posts.
- Configure keyboards, delivery options and forum topics separately. The panel checks message and keyboard combinations before saving. Previous templates and attachments continue to work without a database migration.
- Replace or automatically delete every item in a welcome album. Use /welcome and /goodbye to post the configured messages for a group.

## 1.0.14

### Dashboard and notifications

- Open Notifications from the sidebar to review chat approvals, support messages, new sign-ins, delivery results, payments and system alerts. Opening the list clears the unread count for the current session. Select a notification to open its source.
- Use the refreshed light and dark themes, bot avatars, responsive navigation and translated guides. Create quick replies inside Commands & Auto-Responder. Existing quick reply links still work.
- The dashboard uses shared query, form and validation services. The documentation gallery now generates WebP screenshots and thumbnails.

### Support, messages and files

- Find unanswered conversations first, reply to individual messages and send attachments from the support inbox.
- Compose announcements, review destinations and use Telegram tools from connected chats. Available actions depend on the chat type and the bot’s Telegram permissions.
- Select one or more files from the shared media library, upload new files, and organize or reuse them across bots.

### Upgrade

- Back up the database, uploads and keys before upgrading. Install from the matching lockfile and apply the bundled SQLite migrations before starting the server.
- The migration indexes eligible existing uploads without duplicating their contents. Check a previously saved attachment and the bots that use it after upgrading.
- The initial inbox includes pending chat approvals, unanswered support conversations and Stars payments awaiting review. Opening it does not approve chats, send replies or release payments.

## 1.0.13

### Manage scheduled posts together

- Review one card per plan with delivery counts and individual chat details. Change pending messages, times, attachments, buttons and destinations together, or edit a single chat.
- Cancel pending deliveries and queued follow-ups. Retry confirmed failures without repeating successful or uncertain deliveries. If the upload succeeded, only the rejected follow-up is requeued.
- Select older pending posts to group them explicitly, one per destination. Stale changes are rejected if the delivery state has changed.

### Other modules

- Select active groups and channels in leaderboard schedules and Paid Media. Use the appropriate subset for giveaway membership and AI group targets.
- Change targets and formatting in the leaderboard schedule editor. Inspect the latest per-chat results and retry rejected destinations without changing the next run.
- Review interrupted paid batches before resuming. Ending the batch clears the form.
- Updated guides and screenshots on GitHub Pages and in-app instructions in English, Turkish, German and Russian.

### Upgrade

- Back up the data directory before upgrading. The automatic SQLite migration keeps older scheduled posts independent and adds delivery tracking for future leaderboard runs.

## 1.0.12

### Schedule one post for multiple chats

- Use **Select all**, **Select all groups** (including supergroups) or **Select all channels** in the post editor. Each shortcut replaces the current selection with active connections for this bot. Pending and disabled chats stay out.
- Review the selected count and add or remove individual chats before saving. All destinations share one scheduled time. Telegram deliveries run in sequence and each has its own status.
- Updated the English, Turkish, German and Russian help, GitHub Pages guides and screenshot gallery. The documentation build now checks module coverage, links and image availability.
- No database migration is required from 1.0.11.

## 1.0.11

### Sidebar shortcuts

- All Bots, Overview and Modules stay in the workspace. These three links cannot be unpinned. The other shortcuts start empty.
- Pin a feature from a sidebar category or a search result, then open it directly from the workspace even when its category is closed. Use the pin again to remove the shortcut.
- The browser remembers pin order separately for each bot and selected chat. Pinned links work in the mobile drawer and the compact desktop rail.
- Quick replies and the Mini Apps list remain available from their categories. The registration form has a separate shortcut.
- No database migration is required from 1.0.10.

### Usage guides and sharing permissions

- Open an inline guide for each of the 41 feature entries, including Mini Apps. Read setup steps, field descriptions and troubleshooting in English, Turkish, German or Russian.
- Find 46 supported chat locks by label or code, add presets, review selected items and remove them individually or together. Save exceptions one per line.
- Keep Telegram command penalties for selected locks when editing a group. Removing a lock clears its custom penalty.

## 1.0.10

### Group management

- Set daily quiet hours and a time zone for each approved group. Night mode starts with 00:00–07:00 in Europe/Istanbul. It saves the group's sending permissions before closing the chat and checks the schedule again after a restart.
- Optionally remove files and media forwarded from other groups. A separate switch covers forwards whose source chat Telegram does not identify, including some private forwards.
- Allow specific domains and their subdomains in the link filter. A message containing any other link still triggers the rule.
- Find `/unban` and `/unmute` in the group command menu. Unmuting a member removes the individual restriction so the group’s current permissions apply.

### Dashboard and project

- Review bot status, subscribers, message volume, active modules and Mini Apps in responsive cards.
- Switch the project license to [The Unlicense](https://github.com/sametcn99/tg-bot-studio/blob/v1.0.10/LICENSE) and clarify testing limits and contribution guidelines in the README.

### Upgrade

- The new SQLite migration adds `night_mode_locks` to persist permissions. Existing groups keep their current behavior until you enable and configure night mode. Keep the bot online with permission to restrict members. File filtering requires permission to delete messages.

## 1.0.9

### Group moderation

- Save multi-line blocklists, link and flood settings, deletion preferences and timed penalties per group. Match punctuation, Turkish text, RE2 patterns, embedded links and edited messages, including captions.
- Apply content filters before automatic replies. Deletion and penalties are independent. **No penalty** no longer adds warnings. The separate automatic ban and bot-wide block for repeat offenders requires explicit opt-in.
- Timed moderation actions accept 60 seconds through 365 days, or 0 for the default. Unsafe durations are skipped to prevent accidental permanent restrictions.
- Check your existing rules after upgrading. Administrators, approved members and bots are exempt. Give the bot permission to delete messages. No database migration is required from 1.0.8.

### Scheduled channel posts

- Choose groups and channels together or schedule a channel-only post. Approve a pending channel in the editor or connect it by public username or numeric ID. Manual lookup checks that the bot can post and saves the verified numeric ID.
- Each destination has its own delivery record. A connection revoked before dispatch now results in a failed delivery without sending to Telegram.

## 1.0.8

### Chat approval

- New groups, supergroups and channels now wait for approval in **Chat Connections**. Check the Telegram chat ID, then approve or reject the chat. You can revisit rejected chats and disable or re-enable approved connections at any time.
- The bot ignores updates from unapproved chats and blocks outgoing actions, including scheduled posts and webhook messages. Refreshing the list does not grant access. Private messages are unaffected.
- **Automatically approve new groups and channels** is off by default for every bot. Turning it on applies only to future discoveries. Pending and rejected chats keep their status.

### Upgrade notes

- Existing active and disabled connections keep their settings. The previous auto-sync preference does not enable automatic approval. Check that every group or channel used by a scheduled post or webhook has an active connection, especially if you entered its ID manually.
- Back up the data directory and keys, then stop the old instance before upgrading. The additive SQLite migration records rejected chats. Docker and `bun run start` apply the migration at startup.

## 1.0.7

- Scheduled posts track file delivery separately from follow-up text and buttons. Rate-limited follow-ups are retried without uploading the files again. Check the chat before retrying an uncertain message or confirming delivery.
- Back up the data directory and keys before upgrading. Stop the previous dispatcher before starting this version. The additive SQLite migration preserves existing posts. Previously completed posts have no historical follow-up receipts.

## 1.0.6

### Before upgrading

- Back up the full data directory and preserve the existing JWT secret. Mount persistent data, key and backup volumes. Keep all key versions separately. Review the [upgrade checklist](https://github.com/sametcn99/tg-bot-studio/blob/v1.0.6/website/deployment/updates.md) and the [backup and restore guide](https://github.com/sametcn99/tg-bot-studio/blob/v1.0.6/website/deployment/backups.md).
- Stop the old instance before switching. Docker and `bun run start` encrypt a database snapshot, restore it and rehearse pending migrations before updating a versioned installation. Allow extra disk space and startup time. Manual Prisma commands bypass the rehearsal.
- Check existing webhooks with `bun run storage preflight`. Rotate short or missing keys with each receiver. Deduplicate outgoing events by `eventId`. Configure exact HTTPS origins for a separately hosted dashboard and match `TRUST_PROXY` to the deployment.

### Fixes

- Record Stars receipts, check the buyer, currency and amount, and queue delivery with the order update. Review missing receipts against Telegram history and block pending fulfillment when a matching refund is seen.
- Keep reviewed audiences, A/B assignments and delivery progress across restarts. Pick a winner once. Flag uncertain sends and stop automatic recovery of legacy broadcasts without a reproducible delivery plan.
- Separate VIP invitations, message delivery and verified membership. Preserve form answers, export them as CSV and apply daily rewards once. Keep support replies attached to the correct person and forum.
- Retry transient webhook failures through a persistent queue. Display signing keys only at creation or rotation. Separate session and backup keys from the dashboard JWT.
- Reduce file search and dashboard startup time, page broadcast history and scheduled work, and bound vector memory. Add upload inventory and verified recovery before manual cleanup.
- Update Bun to 1.5.0 and refresh dependencies. Check database readiness, compiled dashboard and Mini App flows, and both JavaScript size budgets in CI.

## 1.0.5

- Give buttons visible borders by default and make expandable sections easier to recognize with directional arrows and visible keyboard focus.
- Keep the dropdown arrow, refresh and help controls separate in chat pickers and other settings fields. Give the alarm chat picker the full row on narrow screens.
- Align the Security & Sessions and version entries in both sidebar layouts.
- Add hover, focus and expanded states to feature categories. Use keyboard-accessible links for bot cards on small screens.

## 1.0.4

- Reject scheduled posts dated in the past and offer a separate confirmation for sending immediately. The history shows the destination name, local time and delivery status. Expand a destination to see its chat ID.
- Check delivery receipts when a support reply loses its connection and keep track of which groups have received paid media. Retrying a partial send skips groups that already received it. Startup applies the SQLite migration for delivery receipts.
- Keep form answers separate when questions share a label. When two tabs edit the same form, owners can open the saved version with its updated preview or keep their draft.
- Sort subscribers across the full list before pagination. Keep row actions within reach on narrow screens and offer a retry when a list fails to load.
- Preserve unsaved edits when closing dialogs, return to the requested page after sign-in, and retain catalog searches when navigating back. Improve keyboard focus, form labels, menu contrast and page titles.

## 1.0.3

- Guide first-time owners from connecting a Telegram bot to testing their first automatic reply. Find features by task, including Turkish everyday phrases, and open the correct workflow on desktop or mobile.
- Keep support drafts with their recipients, save group edits across navigation, and restore expired sessions without leaving the current task.
- Freeze broadcast audiences at review time, reconcile uncertain submissions and prevent duplicate queue entries. Export exactly the filtered subscriber list as a usable CSV or JSON file.
- Isolate bot simulations, test selected conversations from their first step, reject conflicting triggers and validate quiz answers.
- Improve group settings loading, error recovery, phone layouts, form previews, scheduling and feature descriptions.

## 1.0.2

- Chat Connections and Scan Accounts display Telegram profiles and available chats. The new chat workspace manages modules per group, and the simulator can exercise CAPTCHA join requests and group interactions.
- Groups can enable social ratings for thank-you messages and reactions, reversible moderator penalties, and achievement collections. The member profile Mini App shows progress and chat standings.
- A dedicated, opt-in Telegram operator bot opens Studio in a mobile Mini App, with a live module catalog, favorites, and compact view. Scoped machine API keys support separate read and write access.
- The AI Assistant can respond in selected groups and channel discussions, apply quotas and model settings, and optionally generate files and sandboxed HTML games. Group memory and recent context have independent controls and member deletion commands.
- SQLite backup downloads now return the actual database file. Backups include achievement icons so they can be restored on a different installation.

For optional features and upgrade details, see the [Telegram community tools and operator guide](docs/telegram-community-and-operator.md).

## 1.0.1

- The dashboard displays each bot's Telegram profile photo when available and keeps the default avatar as a fallback.
- Module status filters stay on one line on mobile and desktop.
- Dashboard uploads support up to 512 MiB per file or attachment album. File fields and imports show live transfer progress and support cancellation during upload.
- Attachment saves report oversized requests as validation errors. Autoresponders skip empty text replies.
- Startup applies the new SQLite migration automatically. Telegram delivery above 50 MB requires a local Bot API server configured through `TELEGRAM_BOT_API_ROOT`.

## 1.0.0

First stable release of Telegram Bot Studio.

- The dashboard uses a Zinc theme with persistent light and dark modes.
- Custom commands and the Channel Post Scheduler can upload a single file or send up to ten files as a Telegram document album. Saved and newly selected attachments display their names and formats, with media previews where supported.
- The sidebar shows the installed version and checks GitHub Releases for newer stable versions.
- When upgrading an existing installation, Docker and `bun run start` apply pending SQLite migrations automatically.

Use the `v1.0.0` tag to build or deploy this exact version.
