# Telegram Bot & Mini App Management Studio

A self-hosted web application for managing multiple Telegram bots and Telegram Mini Apps (TMAs) from a single dashboard.

> **This project is 100% vibe-coded.** I’ve only verified some features through real-world testing. Use it at your own risk. I accept no liability. Contributions are welcome, and you’re free to fork and customize the project.

[Read the Studio documentation](https://sametcn99.github.io/tg-bot-studio/) · [Browse the screen gallery](#screen-gallery)

[![Studio bot dashboard with sample activity and health metrics](website/public/screens/preview/dashboard.webp)](https://sametcn99.github.io/tg-bot-studio/#screen/dashboard)

[Contributing](CONTRIBUTING.md) · [Support](SUPPORT.md) · [Security policy](SECURITY.md) · [Code of conduct](CODE_OF_CONDUCT.md) · [The Unlicense](LICENSE)

## Tech Stack

| Layer     | Technology                                                              |
| --------- | ----------------------------------------------------------------------- |
| Backend   | NestJS 12, grammY (multi-bot long-polling pool), class-validator        |
| Database  | SQLite via Prisma 7 (WAL mode) at `data/studio.sqlite`, versioned `prisma/migrations` |
| Dashboard | React 19, Vite, Material UI v9, React Router v7, TanStack Query, React Hook Form, Zod, i18next (English, Turkish, German & Russian) |
| Mini Apps | React + Vite shell with the official Telegram WebApp SDK                |
| Runtime   | Bun (`oven/bun:1.5.0` on Debian in Docker)                                     |

## Workspace shortcuts

[Workspace guide](https://sametcn99.github.io/tg-bot-studio/#guide/workspace) · [Chat lock codes](https://sametcn99.github.io/tg-bot-studio/#modules/locks) · [Night mode](https://sametcn99.github.io/tg-bot-studio/#modules/night-mode)

All Bots, Overview and Modules stay in the sidebar workspace. To add a shortcut, select the pin beside a feature in its category or in search results. Select the filled pin to remove it. Pins are kept in this browser for the current bot or selected chat. The compact sidebar shows pinned icons. Expand it to edit pins.

## In-app guides and chat locks

Choose **How to use** below a feature title or **Usage guide** in the catalog. The dialog includes a worked example, setup steps, field explanations where available, variables and troubleshooting. Group editors open the same guide. Close it with Escape or the close button to return to your draft.

Open Chat Locks, select an approved group and choose one or more content types. Search for a label or a code such as `document`. Presets add to your selection. Leave the allowlist blank unless you need exceptions. Each line, such as `command:/id`, exempts the entire matching message from these locks. Save for the group. The bot needs permission to delete messages.

The document lock also affects direct PDF uploads. To remove only files forwarded from other groups, use the forwarded-file filter in Moderation instead. Removing a lock also clears its custom Telegram penalty when you save.

## Quick Start (Local Development)

```bash
# 1. Use Bun 1.5.0 and the committed dependency versions
bun install --frozen-lockfile

# 2. Configure environment (defaults work out of the box)
cp .env.example .env

# 3. Apply migrations to the configured development database
bun run prisma:deploy

# 4. Run backend + dashboard + mini app dev servers concurrently
bun run dev
```

- Studio dashboard: http://localhost:5173
- NestJS API: http://localhost:3000/api/health

On first boot the master key from `ADMIN_MASTER_KEY` (default `admin123`) is hashed with Argon2id and stored in SQLite. Sign in with it and change it from the Security page.

## Production Build

```bash
bun run build    # compiles dashboard -> dist/client, TMA shell -> dist/client-tma, backend -> dist/server
bun run start    # applies pending prisma migrations, then serves everything on port 3000
```

### Database Migrations

Schema changes ship as versioned SQL under `prisma/migrations/`. `bun run start` and the Docker entrypoint run `prisma migrate deploy` before boot, so upgrading an existing installation applies only the pending migrations. Existing databases created before migrations were introduced need a one-time baseline:

```bash
bunx prisma migrate resolve --applied 0_init
```

## Releases and updates

Stable versions are published on [GitHub Releases](https://github.com/sametcn99/tg-bot-studio/releases). The dashboard sidebar shows the version installed on the server, checks for a newer stable release, and lets you refresh the check or open the release notes. To upgrade an existing Docker or Coolify installation, follow the [pre-upgrade checks](website/deployment/backups.md) and preserve the data, keys and backup volumes.

To publish a release, update the version in `package.json`, add the matching version heading and notes in `CHANGELOG.md`, and commit the changes. Push a matching `vMAJOR.MINOR.PATCH` tag. GitHub Actions runs CI and builds the production Docker image before publishing the GitHub Release for that tag.

GitHub Pages refreshes its release archive automatically when GitHub releases change. To load release notes in a local docs preview, sign in to GitHub CLI and run `bun run docs:releases` before `bun run docs:dev`.

## Tests & CI

Run `bun test` for the unit and integration suites. They cover Telegram data and locale validation, SQL migrations, configuration round trips, atomic rewards and payments, webhook delivery, broadcast recovery, retrieval, request limits, backup recovery and key rotation. CI also checks formatting, lint, types, Prisma schema drift, entry sizes, a browser smoke test against a disposable database, and a production image build.

- Run `bun run build` and `bun run check:bundles` to check the dashboard and Mini App gzip budgets. Use `bun run bench:panel` for cold login and first bot navigation with Chromium.
- Run `bun run bench:retrieval` for local synthetic file and knowledge retrieval timings. The benchmark excludes provider time.
- Install a Chromium headless shell with `bunx --no-install playwright install --only-shell chromium`, or set `CHROMIUM_PATH`. Run `bun run smoke:studio` after a build. The smoke test uses local fixtures and a temporary database.

## Security Posture

- **Production credential guard**: the server refuses to boot when `NODE_ENV=production` and `ADMIN_MASTER_KEY`/`JWT_SECRET` are unset or still at their documented defaults. Login throttle counters persist across restarts and are keyed on the proxy-aware client IP with `TRUST_PROXY` configured for the actual network. Direct deployments default to zero. Set the exact hop count or trusted subnets and overwrite forwarded headers at the edge.
- **Session transport**: the dashboard JWT ships as an `HttpOnly` `SameSite=Strict` cookie (bearer headers still accepted for API clients). SSE streams authenticate with a 30-second single-use ticket (`POST /api/auth/sse-ticket`) instead of a URL-borne token. A strict CSP is enabled with allowances for Telegram's WebApp SDK and https media.
- **Mini App initData**: HMAC validation is constant-time and `auth_date` must be fresher than 24 hours (replay protection).
- **Webhooks** use one-time signing keys. Inbound requests require `X-Webhook-Signature` computed over the raw body using HMAC-SHA256 in hex. Outbound requests use `X-Studio-Signature` and `X-Studio-Event-Id`. Persist the event ID and business change together at the receiver. Studio retries temporary failures with the original ID, a ten-second request timeout and up to eight attempts. Outbound URLs are screened for local names and private literals by default. Restrict egress at the network layer as well.
- **Request policy** permits same-origin browser traffic and configured HTTPS origins. Requests without Origin still require route-specific authentication. See [proxy examples and body limits](website/deployment/proxy.md).
- **Metrics scraping**: `GET /api/metrics` requires either `Authorization: Bearer $METRICS_BEARER_TOKEN` or an authenticated dashboard session — bot usernames and audience sizes are no longer public.
- **Secrets never echo**: module configs mask credential-shaped fields (`apiKey`, tokens) in GET responses; the sentinel `__MASKED__` preserves stored values when saving a form back.

## File uploads

The dashboard supports uploads up to 512 MiB per file or attachment album. The browser shows progress and sends authenticated 4 MiB chunks, so any reverse proxy in front of Studio must accept requests of that size. Uploads are stored in SQLite and included in database backups. A bot configuration export keeps references to newly uploaded media. To transfer that media to a different installation, restore a Studio database backup.

The hosted Telegram Bot API accepts uploads up to 50 MB. To send larger files, run Telegram's Bot API server with `--local` and set `TELEGRAM_BOT_API_ROOT` to its base URL in Studio. If that server returns absolute paths for downloaded files, mount its data directory read-only at the same path in Studio and set `TELEGRAM_BOT_API_FILES_DIR` to that directory. Follow [Telegram's migration instructions](https://core.telegram.org/bots/api#logout) when switching an active bot to a local API server.

## Backup & Restore

The daily backup job creates encrypted `.db.enc` snapshots and keeps ten managed archives. Set `DISABLE_NIGHTLY_BACKUP=1` to opt out. SQLite snapshots include stored uploads. Back up file-based assets separately. Preserve every session and backup key version in a secure, separate location. Run exactly one Studio instance for each database and set of bot tokens.

Before upgrading an existing installation, read the [recovery and migration guide](website/deployment/backups.md). Run `bun run storage preflight` on a cold copy, retain the old JWT secret for scan-account migration, rotate flagged webhook keys, and protect previous plaintext snapshots. After migration, review pending payments and membership status. If an outage may have prevented the first receipt from being written, [compare with Telegram](website/deployment/updates.md) and check for refunds and earlier deliveries before manual confirmation. Legacy broadcasts without an audience snapshot cannot resume automatically. Register old configuration exports before considering upload cleanup. Deletion requires an explicit review and a successful restore drill.

## Bot Portability & Operations

- **Clone bot**: copy module toggles/configs, autoresponders, drip campaigns, and mini apps to a new bot from the bot dashboard (requires a fresh BotFather token).
- **Export/Import**: full bot configuration as a JSON bundle (AI API keys excluded from exports, version-checked and idempotent on re-import — Mini Apps included).
- **Template gallery**: save any bot's export bundle as a named template and apply it to other bots in one click.
- **Backups** support authenticated creation, download and deletion at `/api/backup`. Verify encrypted archives using `bun run storage verify ARCHIVE`.
- **Health monitoring**: the studio watches every bot's poller state, records failure/recovery events, and can push Telegram alerts to a configured chat — with a studio-wide operator bot fallback (`HEALTH_ALERT_BOT_TOKEN` + `HEALTH_ALERT_CHAT_ID`) so even a revoked token page gets out, and automatic retry of undelivered alerts.
- **Resumable broadcasts** save the audience, variant and progress for each recipient. An interrupted send with unknown delivery status is listed separately and skipped on resume.
- **Prometheus metrics**: `GET /api/metrics` exposes runtime gauges (bot statuses, daily volume, enabled modules, audience size, uptime, memory, DB size, HTTP latency histogram) in the Prometheus text format; scraping requires a bearer token or an authenticated session.

## Automation & Content Features

- **Visual flow builder**: multi-step conversation trees (message, input, condition, delay, tag nodes) triggered by commands, keywords, or `/start`, with persistent per-user sessions, inline-button navigation, and sandbox testing through the real middleware chain.
- **[Group Welcome & Goodbye](https://sametcn99.github.io/tg-bot-studio/#screen/welcome)** lets each group choose separate messages for arrivals and departures. Send formatted text, files, albums, quizzes, locations and other Telegram messages with independent keyboards and topic routing. Cleanup covers the whole welcome album.
- **[Notifications](https://sametcn99.github.io/tg-bot-studio/#screen/notifications)** collects pending chat approvals, join requests, support messages, sign-ins, delivery results, moderation alerts, bot health, backup failures, Studio updates, Mini App and payment events across bots. The sidebar bell turns amber for unread activity. Opening the list clears this session’s count. Select an event to open the relevant page and take action.
  - **My devices** enables Web Push on HTTPS. On iOS and iPadOS 16.4+ launch Studio from the Home Screen. Start on a trusted device because detailed previews may appear on its lock screen. Continuing after the seven-day session expires is opt-in. Sign-out and device removal stop future deliveries.
  - **Telegram destinations** accept independent private channels, groups and forum topics. Configure an HTTPS `APP_URL`, grant the bot posting rights and approve its connection. Select a default sender or override it for a destination. Verify the chat, connect, choose sources, enable it and send a test. Linked discussions and public destinations are blocked. A channel can retain old messages when its audience changes.
  - **Preferences** start with 18 of 36 events. No source filter means all bots plus Studio. Quiet hours start disabled. Choose weekdays, local times, immediate exceptions and one optional end-of-period summary. A period that spans midnight belongs to its starting day.
  - **Delivery history** shows each attempt. The counters show pending jobs, the longest wait, invalid subscriptions and uncertain outcomes. Temporary refusals retry up to three times. Check the destination before manually retrying an unknown outcome. Push acceptance does not establish device receipt. Mark as read checks that the conversation has no newer message.
  - **Operations** uses the existing SQLite database and a versioned key in `STUDIO_KEYS_DIR` (default `DATA_DIR/keys`). Preserve the keys separately when backing up. Set `WEB_PUSH_SUBJECT` to an administrator mailto URI or use the HTTPS app origin for VAPID. Use `NOTIFICATIONS_PAUSED=1` during recovery, check the restored destinations, then remove the flag and restart. Pending deliveries can resume. Revoke lost devices before restarting. A managed chat also configured for legacy health alerts uses the managed delivery rules. Removing the managed destination restores any previous health settings. Independent legacy alerts keep their existing setup.

- **Telegram tools** let you compose, schedule and manage messages from active chats, subscriber records and support threads. Review the destination before changing members, permissions, topics or invite links. Recent previews are held in memory for the running bot.
- **Subscriber announcements** support direct uploads, albums, GIFs, voice and video messages, polls, quizzes, keyboards and Stars-locked photos or videos. Review fixes the audience. Choose a local send time or leave it blank for immediate dispatch.
- **Broadcast A/B experiments**: up to 3 variants sent to a deterministic test split, per-variant click-through tracking via redirect links, and one-click winner roll-out to the remaining audience.
- **Shared media library** stores completed attachment uploads per bot, including documents, archives and code. Reuse one or more files from media fields, organize them with folders, tags and favorites, or register URLs and Telegram file IDs.
- **Group file search**: indexes files shared in targeted groups and auto-answers "X var mı?" / "does anyone have X?" questions with a mention and t.me links; `/ara` and `/find` search on demand.
- **Inline mode**: answer `@bot <query>` searches in any chat with saved quick answers, optionally routed through the AI assistant (requires `/setinline` in @BotFather).
- **AI translation**: translate any studio text (welcome templates, rules, broadcasts) into a subset of the 14 supported bot languages in one provider call, then apply the result to the field.
- **Mini App templates**: nine ready templates — e-commerce (Stars checkout), loyalty hub, forms, reward wheel, webview, points leaderboard, member profile, achievements, and a support desk that relays requests to the support module's admin chat.

See the [Telegram community tools and operator guide](docs/telegram-community-and-operator.md) for social ratings, achievements, group AI, and separate operator and machine access.

## Deployment & Maintenance

For a new Compose install, check out a stable release, copy `.env.example` to `.env`, and set independent `ADMIN_MASTER_KEY` and `JWT_SECRET` values. Set `APP_URL` to your public HTTPS origin. Leave `CORS_ORIGINS` empty for same-origin hosting. Configure `TRUST_PROXY` for your proxy topology. Then build and start the stack.

```bash
docker compose up -d --build
docker compose ps
```

The stack exposes port `3000` on the Compose network. Add a reverse proxy or a loopback port mapping to reach it from the host. Run one instance and keep the `tg_bot_studio_data`, `tg_bot_studio_keys` and `tg_bot_studio_backups` volumes across redeployments. Check `GET /api/health` and verify a real Telegram bot reply.

- [Installation guides](https://sametcn99.github.io/tg-bot-studio/#guide/deploy) for Docker, Coolify, Dokploy, Portainer, Railway, Render and Bun with systemd
- [HTTPS and proxies](https://sametcn99.github.io/tg-bot-studio/#guide/deploy/proxy) with Caddy and Nginx examples
- [Runtime variables and defaults](https://sametcn99.github.io/tg-bot-studio/#guide/deploy/configuration)
- [Updates and rollback](https://sametcn99.github.io/tg-bot-studio/#guide/deploy/updates) and [backup, restore and host migration](https://sametcn99.github.io/tg-bot-studio/#guide/deploy/backups)
- [Telegram connectivity](https://sametcn99.github.io/tg-bot-studio/#guide/deploy/telegram) and [monitoring and troubleshooting](https://sametcn99.github.io/tg-bot-studio/#guide/deploy/monitoring)

## Project Structure

```text
tg-bot-studio/
├── Dockerfile                  # Multi-stage production container build
├── docker-compose.yml          # Container orchestrator with volume persistence
├── vite.config.mts              # Dashboard build (dist/client)
├── vite.config.tma.mts          # Mini App shell build (dist/client-tma)
├── data/                       # SQLite database folder (Docker volume mount)
└── src/
    ├── client/                 # React 19 Studio Dashboard
    ├── client-tma/             # Telegram Mini App webview shell + templates
    └── server/                 # NestJS backend
        ├── common/             # Guards, filters, interceptors, decorators, utils
        ├── database/           # SQLite service and migrations
        ├── auth/               # Master key authentication and sessions
        ├── bots/               # Bot CRUD, clone, export/import, backups
        ├── bot-engine/         # Multi-bot runtime pool and grammY dispatch
        ├── i18n/               # Bot-side locale packs (14 languages)
        ├── metrics/            # Prometheus metrics endpoint (/api/metrics)
        ├── templates/          # Bot template gallery (save/apply export bundles)
        └── modules/            # Isolated feature modules (38 toggleable)
```

See the [dashboard architecture guide](src/client/ARCHITECTURE.md) for route ownership, forms, query keys and the local browser checks.

## Module Catalog

The [module reference](https://sametcn99.github.io/tg-bot-studio/#modules) has a dedicated guide for each module, Mini App Studio and the AI member profiles editor. Each guide covers requirements, setup, operation, troubleshooting and the corresponding screenshots.

The runtime has 38 toggleable modules. The Studio also provides an AI member profile editor. The catalog below groups them by function:

| Category                  | Modules                                                                                                                                                                                                                                                                                                    |
| ------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Directory & Content       | Chat Connections, Start Menu, Channel Post Scheduler, Shared Media Library, Group File Search                                                                                                                                                                                                                                 |
| Communication & CRM       | Support Desk (Livegram), Business Secretary, Drip Sequences, Broadcast Engine, Audience CRM                                                                                                                                                                                                                |
| Community & Moderation    | Group Welcome & Goodbye, Captcha Gatekeeper, Moderation & Anti-Spam, Group Moderation Commands, Group Admin Tools, Night mode, Chat Locks, AntiRaid, Group Rules, Admin Log Channel, Message Cleaning, Forum Topic Management, Ban Federations, Achievements, Social Rating, Bot Reply Language, Giveaways Engine, Referral Leaderboard, Quizzes & Polls, Reaction Analytics, Message Score & Leaderboard |
| Automation & Monetization | AI Assistant, AI Member Profiles, Commands & Auto-Responder, Paid Media Paywall, VIP Subscriptions, Webhooks Hub, Bot-to-Bot Commands, Inline Mode Answers, Visual Flow Builder                                                                                                                                                 |

Every module ships with an integrated Documentation & Setup Guide dialog (Overview & Use Cases, Step-by-Step Setup, Placeholders Dictionary, Troubleshooting & Rate Limits) available from its dashboard page.

### Chat Connections

New groups, supergroups and channels appear under **Awaiting approval** in Chat Connections. Check the Telegram chat ID before approving. Until approved, the bot ignores updates from that chat and blocks outgoing actions, including scheduled sends. Refreshing the list never approves a chat. Rejected chats can be approved later, and active connections can be disabled or re-enabled at any time. Adding a connection manually also grants access once its numeric ID is known.

**Automatically approve new groups and channels** is off by default for each bot. Turning it on only affects future discoveries. Existing connections keep their active or disabled state on upgrade. The old auto-sync preference does not grant automatic approval. Private conversations are unaffected by the approval check.

### Channel Post Scheduler

For uploaded albums with buttons or uploads with long captions, the scheduler sends a separate message. After files are accepted, only this message can be retried. Telegram rate limits schedule up to three additional attempts respecting the requested delay. Refresh the table to see delivery progress. On rejection, correct the underlying problem before retrying. On timeout or interrupted dispatch, check the chat before choosing **Mark message delivered** or **Retry message only**. An uncertain file upload requires manual inspection.

In the post editor, use **Select all**, **Select all groups** (including supergroups) or **Select all channels**. Each button replaces the selection with active destinations for this bot. Add or remove individual chats before saving. They share one scheduled time and are dispatched in sequence. Each destination gets its own delivery record under one plan card. Expand **Delivery details** to edit one chat. **Edit all** changes the selected pending copies. **Cancel all** stops queued deliveries and **Retry failed** retries only confirmed failures, without uploading accepted files again. To group older pending posts, select one per chat and choose **Group selected**. [Scheduling guide](https://sametcn99.github.io/tg-bot-studio/#modules/scheduler) You can approve a pending channel in the editor, or enter its public @username or private numeric ID and choose **Approve and select**. A manual lookup requires a running bot with permission to post and saves the channel's numeric ID. Approval adds a bot-wide connection even if you cancel the draft. Disabling the connection blocks later sends.

### Group File Search

Indexes every file shared in the module's target groups (documents, videos, audio, photos with captions — filename plus caption, Turkish-folded so "basvuru" finds "Başvuru Formu.pdf"). When a member asks a question like "X var mı?", "kimde var?", "yok mu?", or "does anyone have X?", the bot replies to their message, mentions them, and lists the matching files as t.me message links (newest first, capped by a per-chat max-results setting). `/ara <query>` and `/find <query>` search the index explicitly, per-user and per-chat cooldowns keep the group quiet, and additional trigger regexes can be configured per chat for other languages. The module page lists the whole index with a free-text filter, links back to the original messages, and supports pruning stale rows.

> **Group privacy note:** the bot only sees member messages when it is a group administrator or privacy mode is disabled via BotFather. The Bot API exposes no message history, so the index starts filling from the moment the module is enabled — earlier files cannot be searched. In basic (non-supergroup) groups message links do not exist; the bot re-sends the matched file itself as the reply.

**Retroactive indexing (backfill):** the Bot API cannot read history, but the studio can index it through a connected Telegram account. Connections → *Scan Accounts* manages one or more MTProto accounts per bot (login wizard: optional api_id/api_hash from my.telegram.org, phone, code, 2FA; the session is stored AES-GCM encrypted and used only to read the histories you pick). From the module page, choose an account, a target chat and a depth (last 1,000/5,000/10,000 or the entire history) — the paced scan upserts every media message into the same index with real message ids, is flood-wait aware, cancellable, and safe to re-run (no duplicates). GramJS (`telegram`) runs under Bun.

### Message Score & Leaderboard

Scores member activity in every group the bot operates in (messages, replies to others, and media, each with a configurable weight) and ranks the most active members per period (today, 7 days, 30 days, all time). The rich message composer selects one or many target chats, defines header, per-member row template, and footer with placeholders (`{rank}`, `{medal}`, `{mention}`, `{score}`, `{messages}`, `{group_name}`, ...), parse mode, medal emojis, and silent delivery — with a server-rendered live preview. Postings can be sent instantly or automated through schedules (once, hourly, daily, weekly in UTC) managed from the module page.

> **Group privacy note:** Telegram hides regular member messages from bots unless the bot is a group administrator or bot privacy mode is disabled via BotFather. Enable one of the two so the module can score activity.

### Moderation & Anti-Spam

Enable the module, choose an approved group, and give the bot permission to delete messages. Test with a regular member. Administrators, approved members and bots are exempt. Enter one word, phrase or RE2 expression per line, for example **free crypto** or **/sale[0-9]+/i**. Links and words are checked in text and media captions, including edits. Edits do not count toward the flood limit.

Message deletion and penalties are independent. **No penalty** does not add warnings. **Warn** uses the group's shared warning ledger. The separate repeat-offender switch is off by default. If enabled with a positive threshold, repeated word or link violations ban the member in that group and block them for this bot. Per-entry actions take precedence. Flood and repeat-offender counters are in memory and reset on restart.

### Group Moderation Suite

Beyond automated moderation, the studio bundles a full in-group admin toolkit: ban/mute/kick command families with timed, delete and silent variants, persistent warnings with configurable limits, purge commands, fine-grained content locks (45+ types with allowlists and script/script-language filters), AntiRaid join-storm defense, per-group rules and reply language, user reports with approvals, forum topic management, message cleaning, and ban federations whose ban lists are enforced across every group of every studio bot. All actions can stream to an Admin Log Channel for a full audit trail.

#### Night mode and per-group filters

Enable **Night mode** and save the hours for each approved group separately. The initial daily interval is 00:00–07:00 in Europe/Istanbul. You can select another time zone and cross midnight. The bot needs permission to restrict members. It checks every 15 seconds and on startup. While offline it cannot change Telegram permissions. Once online it reconciles the schedule with the saved permissions. Administrators can still post. Before disconnecting a group, Studio attempts to restore its sending permissions.

In **Moderation & Anti-Spam**, the file filter can remove files and media forwarded from other identifiable groups. Telegram may supply only the author. A separate opt-in covers these unknown origins, including private forwards. Original uploads and text-only forwards are unaffected. The link filter accepts one allowed domain per line, including its subdomains. A message containing any other link still triggers the configured action.

Enable **Group Moderation Commands** for the selected group. With restriction rights, reply to a member or pass a numeric user ID to `/mute`, `/unmute`, `/ban` or `/unban`. Individual mutes require a supergroup. In **Group Admin Tools**, use `/id` as a reply to find the author's ID, or alone for the group ID.

### Visual Builders & Zero Raw JSON Experience

- **Visual Button Builder**: Build Telegram inline keyboards visually with drag/add row and button controls (URL, Callback, WebApp, Copy Text) and real-time Telegram button rendering.
- **Visual Drip Sequence Builder**: Build onboarding and sales drip campaigns with interactive timelines and quick delay chips (`+15m`, `+1h`, `+24h`, `+3d`).
- **Visual Mini App Configurator**: Configure E-Commerce catalogs, Custom Forms, Spin-to-Win wheels, and Loyalty tiers without writing raw JSON.
- **Quick Datetime Helpers**: One-click scheduling chips (`+1h`, `+24h`, `+7d`) across scheduling forms.

### Smarter AI Engine with RAG & Multimodal Voice

- **RAG Knowledge Base**: Upload custom company documents, FAQs, and policies with keyword/semantic indexing and an interactive search testing sandbox.
- **Multimodal Voice Support**: Automatic voice note transcription powered by OpenAI Whisper STT.
- **Persistent SQLite Conversation Memory**: Long-term contextual memory per user stored directly in SQLite.
- **Smart Human Handoff**: Automatic detection of frustration/support requests to route queries to live agents.

### In-Studio Bot Sandbox Simulator

Test commands (`/start`, `/help`, etc.), interactive inline buttons, and AI assistant answers live in a Telegram-like sandbox drawer right inside the management studio without needing your phone.

### Bot Diagnostics & 1-Click Starter Presets

- **Diagnostics Inspector**: Instant health check verifying Telegram Bot API token validity, pool runtime status, Group Privacy Mode, and connected chats.
- **1-Click Starter Presets**: Provision curated bundles for **E-Commerce**, **Community & Moderation**, **Customer Support**, or **Growth & Marketing** during bot creation or anytime from the dashboard.

### Real Two-Way Web Support Desk with AI Copilot

Manage and reply to customer tickets directly from the web dashboard. Features canned replies and an AI Copilot that drafts contextual answers based on conversation history.

Filter unread and unanswered conversations independently. Search by sender, Telegram ID or last message. Sort both ways by activity, incoming message, read time, staff reply, first message, counts, name, ID or read status. Opening an unread thread marks it read for the team. Use the row menu or select up to 1,000 matching conversations to change read status or delete Studio history. Deletion also removes old staff card reply links. Telegram messages and scheduled deliveries remain.

Use **Advanced sending** in the reply area to format, schedule and review Telegram operations inline. Quick replies and advanced messages have separate drafts. Only quick replies mirror to the staff topic.

When a bot is restricted to one supergroup, private support is off by default. In Support Desk, select an approved staff group, enable group replies and turn on **Allow support with a single-group restriction** to permit private support and the enabled Start Menu. Other modules stay restricted. Incoming group-mode requests are saved before forwarding. If the staff copy fails, reply from the inbox and check the connection and posting rights.

Support uses forum topics by default. For a private staff group, enable group replies and choose English or Turkish. Every member can reply to cards and attachments and run support commands. Only connect a trusted team. Reply mappings expire with support history. The Start Menu can show a contact button when both its label and instructions are filled.

## Documentation

- Placeholder dictionary (`{first_name}`, `{user_id}`, `{mention}`, `{group_name}`, ...) is available in each module’s usage guide with one-click copy.
- Telegram rate limit guidance (429 backoff) and required bot permissions are documented per module in the dashboard.
- Four interface languages (English, Turkish, German, Russian) switchable instantly from the top navigation bar; bots themselves reply in any of 14 languages, settable per group.
- API reference lives at `/api/docs` (OpenAPI/Swagger UI) on any running instance.

> **Manifest note:** frontend libraries (React, MUI, i18next, …) are intentionally declared in `devDependencies` — Vite bundles them into `dist/client`, and the Docker runner's `bun install --production` correctly excludes them, keeping the runtime image small. Do not import them from server code; it would build locally and crash in the container.

## Screen gallery

Open a section to view the running interfaces with fictional English-language records. Select an image on GitHub to inspect it at full size.

To rebuild the captures, install dependencies, run `bunx playwright install chromium`, then run `bun run docs:capture`. Set `CHROMIUM_PATH` to use an existing Chromium executable. The capture uses the built clients with local fixtures. It generates full WebP screenshots in `website/public/screens/` and smaller WebP thumbnails in `preview/`. Pages taller than 16,383 pixels are scaled proportionally to fit the WebP size limit. It needs no database, bot token or Telegram account. Run `bun run docs:dev` to preview the documentation site or `bun run docs:build` to build it in `dist/pages`.

The documentation takes visual cues from Telegram’s public website and developer guides. Telegram Bot Studio is an independent project. [Telegram website](https://telegram.org/) · [Telegram developer guides](https://core.telegram.org/bots)

<!-- studio-gallery:start -->
<details>
<summary>Studio workspace (26)</summary>

#### Bot fleet

Bot cards show the Telegram profile photo when available, or a bot icon otherwise. Compare status, subscribers and daily activity.

![Bot fleet](website/public/screens/fleet.webp)

#### Bot dashboard

Open one bot to see its activity, health, enabled features and operational settings.

![Bot dashboard](website/public/screens/dashboard.webp)

#### Studio sign-in

Use the installation’s master key to start an operator session.

![Studio sign-in](website/public/screens/login.webp)

#### Feature catalog

Find a module by task and enable it for the selected bot.

![Feature catalog](website/public/screens/features.webp)

#### Quick reply editor

Save a full-message rule and test it within Commands & Auto-Responder.

![Quick reply editor](website/public/screens/quick-reply.webp)

#### Notifications

Review activity, enable Web Push and connect private Telegram destinations. Choose bots, events and quiet hours, then inspect delivery attempts.

![Notifications](website/public/screens/notifications.webp)

#### Security & sessions

Rotate the master key, review sign-ins and revoke individual sessions.

![Security & sessions](website/public/screens/security.webp)

#### Mini App Studio

Choose a template, edit its configuration and publish a member-facing app.

![Mini App Studio](website/public/screens/mini-studio.webp)

#### Registration form builder

Define a registration form and preview the member experience.

![Registration form builder](website/public/screens/form-builder.webp)

#### Chat workspace

See the features active in a single group.

![Chat workspace](website/public/screens/chat.webp)

#### Telegram tools

Compose a reply, manage members or change the selected chat.

![Telegram tools](website/public/screens/telegram-tools.webp)

#### Chat module catalog

Choose features to activate for a specific chat.

![Chat module catalog](website/public/screens/chat-add.webp)

#### Connection settings

Review the connected chat and manage its settings.

![Connection settings](website/public/screens/chat-settings.webp)

#### Chat achievement editor

Define milestones and thresholds for a particular community.

![Chat achievement editor](website/public/screens/award-editor.webp)

#### Telegram operator

Manage a bot through the private operator Mini App on a phone.

![Telegram operator](website/public/screens/operator.webp)

#### Conversation canvas

Follow a conversation through its trigger, messages and input steps.

![Conversation canvas](website/public/screens/flow-canvas.webp)

#### Add a bot

Register a BotFather bot in the workspace.

![Add a bot](website/public/screens/add-bot.webp)

#### Bot diagnostics

Check runtime health and review the results of individual checks.

![Bot diagnostics](website/public/screens/diagnostics.webp)

#### Starter presets

Apply a preset to configure a set of related features.

![Starter presets](website/public/screens/presets.webp)

#### Bot simulator

Follow a simulated conversation before trying it in a live chat.

![Bot simulator](website/public/screens/simulator.webp)

#### Template gallery

Reuse a saved bot configuration across the fleet.

![Template gallery](website/public/screens/bot-templates.webp)

#### Clone a bot

Copy an existing configuration to a newly registered bot.

![Clone a bot](website/public/screens/clone.webp)

#### Form configuration

Edit form fields and review responses alongside the preview.

![Form configuration](website/public/screens/mini-form.webp)

#### Shop configuration

Manage products, prices and orders alongside the member preview.

![Shop configuration](website/public/screens/mini-shop.webp)

#### Operator navigation

Search modules and open a favorite from the mobile operator menu.

![Operator navigation](website/public/screens/operator-menu.webp)

#### Operator preferences

Adjust the mobile layout for your own operator account.

![Operator preferences](website/public/screens/operator-preferences.webp)

</details>

<details>
<summary>Messaging & automation (14)</summary>

#### Scheduled post editor

Choose recipients, compose a post and schedule its delivery.

![Scheduled post editor](website/public/screens/schedule-editor.webp)

#### Drip sequence editor

Arrange timed messages in a campaign.

![Drip sequence editor](website/public/screens/drip-editor.webp)

#### Start menu editor

Create a destination and choose where it appears in the menu.

![Start menu editor](website/public/screens/menu-editor.webp)

#### Announcement review

Check the message and audience size before confirming delivery.

![Announcement review](website/public/screens/broadcast-review.webp)

#### Start Menu

Unified /start menu: chat folder (addlist), channel, group, and web buttons with sections, layout control, click analytics, and /menu re-open.

![Start Menu](website/public/screens/start-menu.webp)

#### Channel Post Scheduler

Schedule a post for one or more groups and channels.

![Channel Post Scheduler](website/public/screens/scheduler.webp)

#### Support Desk (Livegram)

Support accepts a staff forum or a private staff group with group replies enabled.

![Support Desk (Livegram)](website/public/screens/support.webp)

#### Business Secretary

Auto-answers clients writing to a Telegram Business account.

![Business Secretary](website/public/screens/business.webp)

#### Drip Sequences

Timed multi-step sequences such as onboarding journeys.

![Drip Sequences](website/public/screens/drip.webp)

#### Send an announcement

Send or schedule text, media and polls for all subscribers or a filtered audience.

![Send an announcement](website/public/screens/broadcast.webp)

#### AI Assistant

24/7 AI answering via OpenAI, Gemini, or any OpenAI-compatible URL (OpenRouter, DeepSeek, Ollama…).

![AI Assistant](website/public/screens/ai-assistant.webp)

#### Commands & Auto-Responder

Custom /commands and keyword triggers with media.

![Commands & Auto-Responder](website/public/screens/autoresponder.webp)

#### Inline Mode Answers

Answer @bot queries in any chat with saved quick answers or AI-generated replies.

![Inline Mode Answers](website/public/screens/inline-mode.webp)

#### Visual Flow Builder

Multi-step conversation trees with message, input, condition, delay, and tag nodes.

![Visual Flow Builder](website/public/screens/flows.webp)

</details>

<details>
<summary>People & community (17)</summary>

#### Module usage guide

Open the guide to see a worked example, setup steps, fields, variables and troubleshooting.

![Module usage guide](website/public/screens/module-help.webp)

#### Giveaway editor

Choose a prize, entry requirements and a closing time.

![Giveaway editor](website/public/screens/giveaway-editor.webp)

#### Member record

Review a subscriber’s tags, notes and account details.

![Member record](website/public/screens/member-record.webp)

#### Scan accounts

Manage the accounts available for importing chat history.

![Scan accounts](website/public/screens/scan-accounts.webp)

#### Connect a scan account

Start the Telegram account setup wizard.

![Connect a scan account](website/public/screens/scan-wizard.webp)

#### Chat Connections

Central address book of your groups and channels; target pickers across every module are powered from this list.

![Chat Connections](website/public/screens/connections.webp)

#### Audience CRM

Subscriber profiles, tags, notes, and CSV/JSON export.

![Audience CRM](website/public/screens/crm.webp)

#### Group Welcome & Goodbye

Choose separate message types, media, buttons and delivery options for joins and departures.

![Group Welcome & Goodbye](website/public/screens/welcome.webp)

#### Giveaways Engine

Channel-gated giveaways with verifiable winner draws.

![Giveaways Engine](website/public/screens/giveaways.webp)

#### Referral Leaderboard

Deep-link referral tracking with point rewards and /top.

![Referral Leaderboard](website/public/screens/referrals.webp)

#### Quizzes & Polls

Timed trivia with persistent scoreboards.

![Quizzes & Polls](website/public/screens/quizzes.webp)

#### Reaction Analytics

Tracks channel post reactions and rewards points.

![Reaction Analytics](website/public/screens/reactions.webp)

#### Message Score & Leaderboard

Scores member activity in groups (messages, replies, media), lists the most active members, and posts rich leaderboards to one or many chats on a schedule.

![Message Score & Leaderboard](website/public/screens/message-score.webp)

#### AI member profiles

Review information remembered by the group AI assistant.

![AI member profiles](website/public/screens/ai-member-profiles.webp)

#### Achievements

Give members a personal collection of achievements and show progress.

![Achievements](website/public/screens/achievements.webp)

#### Social rating

Award points for thank-you replies and reactions.

![Social rating](website/public/screens/social-rating.webp)

#### Group Rules

Per-group rules with /rules delivery and the {rules} placeholder button.

![Group Rules](website/public/screens/rules.webp)

</details>

<details>
<summary>Commerce & media (5)</summary>

#### Media picker

Choose an existing asset or register a reusable media file.

![Media picker](website/public/screens/asset-picker.webp)

#### Paid Media Paywall

Stars-locked photos and videos via sendPaidMedia.

![Paid Media Paywall](website/public/screens/paid-media.webp)

#### VIP Subscriptions

Star-priced 30-day invites with Telegram membership checks.

![VIP Subscriptions](website/public/screens/vip-subs.webp)

#### Shared Media Library

Organize files for this bot and reuse them across the panel.

![Shared Media Library](website/public/screens/media-library.webp)

#### Group File Search

Indexes files shared in targeted groups and auto-answers “does anyone have X?” questions with t.me links.

![Group File Search](website/public/screens/file-search.webp)

</details>

<details>
<summary>Group management (10)</summary>

#### Captcha Gatekeeper

Button, math or PM verification with kick timers and join requests.

![Captcha Gatekeeper](website/public/screens/captcha.webp)

#### Moderation & Anti-Spam

Blacklisted words, link blocking, flood control, strike escalation.

![Moderation & Anti-Spam](website/public/screens/moderation.webp)

#### Group Moderation Commands

In-group admin commands: ban, mute, kick, warnings, purges, approvals, silent actions.

![Group Moderation Commands](website/public/screens/group-moderation.webp)

#### Group Admin Tools

Pins, user reports, admin list, /id and /info lookups, echo, and command disabling.

![Group Admin Tools](website/public/screens/group-tools.webp)

#### Night mode

Set daily quiet hours for each group. Administrators can still post.

![Night mode](website/public/screens/night-mode.webp)

#### Chat Locks

Fine-grained content locks: stickers, gifs, polls, forwards, links, scripts and more.

![Chat Locks](website/public/screens/locks.webp)

#### AntiRaid

Temporarily bans joiners during raid attacks, manually or automatically.

![AntiRaid](website/public/screens/antiraid.webp)

#### Message Cleaning

Auto-deletes used commands, service messages, and bot action messages.

![Message Cleaning](website/public/screens/cleaning.webp)

#### Forum Topic Management

Create, rename, close and delete forum topics from chat commands.

![Forum Topic Management](website/public/screens/topics.webp)

#### Ban Federations

Shared ban lists enforced across all joined chats of every studio bot.

![Ban Federations](website/public/screens/federation.webp)

</details>

<details>
<summary>Integrations (6)</summary>

#### Inbound webhooks

Configure incoming notifications and their destination chat.

![Inbound webhooks](website/public/screens/inbound-hooks.webp)

#### Webhook deliveries

Review the delivery timestamp and HTTP response for outgoing events.

![Webhook deliveries](website/public/screens/delivery-log.webp)

#### Webhooks Hub

Signed outgoing events and inbound automation triggers.

![Webhooks Hub](website/public/screens/webhooks.webp)

#### Admin Log Channel

Forwards admin actions and automated punishments to a Telegram log channel.

![Admin Log Channel](website/public/screens/admin-log.webp)

#### Bot Reply Language

Per-group bot reply language (/setlang) for moderation and system messages.

![Bot Reply Language](website/public/screens/language.webp)

#### Bot-to-Bot Commands

Let other bots use this bot's group commands with an admin review gate.

![Bot-to-Bot Commands](website/public/screens/bot2bot.webp)

</details>

<details>
<summary>Member Mini Apps (12)</summary>

#### Chat standings

Compare social ratings over a chosen period.

![Chat standings](website/public/screens/app-standings.webp)

#### Product detail

Inspect an item and add it to the cart.

![Product detail](website/public/screens/app-product.webp)

#### Shopping cart

Check quantities and the total before starting Stars checkout.

![Shopping cart](website/public/screens/app-cart.webp)

#### Member profile

See personal standing, social rating and unlocked achievements in one place.

![Member profile](website/public/screens/app-profile.webp)

#### Achievement cabinet

Browse milestones, unlock conditions and progress toward the next award.

![Achievement cabinet](website/public/screens/app-achievements.webp)

#### Points leaderboard

See how members rank by points and find your own position.

![Points leaderboard](website/public/screens/app-leaderboard.webp)

#### Field shop

Browse the catalog, open a product and build a cart for Telegram Stars checkout.

![Field shop](website/public/screens/app-ecommerce.webp)

#### Loyalty club

Check your points balance, claim a daily check-in and share your referral link.

![Loyalty club](website/public/screens/app-loyalty.webp)

#### Workshop registration

Collect structured answers and review submissions in the Studio.

![Workshop registration](website/public/screens/app-forms.webp)

#### Daily prize wheel

Spin for a weighted reward and see the available prizes.

![Daily prize wheel](website/public/screens/app-spin.webp)

#### Member help desk

Send a message from Telegram to the operator’s support inbox.

![Member help desk](website/public/screens/app-support.webp)

#### Reading room

Open an embedded website from a branded Telegram Mini App.

![Reading room](website/public/screens/app-webview.webp)

</details>
<!-- studio-gallery:end -->
