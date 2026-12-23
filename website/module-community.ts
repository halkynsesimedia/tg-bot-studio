import type { ModuleGuide } from './module-guides';

export const communityGuides = {
  connections: {
    prerequisites:
      'Add the running bot to the group or channel. Grant the rights required by the feature you will use. For private destinations, use the numeric chat ID.',
    setup: [
      'Open Chat Connections → Find my groups. Under Awaiting approval, check the title, type and numeric ID. Choose Approve or Reject. Rejected chats can be reviewed and approved later.',
      'If needed, add a chat manually by numeric ID or public @username. The bot tries to resolve a username to a numeric ID. Use the chat workspace to add features once the connection is active.',
      'Enable the connection and select it in features that send to or listen in a chat.',
    ],
    operation: [
      'Open Telegram tools on an active numeric connection, in its workspace or in settings. Start the bot to load current rights, member count and pinned message ID. Offline preview cannot send or change anything.',
      'Compose messages, albums, polls, quizzes, games, locations or contacts. Use the recent list to reply or enter the message ID and exact quote. A forum or direct messages topic needs its own ID. Review the destination, content and local time. Leave time empty for immediate delivery.',
      'Messages can edit text, captions, media and buttons, react, pin, close polls and update live locations. Rebuild buttons when editing. For bulk copy, forwarding or removal enter up to 100 increasing message IDs. Choose an approved source for copying or forwarding. Telegram can skip missing items. Check returned IDs.',
      'Chat changes the Telegram profile and default permissions. Members lists administrators and recent join requests, accepts member IDs and controls bans, restrictions and administrator rights. Selecting no permissions can mute a member. Refresh before applying changes. Leaving disables the connection and requires adding the bot back.',
      'Invites supports expiry, join approval or size limits. Subscription links charge 1–2500 Stars every 30 days on channels. Replacing the primary link revokes the old one. In forums, deleting a topic removes its messages too.',
      'Refresh for up to 40 recent previews and requests per chat. The running bot caches up to 1000 message snippets and 500 requests across chats in memory. Restarting clears these lists. Privacy settings, outside moderation and deleted messages can make the list incomplete. Enter known IDs manually if needed.',
      'Discovery uses updates received by this bot. Refreshing the list does not approve chats. Automatic approval is off by default and affects only newly discovered chats. Existing pending and rejected entries still require a decision.',
      'Use Scan Accounts when you need optional history import. A scan account is a Telegram user account with access to the group and its history.',
      'A bot can be limited to one active supergroup from Chat Connections. Deactivating or removing a Studio connection does not remove the bot from Telegram.',
    ],
    example:
      'Connect a supergroup for discussions and a channel for announcements. Enable Welcome for the supergroup and select the channel in Scheduler.',
    troubleshooting: [
      'If a chat is missing, verify membership, generate an update or enter its numeric ID. Check posting rights for channels and topic permissions for forums.',
      'If a chat picker hides an entry, confirm it is active and its chat type satisfies the feature’s requirements.',
    ],
    related: ['welcome', 'file-search', 'scheduler', 'support', 'night-mode', 'moderation'],
    extraScreens: [
      'telegram-tools',
      'chat',
      'chat-add',
      'chat-settings',
      'scan-accounts',
      'scan-wizard',
    ],
  },
  welcome: {
    prerequisites:
      'Connect a group or supergroup and let the bot receive membership updates. Give it permission to delete messages if you enable cleanup.',
    setup: [
      'Enable the module for the bot, then add a group entry and turn on the greeting for that chat. The bot switch only changes activation. Save the group form separately to apply edits.',
      'Configure Welcome and Goodbye separately. Choose text, a file or album, a poll or quiz, location, venue, contact, dice, game, widget, or a copied or forwarded channel post. Use the media library to pick files or upload new ones.',
      'Use {mention}, {first_name}, {group_name} and {bot_name} in text or captions. Select plain text, HTML or MarkdownV2, or use rich formatting on a standalone text message. Check the topic ID if you want to route messages to a forum topic.',
      'Choose a keyboard where supported. Albums, games and forwards cannot carry the composer keyboard. Effects and Web App buttons are private-chat features. Save the group and try a join and a departure in a test group.',
    ],
    operation: [
      'Photo and video albums can mix. Audio or document albums must use one type. Stickers, round videos, polls and forwards omit the text field. Check the Stars price before enabling paid media. A live location needs a period of 60 to 86400 seconds.',
      'The bot detects both service messages and membership updates. Replace previous welcomes or delete them after 15 to 3600 seconds. Both options cover every item in a welcome album. Join and leave service messages have separate cleanup switches.',
      'Admins with permission to change group info can send /welcome or /goodbye to post the configured message, append on or off to switch it, or append noformat to inspect its text. /setwelcome and /setgoodbye replace the text and clear incompatible content. /resetwelcome and /resetgoodbye restore the inherited template.',
      'Existing greetings still work. If an old embedded file is shown, replace it through the media library to edit that message. Changing one greeting preserves the other.',
    ],
    example: 'Welcome a member with a quiz about group rules, then send a sticker when they leave.',
    troubleshooting: [
      'Check that the target is a connected group with its own active override. A channel cannot receive group welcome events.',
      'Check bot permissions, file availability and type, formatting, topic ID and access to the source post. Games and widgets need valid resources for the sending bot. Test paid content only where intended.',
      'If cleanup fails, confirm the bot has deletion rights and that the chosen deletion delay is within the supported range.',
    ],
    related: ['connections', 'rules', 'captcha', 'media-library'],
  },
  crm: {
    prerequisites:
      'The bot must be running and receiving member interactions before the audience fills.',
    setup: [
      'Open Audience CRM for the bot. Search by display name, username or Telegram ID, then use tag filters to narrow the list.',
      'Open a member record to edit tags and internal notes. Review language, points and recent activity from the listing.',
      'Choose CSV or JSON to export the current filtered audience.',
    ],
    operation: [
      'Open Telegram tools on a subscriber to compose a private message or schedule one. The user must have started the bot. Use Support for ticket replies.',
      'Subscriber profiles are maintained by bot interactions. The points balance also supports Referrals, Quizzes, Reactions and compatible Mini Apps.',
      'Tags organize the CRM and can be assigned by flows. Broadcast targeting uses its own language and activity filters.',
    ],
    example:
      'Tag interested members “Workshop beta”, record their preferences in Notes and export the tagged list as CSV.',
    troubleshooting: [
      'A member may be missing until Telegram delivers their first bot interaction. If a deleted profile returns, it was recorded again on a subsequent interaction.',
      'When exported totals differ from the unfiltered audience, check active search and tag filters, which are applied to the export.',
    ],
    related: ['broadcast', 'referrals', 'reactions', 'flows'],
    extraScreens: ['member-record'],
  },
  rules: {
    prerequisites:
      'Enable the module for a connected group. Use a bot with a public username for links that open its private chat.',
    setup: [
      'Set the rules in the chat workspace or use /setrules as an authorized administrator. Decide between a public reply and private delivery.',
      'Set the button label for private rules and add {rules} to a welcome template when you want the same link in each greeting.',
      'Run /rules as a member and follow the private button through Telegram if private mode is on.',
    ],
    operation: [
      '/rules displays the current group rules. /resetrules clears them. Administrators can use /privaterules and /setrulesbutton for presentation.',
      'Rules support the same HTML subset as other templates. Each configured group keeps its own text and settings.',
    ],
    example:
      'Add conduct and posting rules for Workshop Commons and place its Rules link in the group greeting.',
    troubleshooting: [
      'If /rules reports that none are set, verify that the saved text belongs to the current chat.',
      'For private delivery, follow the deep link and start the same bot in Telegram. Verify the button points to its current username.',
    ],
    related: ['welcome', 'connections'],
  },
  quizzes: {
    prerequisites:
      'Connect the target group, activate the feature there and allow the bot to send polls.',
    setup: [
      'Open the Quizzes tab and add a question, answer options, one correct option and the point reward.',
      'Save the quiz and use the configured trigger in the target group, normally /quiz.',
      'Answer from a test member account and inspect the result with /scoreboard or in the points interfaces.',
    ],
    operation: [
      'The bot sends a non-anonymous Telegram quiz so answers can be attributed. Correct answers feed the shared points ledger.',
      'The trigger selects a quiz from the bot’s configured questions. Reaction Analytics is a separate tab with its own settings.',
    ],
    example:
      'Ask members about the next workshop topic and award 10 points for the correct answer.',
    troubleshooting: [
      'If no poll appears, check the chat activation, configured command, saved questions and poll permissions.',
      'Check that the selected correct option matches the exact saved order and that the answer is attributable to a member.',
    ],
    related: ['reactions', 'crm', 'referrals'],
  },
  giveaways: {
    prerequisites:
      'Add the bot as an administrator in each required channel so it can verify participation. Register those channels in Chat Connections.',
    setup: [
      'Create a giveaway with a title, prize details and winner count. Select all channels replaces the membership list with every active channel. Remove exceptions before saving. Each remaining channel is required for entry.',
      'Set an end time for the automatic draw or leave it blank for a manual draw. Choose whether to notify winners.',
      'Announce /giveaway and test the Participate button as a member before the deadline.',
    ],
    operation: [
      'The bot verifies required-channel membership before registering an entry. Review participant totals in Studio.',
      'The draw uses a seeded selection from the participant list. Giveaway winners are independent of the points leaderboard.',
    ],
    example:
      'Draw two notebook winners from members of Atlas Bulletin at the close of the workshop.',
    troubleshooting: [
      'If participation fails despite membership, confirm the bot is an administrator in the selected channel.',
      'If the giveaway has no closing time, use the manual draw control. If it has one, allow for the periodic scheduler.',
    ],
    related: ['connections', 'broadcast'],
    extraScreens: ['giveaway-editor'],
  },
  referrals: {
    prerequisites:
      'Use a bot with a public username and known subscribers who can share personal links.',
    setup: [
      'Enable referrals and set the points awarded per successful referral plus the leaderboard size.',
      'Share the pattern t.me/<bot_username>?start=ref_<telegram_user_id> with existing subscribers.',
      'Test with a different member opening the link and starting the bot. Use /top to review standings.',
    ],
    operation: [
      'Attribution happens from the /start payload. The referrer needs to be known to the bot, and duplicate or self-attribution is ignored.',
      'Referral rewards go into the shared points balance visible in CRM and compatible loyalty apps.',
    ],
    example:
      'Award 25 points when a new member starts the bot through another subscriber’s referral link.',
    troubleshooting: [
      'If no points appear, check the link’s bot username, the referrer’s ID and whether the invitee already had a referral attributed.',
      'Referral point awards are not automatically reversed after onboarding.',
    ],
    related: ['crm', 'mini-apps', 'start-menu'],
  },
  'message-score': {
    prerequisites:
      'Connect the source groups. Make the bot an administrator or configure BotFather privacy so the bot can receive member messages. Give it posting rights in each leaderboard destination.',
    setup: [
      'Enable scoring for each source chat. Set the relative weights for messages, replies and media.',
      'Select a period and up to 50 chats. Use Select all, Select all groups or Select all channels and remove exceptions. Compose the leaderboard using a header, row template, footer, medals and parse mode.',
      'Preview each destination, then use Send now or create a one-time, hourly, daily or weekly schedule.',
    ],
    operation: [
      'Edit a schedule to change the destination list, formatting and recurrence together. Delete stops future runs for all its destinations. Run now posts to the full list.',
      'Check Delivery details after a scheduled run. Retry failed recalculates scores for rejected destinations only and keeps the next recurrence. A new run or a saved edit replaces the retry list. Inspect uncertain results manually. For an immediate send, retry from the current page before leaving.',
      'Activity is tallied per day. Member messages, replies and media contribute separately according to their weight. Bots and service messages are excluded.',
      'The leaderboard supports today, seven days, thirty days and all time. Recurring time-of-day schedules use the bot’s timezone. Notification settings apply to the outbound message.',
    ],
    example:
      'Give replies double weight and schedule the seven-day standings to the bulletin channel every Friday evening.',
    troubleshooting: [
      'For an empty leaderboard, check the selected source, the period and the bot’s ability to read member messages.',
      'If the preview works but posting fails, check destination permissions. If the delivery time is off, verify the timezone in bot settings.',
    ],
    related: ['connections', 'scheduler', 'social-rating', 'achievements'],
  },
  reactions: {
    prerequisites:
      'Enable the module for a connected chat and make the bot an administrator where Telegram requires that to deliver reaction updates.',
    setup: [
      'Open Reaction Analytics and enable the feature for the selected chat.',
      'Set points per reaction if visible member reactions should earn points.',
      'Have a test member react with a standard emoji on a fresh post and check the reaction summary.',
    ],
    operation: [
      'Emoji counts summarize observed reaction activity. Identifiable member reactions can contribute to the shared balance.',
      'Anonymous, paid and custom reactions cannot be scored by this module. It begins accumulating when the bot receives the corresponding updates.',
    ],
    example:
      'Measure thumbs-up and celebration reactions on workshop posts and award a point to identifiable reactors.',
    troubleshooting: [
      'Check the bot’s admin status and confirm the chat delivers message_reaction updates. Use standard emoji and a visible member identity for the test.',
      'Old reactions do not populate the dashboard retroactively. Test on a new post.',
    ],
    related: ['quizzes', 'crm', 'social-rating'],
  },
  achievements: {
    prerequisites:
      'Connect a group and activate Achievements in its chat workspace. For a member-facing view, publish a Member profile or Achievements Mini App for the relevant group.',
    setup: [
      'Open the achievement editor in the chat workspace. Add a title, description, condition and threshold. Upload an optional icon.',
      'Decide whether to send an unlock notice and configure message text, HTML, button label and deletion delay.',
      'Configure the Telegram launch URL and try /profile or /achievements from the target group.',
    ],
    operation: [
      'Achievements compare member activity with the selected condition. The Member profile Mini App shows progress and awards for its configured chat.',
      'Achievement definitions and thresholds belong to the chat. Social rating is configured separately when an award depends on that activity.',
    ],
    example:
      'Create “Conversation starter” for 25 messages and send an unlock notification with a button to the group’s member profile.',
    troubleshooting: [
      'If progress does not update, check the threshold, group selection and feature that supplies the activity.',
      'If the profile cannot open or is empty, verify the app’s Telegram link, group membership and that the Mini App targets the same chat.',
    ],
    related: ['social-rating', 'message-score', 'mini-apps'],
    extraScreens: ['award-editor', 'app-profile', 'app-achievements'],
  },
  'social-rating': {
    prerequisites:
      'Enable Social rating in a connected group and let the bot observe group messages and reaction updates.',
    setup: [
      'Set gratitude words and the emoji members can use to give thanks. Decide whether reaction awards should produce chat notices.',
      'Customize the award, balance, standings and moderator messages. Set notice expiration and rank medals if needed.',
      'Reply to another member’s message with a configured gratitude phrase, then try /rating and /toprating.',
    ],
    operation: [
      'A member can award a point on another member’s message through a configured phrase or reaction. Repeated or self-awards are ignored.',
      'Authorized moderators can use /minus on a member message and /undo_minus to reverse a penalty. The Member profile Mini App shows group standing and achievement progress.',
    ],
    example:
      'Use “thanks” and 🙏 to reward help in Workshop Commons and display standings in its Member profile.',
    troubleshooting: [
      'If an award is ignored, check that it targets another member and is the first qualifying award for that message from that sender.',
      'For missing reaction awards, confirm Telegram supplies identifiable reaction updates to this bot and the emoji matches the configured one.',
    ],
    related: ['achievements', 'mini-apps', 'message-score', 'reactions'],
    extraScreens: ['app-standings'],
  },
  'ai-member-profiles': {
    prerequisites:
      'Enable group replies in AI Assistant and select the target groups. Enable member memory and configure a provider for automatic extraction. Profiles are stored separately for each bot, group and user.',
    setup: [
      'Open AI member profiles and locate the record by group and member identity.',
      'Enter a preferred name of up to 40 characters. Enter up to 12 facts, one per line, with at most 120 characters each.',
      'Save the record or delete it to remove this group profile. A member who sends /forget in the group also clears their AI chat history and game memory for this bot. Other group profiles are separate.',
    ],
    operation: [
      'Profiles are scoped to a chat and member. The assistant can collect facts when member memory is enabled.',
      'Send /me in the selected group. The bot sends the profile privately. If delivery fails, start a private chat with /start and repeat /me in the group.',
    ],
    example:
      'Correct a member’s preferred name and remove an outdated fact from their Workshop Commons record.',
    troubleshooting: [
      'If the editor has no rows, check that member memory is enabled for the intended chat and qualifying messages have reached the assistant.',
      'If a deleted profile later reappears, check whether automatic memory is still enabled for that chat.',
    ],
    related: ['ai-assistant', 'connections'],
  },
} satisfies Record<string, ModuleGuide>;
