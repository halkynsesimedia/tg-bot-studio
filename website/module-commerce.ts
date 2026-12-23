import type { ModuleGuide } from './module-guides';

export const commerceGuides = {
  'mini-apps': {
    prerequisites:
      'Register a running BotFather bot and host Studio on a public HTTPS URL. Use Telegram to test flows that require a signed member session.',
    setup: [
      'Open Mini App Studio, create an app, select a template and set its public slug.',
      'Edit the template inputs and theme in the visual builder or JSON editor. Save, then inspect the embedded phone preview.',
      'Enter the public base URL and publish to set the bot’s chat menu button. Open it in Telegram and complete a test interaction.',
    ],
    operation: [
      'The E-commerce template uses Telegram Stars checkout and records orders. Forms collects submissions. Loyalty and Daily spin use points, and Leaderboard shows standings.',
      'Member profile and Achievements display group activity and milestones. Support forwards requests to the configured desk. Webview embeds a compatible website.',
      'After a storage interruption, open Stars payments and compare with Telegram. Check every page. Missing invoice receipts for outstanding orders require review. Verify the buyer, amount, earlier delivery and any refunds before confirming. Comparison alone never marks an order paid.',
      'Review orders and submitted forms in Studio. Connect Webhooks for fulfillment or submission events. Member-bound actions validate Telegram’s signed launch data.',
    ],
    example:
      'Publish a workshop registration form. Check its responses in Studio and route form_submitted events to an HTTPS receiver.',
    troubleshooting: [
      'If publishing fails, verify the bot is running and the public HTTPS URL points to Studio. Open the app from Telegram for member-only interactions.',
      'A Webview can only embed pages whose framing policy allows it. A blank profile can also mean the member is outside the configured group.',
    ],
    related: ['connections', 'webhooks', 'achievements', 'social-rating', 'support', 'referrals'],
    extraScreens: [
      'form-builder',
      'mini-form',
      'mini-shop',
      'app-profile',
      'app-standings',
      'app-achievements',
      'app-leaderboard',
      'app-ecommerce',
      'app-product',
      'app-cart',
      'app-loyalty',
      'app-forms',
      'app-spin',
      'app-support',
      'app-webview',
    ],
  },
  'media-library': {
    prerequisites:
      'Select the bot that will use the files. Uploads accept any nonempty file type up to 512 MB per batch. Delivery is subject to Telegram limits and the destination field.',
    setup: [
      'Open Shared Media Library or use Media library in an editor. Upload, drop or paste files, or register a public URL or a Telegram file ID with the correct media type.',
      'Search names, folders and tags. Filter by source or type, switch to list view or show only favorites. Open details to preview, download or rename an upload.',
      'Select a single item or multiple compatible items for an album. Check the order, then click Use selection. The field determines the selection limit.',
    ],
    operation: [
      'Completed uploads remain available even if you discard the draft. Reusing a file does not upload it again. Administrative imports stay separate.',
      'Select multiple files to move them to a folder or replace tags. Removing library entries leaves stored attachments available to existing saved posts. Check unsaved drafts before removal.',
      'For shop products, choose a public photo URL or an uploaded JPEG, PNG or WebP up to 10 MB. Save the product configuration to show a WebP copy up to 480 pixels in the shop. The original stays in the library. A Telegram file_id is specific to the bot. URL assets require reachability from Telegram at send time.',
    ],
    example:
      'Register a workshop handbook and choose it from the media picker when preparing the next announcement.',
    troubleshooting: [
      'If the asset is missing in the picker, check the current bot and whether the field accepts that media kind.',
      'If delivery fails, check that Telegram can fetch the URL, or replace the file_id with one obtained by the same bot.',
    ],
    related: ['broadcast', 'welcome', 'flows', 'autoresponder', 'file-search'],
    extraScreens: ['asset-picker'],
  },
  'file-search': {
    prerequisites:
      'Connect and activate each source group. The bot needs to receive ordinary group messages. Importing history also needs an authorized scan account with access to the target group.',
    setup: [
      'Enable the module and select the source chat. Choose whether to index captions, how many query terms must match and how many results to return.',
      'Enable the built-in question patterns or add your own. Set minimum query length and cooldowns, then verify a query with /find or /ara.',
      'For older content, connect a Telegram scan account under Chat Connections and run a backfill in the file index.',
    ],
    operation: [
      'The bot indexes files it sees and can answer questions with links to matching posts. In basic groups, enable file-copy fallback when message permalinks are unavailable.',
      'Use the index table to inspect or remove individual records. Set user and chat cooldowns and control whether a no-match response is sent.',
    ],
    example:
      'Upload workshop-guide.pdf, find it with /find workshop guide, then import older workshop files using the authorized scan account.',
    troubleshooting: [
      'If new files never appear, check group activation, bot message visibility and caption settings. Older files require history import.',
      'If backfill reports missing membership, open the selected group with the scan account and verify access to the relevant history.',
    ],
    related: ['connections', 'media-library'],
    extraScreens: ['scan-accounts', 'scan-wizard'],
  },
  'paid-media': {
    prerequisites:
      'Use a running bot and a Bot API endpoint supporting paid media. Give the bot permission to post the selected media in the destination.',
    setup: [
      'Open Paid Media. Choose individual destinations or select all active groups, channels or both. Each shortcut replaces the current list. Select photo or video and enter an accessible media URL.',
      'Set the Stars price and add an optional caption. Check all destination names and the price before sending.',
      'Review the destination and price, then send. Inspect the result and verify the paywall in Telegram.',
    ],
    operation: [
      'Telegram displays a native paid-media message. The media unlocks through Telegram Stars, and payment proceeds follow Telegram settlement.',
      'The form locks during a batch. If sending stops, check the delivery counts and inspect the interrupted destination. Resume in the same tab to reuse the original request IDs and skip successful sends. Ending a batch clears the form and stops unsent items. It cannot recall paid media or refund payments. A new batch uses new request IDs.',
    ],
    example:
      'Post a paid workshop recording in the announcements channel and publish a free preview in a separate message.',
    troubleshooting: [
      'Check the destination rights, price, media type and URL if Telegram rejects the send.',
      'If the result is uncertain, inspect the delivery state and the destination before sending the paid message again.',
    ],
    related: ['connections', 'vip-subs', 'mini-apps', 'broadcast'],
  },
  'vip-subs': {
    prerequisites:
      'Use a private channel with a numeric chat ID. Give the running bot permission to manage invite links and remove members.',
    setup: [
      'Enable VIP Subscriptions. Select the channel and set a price between 1 and 10,000 Stars.',
      'Choose the member’s Telegram ID and use Send invitation. Share the generated subscription invite with the intended member.',
      'Review the subscription row and its expiration in Studio.',
    ],
    operation: [
      'The billing period is fixed at 30 days. Studio tracks link creation, message delivery and membership separately.',
      'Studio periodically reads the subscription expiry from Telegram. A local timestamp never triggers a ban. An operator can revoke an invite and remove a confirmed member.',
    ],
    example:
      'Create a 30-day invitation for a workshop supporter and check the resulting expiry in the VIP list.',
    troubleshooting: [
      'If link creation fails, confirm the numeric channel ID, invite rights, 30-day period and price range.',
      'If a DM fails, share the link privately. Use Check membership to refresh Telegram status after the bot reconnects.',
    ],
    related: ['connections', 'paid-media', 'mini-apps'],
  },
} satisfies Record<string, ModuleGuide>;
