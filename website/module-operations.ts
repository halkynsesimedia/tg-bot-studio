import type { ModuleGuide } from './module-guides';

export const operationGuides = {
  captcha: {
    prerequisites:
      'Connect a group and make the bot an administrator with Restrict Members. Join-request verification also needs an invite right and a join-request invite link.',
    setup: [
      'Enable Captcha for the chat and choose button, math or private math. Set a timeout, failure behavior and the text for successful verification.',
      'Enable join-request integration if the group admits people through approval links.',
      'Test with a member account by joining the group or by sending a request, depending on which flow you configured.',
    ],
    operation: [
      'Members can be muted until verification finishes. Private math can fall back to a group button when Telegram cannot deliver the private challenge.',
      'Welcome messages and Captcha prompts are separate. AntiRaid can apply additional restrictions during a join surge.',
    ],
    example:
      'Use a button challenge for regular invitations and test private verification through a join-request link.',
    troubleshooting: [
      'If the member remains muted, confirm the bot has Restrict Members and the challenge was completed within the configured time.',
      'If join requests are ignored, check the invite link, bot permissions and the join-request toggle for the same chat.',
    ],
    related: ['antiraid', 'welcome', 'group-moderation'],
  },
  moderation: {
    prerequisites:
      'Enable the module for the chat. Give the bot Delete Messages rights, and Restrict Members if selected actions warn, mute or ban.',
    setup: [
      'Add plain entries or slash-delimited regular expressions to the blocklist. Configure link handling and whether a matched message is deleted.',
      'Set the flood limit and per-member time window. Choose how blocklist and flood events should be handled and when repeated violations escalate.',
      'Use a normal member account to check a matching message and an ordinary one. Use the blocked-user list to review or lift restrictions.',
    ],
    operation: [
      'Flood tracking is scoped to each member and group. Approvals and admin status exempt senders from automated checks.',
      'Locks act earlier in the message pipeline. Warning actions share the Group Moderation warnings ledger, and Admin Log can collect moderation events.',
    ],
    example:
      'Block a recurring spam phrase and warn when a member floods the chat with repeated messages.',
    troubleshooting: [
      'If the rule appears ineffective, test with a non-admin, non-approved member. Confirm the bot can see and delete group messages.',
      'If an expected blocklist event is absent, check whether Locks handled the message first or the regex is too narrow.',
    ],
    related: ['locks', 'group-moderation', 'admin-log', 'captcha'],
  },
  'group-moderation': {
    prerequisites:
      'Connect the group. The operator needs Telegram rights for the requested action, and the bot needs the applicable restriction or deletion permissions.',
    setup: [
      'Enable the module in the group workspace. Configure warning count, expiry, penalty mode, silent actions and admin-error feedback.',
      'Use a reply to a test member’s message to exercise /warn or /mute. Review warnings with /warns before enabling automatic escalation.',
      'Connect Admin Log when moderators need a channel record of actions.',
    ],
    operation: [
      'Use /ban, /mute, /kick and their timed, silent or delete variants where supported. /unban and /unmute lift restrictions. /purge and its variants remove a range of messages subject to Telegram’s age limit.',
      'Use /rmwarn or /resetwarn to clear warnings and /approve, /unapprove, /approval or /approved to manage exemptions. /setwarnlimit, /setwarnmode and /warntime control the warning policy in Telegram.',
    ],
    example:
      'Warn a member in a sandbox group, clear that warning and check both actions in the log channel.',
    troubleshooting: [
      'If Telegram rejects an action, check rights for both the issuing admin and the bot. Studio access alone does not grant Telegram admin permissions.',
      'Telegram generally limits deletions to messages less than 48 hours old. Persistent warnings may have been added by the automatic moderation modules.',
    ],
    related: ['moderation', 'locks', 'group-tools', 'admin-log'],
  },
  'group-tools': {
    prerequisites:
      'Enable the feature in the group and give the bot Telegram rights for the commands you intend to use.',
    setup: [
      'Configure reports and how the group handles posts or pins from linked channels.',
      'Use /id, /info and /adminlist to check identities and role visibility. Test /pin on an expendable message.',
      'Use /disableable to inspect eligible commands and /disable or /enable to adjust availability for members.',
    ],
    operation: [
      'Pin tools include /pin, /permapin, /unpin and /unpinall. Administrative helpers include /promote, /demote and /echo. /report or @admin can notify the administrative team when reporting is enabled.',
      'Reports skip administrators and bot senders. Pinning, changing settings and altering administrators require the relevant Telegram permissions.',
    ],
    example:
      'Pin the event agenda, let members report off-topic posts and disable the public /id command for this group.',
    troubleshooting: [
      'If a report fails, test from a regular member account against another regular member and verify reports are enabled.',
      'Check available rights when the command is visible but the Telegram action fails.',
    ],
    related: ['group-moderation', 'topics', 'admin-log'],
  },
  locks: {
    prerequisites:
      'Enable Chat Locks in the group. Give the bot rights to delete messages and, for penalties, to restrict members.',
    setup: [
      'Choose locked content types, such as GIFs, polls, links, forwards, albums or specific scripts.',
      'Add allowed sources where appropriate. Enable lock warnings if violations should enter the group warnings ledger.',
      'Use /lock with the desired types in Telegram for command-based setup. Check with a regular member and a legitimate allowed message.',
    ],
    operation: [
      'Locks can apply per content type. The allowlist can exempt domains, sticker packs, sources and commands.',
      'Locks run before blocklists. Administrators, approved users, bot senders and service messages are exempt. Penalties can be configured separately for individual locks.',
    ],
    example: 'Lock polls and links in a discussion group while allowing the handbook’s domain.',
    troubleshooting: [
      'If a violation appears to pass, check the sender’s exemptions and the actual content type. Media albums can be matched independently of their contained formats.',
      'If violations are deleted but warnings are absent, check the warning setting and any action configured for that content type.',
    ],
    related: ['moderation', 'group-moderation', 'admin-log'],
  },
  antiraid: {
    prerequisites:
      'Enable AntiRaid in a connected group and give the bot Restrict Members. Use a test group when tuning thresholds.',
    setup: [
      'Set how long raid mode stays active and how long its actions affect new joiners.',
      'Set the number of joins per minute that should automatically activate raid mode, or leave automatic activation off.',
      'Use /antiraid on or /antiraid off when handling a live incident. /raidtime, /raidactiontime and /autoantiraid adjust the policy.',
    ],
    operation: [
      'During an active raid, new human joiners can be temporarily banned. Other bots are exempt.',
      'An active raid window is held in memory and clears on restart. Saved automatic thresholds can trigger a new window. Captcha handles individual verification separately.',
    ],
    example:
      'Configure a short response window for sudden mass joins, then use Captcha for ordinary admission.',
    troubleshooting: [
      'If the mode does not activate, check the configured join threshold, bot administrator rights and chat activation.',
      'If a reboot ended a live raid window, re-arm it for the affected chat or let the saved threshold activate it when reached again.',
    ],
    related: ['captcha', 'group-moderation', 'admin-log'],
  },
  cleaning: {
    prerequisites:
      'Connect the group and give the bot Delete Messages rights for user commands and service notices.',
    setup: [
      'Choose which classes of bot commands to remove after execution.',
      'Select which service notices to clean, such as joins, leaves, pins or group title and photo changes.',
      'Enable cleanup of the bot’s own messages if they should expire. Test each rule with a command or service event.',
    ],
    operation: [
      'Command deletion is delayed so the command can finish first. Service cleanup matches the selected notice types.',
      'The bot-message option schedules the bot’s own group replies for deletion. Check the group’s expectations before enabling it for replies users need to keep.',
    ],
    example:
      'Remove join and leave service messages and clear recognized commands while leaving the associated rules and welcome responses visible.',
    troubleshooting: [
      'If commands stay visible, make sure the command belongs to this bot and its class was selected.',
      'If deletion fails, check the bot’s Telegram permissions and whether the message is still inside Telegram’s deletion window.',
    ],
    related: ['welcome', 'group-tools', 'group-moderation'],
  },
  topics: {
    prerequisites:
      'Use a forum-enabled supergroup. Give the bot and issuing administrators the appropriate Manage Topics permission.',
    setup: [
      'Activate the feature for the forum from its chat workspace.',
      'Use /newtopic to create a topic. From the relevant thread, use /renametopic or /closetopic, and /reopentopic when needed.',
      'Use /setactiontopic to set the topic used for bot output that follows this routing.',
    ],
    operation: [
      'Topic commands act on the relevant Telegram thread. /deletetopic permanently removes the topic and its messages.',
      'The Support Desk uses forum topics for its own conversation mapping. Keep those staff threads separate from general forum administration.',
    ],
    example:
      'Create a workshop Q&A topic, route eligible bot action messages there and close it after the event.',
    troubleshooting: [
      'If a command cannot find its topic, run it inside the forum thread it should affect.',
      'Check that Topics are enabled in Telegram and the bot still has Manage Topics.',
    ],
    related: ['connections', 'support', 'group-tools'],
  },
  federation: {
    prerequisites:
      'Use participating groups owned by administrators who can join a federation, with each bot online and able to restrict members.',
    setup: [
      'Create a federation with /newfed in private chat with the bot. Use the federation ID to join groups with /joinfed as the group owner.',
      'Configure federation admins, notifications and whether bans require a reason.',
      'Manage bans in the Studio federation interface or use /fban in Telegram. Check a second participating group to confirm enforcement.',
    ],
    operation: [
      'Federations share ban state across participating groups, including groups managed by different bots in the same Studio. Bans can be imported using the federation manager.',
      'Federated enforcement runs before local locks and blocklists. A bot that was offline can enforce the ban when it encounters the member. Leaving a federation does not automatically reverse past Telegram bans.',
    ],
    example:
      'Connect two community groups to the same federation and review the shared ban list from Studio.',
    troubleshooting: [
      'Check the federation ID, group membership in the federation, administrator rights and the bot’s Restrict Members privilege.',
      'If someone remains banned after a group leaves, review and lift the original restriction where appropriate.',
    ],
    related: ['group-moderation', 'moderation', 'admin-log'],
  },
  language: {
    prerequisites:
      'Enable the feature in the group whose built-in bot replies you want to localize.',
    setup: [
      'Select the group and choose a reply language in its settings.',
      'Alternatively use /setlang from the group as an authorized operator.',
      'Run a command that prints a built-in reply and check the resulting language.',
    ],
    operation: [
      'The selected locale applies to built-in group replies, including moderation and verification feedback. The Studio interface language has its own setting.',
      'Welcome text, rules and other authored content stay in the language in which they were written. Private replies use the default behavior.',
    ],
    example:
      'Set Workshop Commons to Turkish and continue using a separately authored bilingual welcome message.',
    troubleshooting: [
      'If a line remains in another language, check whether it is a custom template or a built-in message.',
      'Confirm you changed the active chat and wait for the settings cache to refresh before retrying.',
    ],
    related: ['rules', 'welcome', 'group-moderation'],
  },
  'admin-log': {
    prerequisites:
      'Create a Telegram channel and let the bot post as its administrator. Activate Admin Log for the source group.',
    setup: [
      'Select the destination channel in Studio or bind it with /setlog from the source group as its owner.',
      'Choose which event categories to publish, including admin actions, automated actions, settings and reports.',
      'Trigger a reversible test action and confirm the entry reaches the channel.',
    ],
    operation: [
      'Several groups can log to one channel with per-group category filters. Events come from the enabled moderation, lock, reporting and settings features.',
      'The channel acts as the audit destination. Telegram delivery depends on the bot’s channel rights and service availability.',
    ],
    example:
      'Send reports and moderator actions from two workshop groups to one private staff-only channel.',
    troubleshooting: [
      'If a category is missing, check its filter and confirm the source feature produced the event.',
      'If all logs stop, verify the destination is still a channel and the bot still has posting rights there.',
    ],
    related: ['group-moderation', 'moderation', 'locks', 'group-tools'],
  },
  webhooks: {
    prerequisites:
      'Use an HTTPS receiver for outgoing events. For incoming hooks, use a system that can sign raw JSON and a connected chat the bot can send to.',
    setup: [
      'In Outgoing, add the receiver URL, an optional event filter and a signing key of 32–200 characters. Leave the key blank to generate it. Copy it once at creation or rotation. Select events such as order_paid or form_submitted when the receiver should only see those events.',
      'Verify X-Studio-Signature at the receiver with the raw request body and shared secret. Trigger a real event and inspect the delivery log.',
      'In Inbound, choose the target chat and template. Save the generated secret, then POST JSON to the hook URL with X-Webhook-Signature computed as hexadecimal HMAC-SHA256 over the exact body bytes.',
    ],
    operation: [
      'A blank outgoing event list subscribes to all events. Persist X-Studio-Event-Id (the eventId in the signed body) at the receiver and apply each event once. Acknowledge with a 2xx response. Network timeouts, HTTP 408, 429 and 5xx responses retry with backoff, up to eight attempts. Failed deliveries can be retried manually with the same ID.',
      'Inbound calls authenticate with the hook secret and use payload values to render a message template. Keep the hook secret in the sending system.',
    ],
    example:
      'Send form_submitted to an automation tool and post a signed deployment status from a monitoring tool to the staff channel.',
    troubleshooting: [
      'For signature errors, check the header name, secret and raw body bytes before any JSON parsing or reformatting.',
      'For failed outgoing delivery, check endpoint reachability, status and timeout in Delivery log. Rotate short or missing keys before retrying. A replay uses the current key. If the hook succeeds but the Telegram post fails, check destination and posting rights.',
    ],
    related: ['connections', 'mini-apps', 'support'],
    extraScreens: ['inbound-hooks', 'delivery-log'],
  },
  bot2bot: {
    prerequisites:
      'Enable the module in the relevant group. Allow the bots to communicate in Telegram’s bot settings. Both bots need the applicable Telegram administrator permissions for privileged actions.',
    setup: [
      'Choose Off, Admin or All for bot-issued commands. Start with Admin and keep review enabled for actions that should require human confirmation.',
      'Issue a benign command from the automation bot and check that the Studio bot receives it. Review a queued action using its Approve or Deny button.',
      'Use /bot2bot and /bot2botskipreview if you manage those settings in Telegram.',
    ],
    operation: [
      'The module gates bot-issued group commands routed to Group Moderation and Group Tools. Existing action permission checks still apply.',
      'Pending reviews live in memory. Enable Skip review for deployments that intentionally allow immediate execution by trusted automation.',
    ],
    example:
      'Let a staff automation bot submit a group action, then have a Telegram administrator review it.',
    troubleshooting: [
      'If an automation command is ignored, check whether Telegram delivered it and whether the sending bot qualifies under the configured mode.',
      'If approval buttons do nothing after a restart, submit a fresh action and confirm the reviewer’s admin rights.',
    ],
    related: ['group-moderation', 'group-tools', 'admin-log'],
  },
} satisfies Record<string, ModuleGuide>;
