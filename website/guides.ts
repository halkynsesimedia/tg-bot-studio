export const guides = [
  {
    id: 'start',
    title: 'Start a Studio',
    intro:
      'Run a local workspace and check your first bot reply. For a hosted instance, follow Deploy & maintain.',
    sections: [
      {
        title: 'Run the application locally',
        text: 'Use Bun 1.5.0 and a Node.js runtime for the package tools. From a fresh checkout, copy the template and choose independent ADMIN_MASTER_KEY and JWT_SECRET values. Keep .env private. Apply migrations before starting the development servers.',
        code: 'git clone https://github.com/sametcn99/tg-bot-studio.git\ncd tg-bot-studio\nbun install --frozen-lockfile\ncp .env.example .env\n# Set ADMIN_MASTER_KEY and JWT_SECRET in .env\nbun run prisma:deploy\nbun run dev',
      },
      {
        title: 'Check the services',
        text: 'Open http://localhost:5173 for the dashboard. The API listens on port 3000 by default and the Mini App development server uses 5174. Check /api/health on the API if sign-in cannot connect. For an existing database, sign in with the saved master key. Change it in Security & Sessions.',
        screen: 'login',
      },
      {
        title: 'Connect your first bot',
        text: 'Create a test bot with /newbot in BotFather. Choose Add Bot, enter a display name and validate the token. Save, open the bot card and check its status and diagnostics. Run only one polling instance per token.',
        screen: 'fleet',
      },
      {
        title: 'Save and test a first reply',
        text: 'In Commands & Auto-Responder, choose Quick reply. Enter a unique phrase such as workshop hours and write a reply. Save and test here saves a real rule and enables the module if needed. The test message stays in the simulator. Send the same trigger to the bot privately in Telegram to check live delivery.',
        screen: 'quick-reply',
        modules: ['autoresponder', 'start-menu'],
      },
    ],
  },
  {
    id: 'workspace',
    title: 'Customize the workspace',
    intro: 'Choose shortcuts for the current bot or chat and find the controls that apply to it.',
    sections: [
      {
        title: 'Pin and remove shortcuts',
        text: 'All Bots, Overview and Modules stay in the selected bot’s workspace. Expand the sidebar, open a category or search for a feature, then select the pin beside its name. Clear the search to see your shortcuts. Select the filled pin again to remove one. The module keeps its settings and active state.',
        screen: 'dashboard',
      },
      {
        title: 'Switch bots and chats',
        text: 'Each bot starts without optional shortcuts. A selected chat has its own pins for its active modules. The browser remembers the order locally, including across reloads and open tabs. Another browser or device starts with its own list. On mobile, open the navigation drawer. Expand the compact desktop sidebar to change pins.',
        screen: 'chat',
      },
      {
        title: 'Find instructions where you work',
        text: 'Choose How to use below a feature title or Usage guide on its catalog card. The same dialog opens with an example and a check you can run. Switch tabs for setup, field descriptions where available, copyable variables and troubleshooting. Press Escape or use the close button to return to the editor. On a group page check the name on the save button to avoid changing the wrong chat.',
        screen: 'module-help',
      },
      {
        title: 'Review notifications across bots',
        text: 'Open the amber bell in the sidebar or mobile menu. The count refreshes every ten seconds while the panel is visible. Opening the notification inbox marks all current alerts as read for this session, including older pages. Other sessions keep their own unread counts. Filter by bot or category, or select a row to open the source. Refresh to see new arrivals. Reading an alert never approves a chat, answers a message or releases a payment. Check unfamiliar sign-ins and bot removals under Security & Sessions. Group alerts include automatic raid protection and night mode failures. System alerts include bot health, failed webhooks, new Studio releases and failed nightly backups. The last two open the release list and backup guide in a new tab.',
        screen: 'notifications',
      },
      {
        title: 'Enable Web Push on this device',
        text: 'Set APP_URL to the public HTTPS origin or configure WEB_PUSH_SUBJECT with an administrator mailto URI. Back up the versioned keys in STUDIO_KEYS_DIR separately from the database. Open Notifications → My devices on HTTPS and grant permission when prompted. On iOS or iPadOS 16.4 or later add Studio to the Home Screen and launch it there. Send a test and check that the device receives it with the tab closed. Use a trusted device because lock screens may display support messages. The optional setting keeps delivery active after the seven-day session expires. Signing out, revoking access or removing the device stops future sends. Opening a notification still requires sign-in.',
        screen: 'notifications',
      },
      {
        title: 'Connect a private Telegram destination',
        text: 'Set APP_URL to the public HTTPS panel origin. Add the sending bot to an independent private channel, group or forum. Grant posting rights and approve the connection for a managed bot. In Telegram destinations choose a default operator bot or an active Studio bot. Pick the sender, chat and optional numeric topic ID. Verify, connect, select source bots and activate. Verification checks the chat and permissions. Send a test to check the topic. Public chats, direct messages and linked discussions are excluded. Changing the default pauses affected destinations for verification. Check existing health targets in the same tab. After activation the main topic uses your new rules. Removing it restores any previous health settings.',
        screen: 'notifications',
      },
      {
        title: 'Choose events and review delivery',
        text: 'Each destination starts with 18 of 36 events. An empty bot selection includes all bots and Studio events. Configure quiet hours by weekday and time zone. Selected exceptions go through immediately. An optional summary replaces individual muted alerts. Check its next scheduled time before saving. Delivery history shows pending jobs, the oldest wait, invalid subscriptions and uncertain results across your targets. Temporary refusals get up to three retries. Accepted means that a push service accepted the request. Check for a copy before resending an unknown result. A new support message prevents an old button from marking it as read.',
        screen: 'notifications',
      },
      {
        title: 'Check access and active sessions',
        text: 'Under Security & Sessions, compare devices and last activity, revoke individual sessions or close other sessions, and inspect recent security events. Save the new key securely before changing the master key.',
        screen: 'security',
      },
    ],
  },
  {
    id: 'operate',
    title: 'Run a community',
    intro: 'Approve a chat, enable its features, then check the result with a regular member.',
    sections: [
      {
        title: 'Approve a group or channel',
        text: 'Add the bot in Telegram. Open Chat Connections → Find my groups and review Awaiting approval. Check the ID before choosing Approve. Refreshing does not approve chats. Automatic approval applies only to new discoveries. Review existing pending or rejected chats individually. Open Telegram tools on an active numeric connection to prepare a post or manage the chat. Review the target and current bot permissions before confirming.',
        screen: 'connections',
        modules: ['connections'],
      },
      {
        title: 'Set up a group',
        text: 'Select the approved group and choose Add module. Open the feature and save its settings for the named group. Night mode changes sending permissions daily. Chat Locks blocks whole content types. Use Moderation for allowed domains or files forwarded from other groups.',
        screen: 'chat-add',
        modules: ['night-mode', 'locks', 'moderation', 'group-moderation', 'group-tools'],
      },
      {
        title: 'Schedule a post',
        text: 'In Channel Post Scheduler choose Schedule post. Pick individual chats or use Select all, Select all groups or Select all channels. Check the selected count and remove any exceptions. You can approve a channel in the editor. Confirm posting rights, check the local time and save. Expand Delivery details on the plan card. Edit all changes pending copies and Cancel all stops remaining deliveries. Retry failed skips successful and uncertain deliveries. Use Send an announcement for a subscriber audience.',
        screen: 'schedule-editor',
        modules: ['scheduler', 'broadcast'],
      },
      {
        title: 'Build an automation',
        text: 'Choose a command, keyword or start trigger in the flow builder. Link message, input and condition steps. Save the flow, activate it for a test bot and try both outcomes in the simulator.',
        screen: 'flow-canvas',
        modules: ['flows', 'drip'],
      },
      {
        title: 'Publish a Mini App',
        text: 'Choose a template and slug, configure its fields and theme, and save. Publish with a public HTTPS Studio URL. Open it from Telegram to check member-specific data, form submissions or checkout.',
        screen: 'mini-studio',
        modules: ['mini-apps', 'webhooks'],
      },
    ],
  },
  {
    id: 'deploy',
    title: 'Deploy & maintain',
    intro:
      'Deploy Studio on your own server or a managed platform, then configure, update and back it up.',
    sections: [],
  },
  {
    id: 'access',
    title: 'Operator access',
    intro: 'Work from a private management bot or connect an authorized machine client.',
    sections: [
      {
        title: 'Launch from Telegram',
        text: 'Set ADMIN_CLIENT_BOT_TOKEN to a dedicated management bot token, ADMIN_CLIENT_USER_IDS to comma-separated numeric user IDs, and APP_URL to the HTTPS Studio URL. Restart the service. From an allowed account, send /start privately to the management bot. Use /bots, /status or /favorites. Remove an ID and restart to revoke access.',
        screen: 'operator',
      },
      {
        title: 'Connect a machine client',
        text: 'Configure only the credentials you need. Use distinct STUDIO_AGENT_READ_TOKEN and STUDIO_AGENT_WRITE_TOKEN values of 32–512 characters. Pass one in X-Studio-Agent-Token over HTTPS. A read credential can use GET /api/bots, GET /api/bots/:id/modules and GET /api/templates. Replace :id with a Studio bot ID.',
      },
      {
        title: 'Understand access errors',
        text: 'Both credentials work only on endpoints marked for agent access. A write credential also allows explicitly marked changes, including scheduler and flow operations. Check the credential on a 401. On a 403 check the endpoint and required scope. Remove the configured credential and restart to revoke it.',
      },
      {
        title: 'Manage group AI data',
        text: 'Enable group replies and choose target groups. In a selected group, send /me to receive the saved profile privately. If needed, start the bot privately first. Sending /forget in the group also clears your AI chat history and game memory for this bot. To remove only one group profile, use the profile editor.',
        modules: ['ai-assistant', 'ai-member-profiles'],
      },
    ],
  },
];
