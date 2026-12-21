export interface ModuleGuide {
  prerequisites: string;
  setup: string[];
  operation: string[];
  example: string;
  troubleshooting: string[];
  related: string[];
  extraScreens?: string[];
}

export const moduleGuides = {
  autoresponder: {
    prerequisites:
      'Register a running bot. For rules in groups, make sure the bot can receive the messages the rule should match.',
    setup: [
      'Enable Commands & Auto-Responder and choose the Quick Reply editor for a simple rule or open the rules list for advanced options.',
      'Enter a command such as /guide, a keyword, or the list of aliases you want to match. Set the match mode and choose private chats, groups, or both. Optionally restrict the rule to a connected chat.',
      'Add the reply text and optional media or buttons. Save and run the trigger in the simulator on the same chat surface.',
    ],
    operation: [
      'Use exact or literal matching for narrow triggers and broader keyword matching for phrases. Use the reply and cleanup options when an answer should be threaded or replace the previous one.',
      'Start Menu takes precedence for its /start response. When a keyword rule answers, the AI Assistant skips that message.',
    ],
    example:
      'Trigger /guide in a private chat and reply with workshop instructions plus a button to the handbook.',
    troubleshooting: [
      'If a rule appears inactive, check whether it is saved and enabled, whether its match mode fits the message and whether its scope matches the simulated or live chat.',
      'When /start opens a menu, edit the Start Menu greeting or choose a different command for the rule.',
    ],
    related: ['start-menu', 'ai-assistant', 'media-library', 'flows'],
    extraScreens: ['quick-reply'],
  },
  broadcast: {
    prerequisites:
      'Use a running bot with an audience that has already started or interacted with it in private chat. Audience segments use language and recent activity.',
    setup: [
      'Compose the announcement. Add optional media, inline buttons and personalization placeholders.',
      'Choose the audience. For an A/B experiment, enter two or three variants and configure the test split.',
      'Open Review announcement to inspect the audience and message. Confirm delivery after reviewing the recipient count.',
    ],
    operation: [
      'The review freezes the intended recipients. Watch queue state, successes and failures in history. Interrupted sends expose resume controls, and uncertain submissions can be checked using the delivery receipt.',
      'For an experiment, compare variants in history and choose a winner for the remaining audience. Tracked buttons need a public Studio URL for redirects.',
    ],
    example:
      'Send a workshop reminder to recently active subscribers in English. Use two variants with different registration buttons, then review their click counts.',
    troubleshooting: [
      'A zero audience can mean no subscribers match the filters. Compare language and last activity in Audience CRM.',
      'If the request loses its connection after confirmation, check delivery before submitting again. Use Channel Post Scheduler for group and channel posts.',
    ],
    related: ['crm', 'scheduler', 'media-library', 'mini-apps'],
    extraScreens: ['broadcast-review'],
  },
  support: {
    prerequisites:
      'Connect a private staff group. Forum mode needs Manage Topics. For direct replies every group member is trusted to answer and use support commands.',
    setup: [
      'For group replies enable Reply in the staff group and choose English or Turkish. Reply directly to a card or attachment. Unrelated conversations stay private. Deleting a ticket removes its reply mapping.',
      'For the default forum mode enable Support Desk and select the staff forum. Configure the receipt text and its per-user throttle.',
      'Send the bot a private message as a member. Confirm a thread appears in Studio and a topic appears in the staff forum.',
      'Reply from the Studio conversation or from the corresponding Telegram topic and confirm arrival in the member’s private chat.',
    ],
    operation: [
      'The inbox groups exchanges by member. Review AI handoffs in the escalation queue and use the optional AI Copilot to draft a reply before sending it.',
      'In a support topic, /info identifies the sender. Staff can use /ban to block that user from contacting this bot and /unban to lift the block. For a group ban, use Group Moderation Commands in the group. With Support enabled, matching autoresponder rules can still answer incoming messages and the general private AI flow yields to Support.',
    ],
    example:
      'Open a topic for a member asking about an order. Read the member’s thread, draft a response and send it once the order is verified.',
    troubleshooting: [
      'If topics fail to appear, confirm the selected chat is a forum supergroup and the bot has Manage Topics permission.',
      'If a reply has an uncertain delivery state, check its receipt before retrying. The receipt throttle changes automatic acknowledgments.',
    ],
    related: ['ai-assistant', 'topics', 'autoresponder', 'mini-apps'],
  },
  'start-menu': {
    prerequisites:
      'For private contact navigation set the button text, instructions and back label. Enable Support separately. Link icons are optional. Register a bot with a public Telegram username. Use a public HTTPS Studio URL if you want click tracking.',
    setup: [
      'Enable the module and write the greeting. Choose a flat list or categorized layout, set the number of buttons per row and decide whether /menu should reopen it.',
      'Add entries for web links, Telegram groups, channels or a shared chat folder. For a folder, use its t.me/addlist link.',
      'Set the order of entries, enable tracking if needed, and send /start to the bot from a private chat.',
    ],
    operation: [
      'Only active entries appear. The button position follows the configured order. Tracking routes supported links through Studio and increments the item count.',
      'Start Menu supplies the /start response when enabled. A Drip campaign can still enroll the member on the same command.',
    ],
    example:
      'Show “Announcements”, “Workshop Commons” and “Handbook” with a greeting that includes {first_name}.',
    troubleshooting: [
      'Check that entries are active and URLs are valid. Send a fresh command after saving to see changes.',
      'If click counts stay at zero, verify the public base URL can be reached from the same device that opens the Telegram link.',
    ],
    related: ['autoresponder', 'drip', 'connections'],
    extraScreens: ['menu-editor'],
  },
  flows: {
    prerequisites:
      'Enable Visual Flow Builder for a running bot. Triggers start conversations in private chat.',
    setup: [
      'Create a flow and choose a command, keyword or /start trigger. Open the canvas and connect the start node to its first step.',
      'Connect message, input, condition, delay, set-tag or end nodes. Give input steps a variable name and connect each condition outcome. Add optional media and buttons to messages.',
      'Save and activate the flow on a test bot, then send its trigger in a private simulator chat. Try every branch, including inputs that take the alternative path.',
    ],
    operation: [
      'Buttons linked to a node advance the conversation. Buttons with URLs open their destination. Delay nodes wait for the scheduler, and tag nodes can organize the person in Audience CRM.',
      'Conversation sessions persist per user. Edits to an active graph reset sessions so subsequent conversations use the updated graph.',
    ],
    example:
      'Use /register to ask for a workshop topic, branch on the answer, tag the member and send the relevant signup link.',
    troubleshooting: [
      'If the flow does not begin, verify it is active, run the exact trigger in private chat and check for another feature using the same command.',
      'For a stalled branch, check that the node has an outgoing connection and the condition reads a variable already captured by an input step.',
    ],
    related: ['autoresponder', 'crm', 'drip', 'media-library'],
    extraScreens: ['flow-canvas', 'simulator'],
  },
  scheduler: {
    prerequisites:
      'Connect each destination. Give the bot permission to publish in the target channel or to send the selected message type in a group.',
    setup: [
      'Open Channel Post Scheduler → Schedule post. Select active groups and channels together, or select just one channel. For a pending channel use Approve and select. Approve groups in Chat Connections.',
      'Use Select all for every active group and channel connected to this bot. Select all groups includes supergroups. Select all channels selects channels only. Each shortcut replaces the current selection. Pending and disabled chats are excluded. Review the count and remove exceptions before saving.',
      'For a missing channel, enter its @username or private numeric ID under Connect a channel. Approve and select verifies the channel and the running bot’s posting rights, then saves its numeric ID. The connection stays approved even if you close the draft.',
      'Write the message and use Add files or buttons if needed. Choose a future time on your device, verify the displayed time zone and save. For a new post you can also confirm Send now to queue it immediately.',
    ],
    operation: [
      'Studio stores UTC times and checks due posts every 30 seconds for running bots. All targets get the same scheduled time. Delivery runs in sequence, so messages may arrive at different times. One card shows the total, group and channel counts and delivery progress. Expand Delivery details to check each chat or edit one pending copy. Use Refresh to load current results.',
      'Edit all opens the first pending copy. Add or remove destinations, change the text or time and use the attachment and button controls to replace or remove them. Saving changes only the fields you changed on the selected pending copies. New chats inherit the displayed post. Removing a pending chat drops its copy. A chat already processed cannot be added again to the same plan.',
      'Cancel all stops queued posts and scheduled follow-ups. Telegram keeps accepted files and messages. A delivery already in progress may finish. If a status changes while editing, refresh and reopen the plan.',
      'Retry failed requeues confirmed failures only. It skips completed, in-flight, cancelled and uncertain deliveries. If the files arrived, only the rejected follow-up message is retried. Inspect uncertain results in Telegram before resolving them individually.',
      'Posts created before v1.0.13 have no shared identifier. Select one older pending post per chat and choose Group selected. Review the count before confirming. Grouping preserves each message and time. Matching text and times alone never cause automatic grouping.',
      'The bot’s watermark is appended to text and captions. The minute offset changes {date} and {time} at dispatch. The dashboard date picker uses the device’s local time zone.',
      'For uploaded albums with buttons or uploaded captions over 1,024 characters, the text goes in a separate message. If that follow-up is rate limited, Studio can retry it up to three times without sending the files again.',
    ],
    example:
      'Schedule a poster in two channels and one group. Edit just the group to add a local note. Change the time with Edit all. The note stays in the group copy.',
    troubleshooting: [
      'If Studio rejects a time, choose a future time or use Send now. Recheck the displayed timezone when comparing it to Telegram.',
      'Check the destination, connection and posting rights. After a timeout, inspect Telegram before retrying. For an uncertain follow-up choose Mark message delivered if present, or Retry message only if missing. Check uncertain file uploads manually.',
    ],
    related: ['connections', 'broadcast', 'media-library', 'message-score'],
    extraScreens: ['schedule-editor'],
  },
  drip: {
    prerequisites: 'Use a running bot and subscribers who can receive its private messages.',
    setup: [
      'Create a message series and add steps with delays in minutes and the message text for each step. Use the visual editor or its JSON editor.',
      'Enable automatic enrollment on /start or add recipients from the campaign view.',
      'Start the bot with a test member and confirm each step arrives in the intended order.',
    ],
    operation: [
      'Each delay is relative to the previous step. The first step is relative to enrollment. Messages can use personalization placeholders.',
      'A started campaign can coexist with Start Menu. The scheduler advances enrollments while Studio runs. Users who blocked the bot are dropped after a delivery failure.',
    ],
    example:
      'Send a welcome at enrollment, the handbook 60 minutes later and an invitation one day after the handbook.',
    troubleshooting: [
      'If nothing arrives, check that the campaign is active, the member is enrolled and the full step delay has elapsed.',
      'A cloned bot carries campaign definitions. Enroll recipients separately on the new bot.',
    ],
    related: ['start-menu', 'crm', 'flows', 'broadcast'],
    extraScreens: ['drip-editor'],
  },
  business: {
    prerequisites:
      'Use a Telegram account with Business features and a bot connected through that account’s Business settings. Allow the bot to reply in the conversations it should handle.',
    setup: [
      'Connect the bot in Telegram Business and confirm that the Business connection is active.',
      'Enter the Business connection ID in Studio and configure a text auto-reply.',
      'Enable Business Secretary and test with a message to the connected Business account from another user.',
    ],
    operation: [
      'Replies use the connected account’s Business conversation. The connection ID identifies the Business account whose updates this module should process.',
      'The editor configures one text reply. Business routing is separate from the bot’s regular private inbox and its Support Desk.',
    ],
    example:
      'Acknowledge new inquiries to the workshop’s Business account with opening hours and an expected reply time.',
    troubleshooting: [
      'Check that Telegram still allows the bot to reply there. This Studio release listens for ordinary message updates carrying a Business connection ID. A separate business_message update does not reach that handler.',
      'If several Business accounts use the same bot, verify the configured ID matches the account you are testing.',
    ],
    related: ['support', 'autoresponder'],
  },
  'ai-assistant': {
    prerequisites:
      'Use a running bot and a compatible AI provider. Enable group capabilities only for chats where the bot can receive member messages and the feature is intended to run.',
    setup: [
      'Choose a provider, enter its API key and model identifier, and set the base URL for a compatible service when needed. Test the connection before enabling responses.',
      'Set the system prompt, token and history limits. Add knowledge documents, choose the embedding model and decide whether responses should show their sources.',
      'Choose target chats for group replies. Select all groups replaces the list with active groups and supergroups. Remove exceptions before saving. Enable mentions, channel comments, spontaneous replies, context or member memory individually, and configure the request limit and its time window.',
    ],
    operation: [
      'Private replies can use recent conversation, subscriber points, order context and knowledge. Matching autoresponders take precedence for their messages. Smart handoff routes conversations to the support queue.',
      'Group knowledge can be tagged with group:<numeric-chat-id>. Optional model overrides cover chat, vision, transcription, fact retrieval, member profiles, drawings, code and games. A voice model needs a provider with a compatible transcription endpoint.',
      'Control generated files and games separately. Published games use a separate HTTPS AI_GAME_ORIGIN that serves /api/ai-games/ without Studio cookies.',
    ],
    example:
      'Add an English workshop handbook, test a private question, then tag a group-specific document and verify a mention in one selected group.',
    troubleshooting: [
      'Provider errors usually come from an incorrect model identifier, endpoint, key or quota. Check a test request with the same settings.',
      'For a missing group reply, check target chats, visibility, mention or spontaneous settings and the rate window. Inspect the group usage table for errors.',
      'If a game launch fails, check the separate origin and the route mapping. Retain the game and conversation directories when restoring the Studio volume.',
    ],
    related: ['ai-member-profiles', 'support', 'autoresponder', 'inline-mode', 'connections'],
  },
  'inline-mode': {
    prerequisites:
      'Enable /setinline for the bot in @BotFather. For generated answers, configure and enable AI Assistant first.',
    setup: [
      'Enable Inline Mode Answers and add a quick answer with a title, optional description and the text Telegram should post.',
      'Set the cache lifetime. Enable AI answers if unmatched queries should use the configured provider.',
      'Type @yourbot followed by a search term in a Telegram message box, then select the intended result.',
    ],
    operation: [
      'The result picker shows saved answers that match the query. Selecting one posts the configured content into the current conversation.',
      'An optional AI result can answer a query without a saved match. Cached results can remain visible after configuration changes.',
    ],
    example:
      'Save “Workshop dates” as a quick answer. Search @atlas_workshop_bot dates from a group and insert the result.',
    troubleshooting: [
      'If Telegram shows no inline result surface, confirm /setinline for the same bot username.',
      'If a saved edit looks stale, retry after the cache lifetime or shorten it during testing. Check the AI provider separately if only generated answers fail.',
    ],
    related: ['ai-assistant', 'autoresponder'],
  },
} satisfies Record<string, ModuleGuide>;
