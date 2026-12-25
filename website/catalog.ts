import { MODULES } from '../src/client/src/registry/modules';
import labels from '../src/client/src/i18n/locales/modules.en.json';
import { sectionFor } from '../src/client/src/registry/featureNavigation';

export const groups: Record<string, string> = {
  workspace: 'Studio workspace',
  messages: 'Messaging & automation',
  people: 'People & community',
  shop: 'Commerce & media',
  safety: 'Group management',
  settings: 'Integrations',
  apps: 'Member Mini Apps',
};
export interface Screen {
  id: string;
  title: string;
  description: string;
  group: string;
  path: string;
  mobile?: boolean;
}
const bot = '/bots/atlas';
function workspace(
  id: string,
  title: string,
  description: string,
  path: string,
  mobile = false,
): Screen {
  return { id, title, description, path, group: 'workspace', mobile };
}
export const templates = [
  [
    'profile',
    'Member profile',
    'See personal standing, social rating and unlocked achievements in one place.',
  ],
  [
    'achievements',
    'Achievement cabinet',
    'Browse milestones, unlock conditions and progress toward the next award.',
  ],
  [
    'leaderboard',
    'Points leaderboard',
    'See how members rank by points and find your own position.',
  ],
  [
    'ecommerce',
    'Field shop',
    'Browse the catalog, open a product and build a cart for Telegram Stars checkout.',
  ],
  [
    'loyalty',
    'Loyalty club',
    'Check your points balance, claim a daily check-in and share your referral link.',
  ],
  [
    'forms',
    'Workshop registration',
    'Collect structured answers and review submissions in the Studio.',
  ],
  ['spin', 'Daily prize wheel', 'Spin for a weighted reward and see the available prizes.'],
  ['support', 'Member help desk', 'Send a message from Telegram to the operator’s support inbox.'],
  ['webview', 'Reading room', 'Open an embedded website from a branded Telegram Mini App.'],
];
export const screens: Screen[] = [
  workspace(
    'fleet',
    'Bot fleet',
    'Bot cards show the Telegram profile photo when available, or a bot icon otherwise. Compare status, subscribers and daily activity.',
    '/',
  ),
  workspace(
    'dashboard',
    'Bot dashboard',
    'Open one bot to see its activity, health, enabled features and operational settings.',
    bot,
  ),
  workspace(
    'login',
    'Studio sign-in',
    'Use the installation’s master key to start an operator session.',
    '/login',
  ),
  workspace(
    'features',
    'Feature catalog',
    'Find a module by task and enable it for the selected bot.',
    bot + '/modules',
  ),
  workspace(
    'quick-reply',
    'Quick reply editor',
    'Save a full-message rule and test it within Commands & Auto-Responder.',
    bot + '/m/autoresponder?reply=new',
  ),
  workspace(
    'notifications',
    'Notifications',
    'Review activity, enable Web Push and connect private Telegram destinations. Choose bots, events and quiet hours, then inspect delivery attempts.',
    '/notifications',
  ),
  workspace(
    'security',
    'Security & sessions',
    'Rotate the master key, review sign-ins and revoke individual sessions.',
    '/security',
  ),
  workspace(
    'mini-studio',
    'Mini App Studio',
    'Choose a template, edit its configuration and publish a member-facing app.',
    bot + '/mini-apps',
  ),
  workspace(
    'form-builder',
    'Registration form builder',
    'Define a registration form and preview the member experience.',
    bot + '/mini-apps?create=form',
  ),
  workspace(
    'chat',
    'Chat workspace',
    'See the features active in a single group.',
    bot + '/chats/lobby',
  ),
  workspace(
    'telegram-tools',
    'Telegram tools',
    'Compose a reply, manage members or change the selected chat.',
    bot + '/chats/lobby',
  ),
  workspace(
    'chat-add',
    'Chat module catalog',
    'Choose features to activate for a specific chat.',
    bot + '/chats/lobby/add',
  ),
  workspace(
    'chat-settings',
    'Connection settings',
    'Review the connected chat and manage its settings.',
    bot + '/connections/lobby/settings',
  ),
  workspace(
    'award-editor',
    'Chat achievement editor',
    'Define milestones and thresholds for a particular community.',
    bot + '/chats/lobby/achievements',
  ),
  workspace(
    'operator',
    'Telegram operator',
    'Manage a bot through the private operator Mini App on a phone.',
    bot + '?tg_admin=1',
    true,
  ),
  workspace(
    'flow-canvas',
    'Conversation canvas',
    'Follow a conversation through its trigger, messages and input steps.',
    bot + '/m/flows',
  ),
  workspace('add-bot', 'Add a bot', 'Register a BotFather bot in the workspace.', '/'),
  ...[
    [
      'diagnostics',
      'Bot diagnostics',
      'Check runtime health and review the results of individual checks.',
    ],
    ['presets', 'Starter presets', 'Apply a preset to configure a set of related features.'],
    [
      'simulator',
      'Bot simulator',
      'Follow a simulated conversation before trying it in a live chat.',
    ],
    ['bot-templates', 'Template gallery', 'Reuse a saved bot configuration across the fleet.'],
    ['clone', 'Clone a bot', 'Copy an existing configuration to a newly registered bot.'],
  ].map(([id, title, description]) => workspace(id, title, description, bot)),
  ...[
    [
      'inbound-hooks',
      'Inbound webhooks',
      'Configure incoming notifications and their destination chat.',
      'webhooks',
    ],
    [
      'delivery-log',
      'Webhook deliveries',
      'Review the delivery timestamp and HTTP response for outgoing events.',
      'webhooks',
    ],
    [
      'module-help',
      'Module usage guide',
      'Open the guide to see a worked example, setup steps, fields, variables and troubleshooting.',
      'giveaways',
    ],
    [
      'schedule-editor',
      'Scheduled post editor',
      'Choose recipients, compose a post and schedule its delivery.',
      'scheduler',
    ],
    ['drip-editor', 'Drip sequence editor', 'Arrange timed messages in a campaign.', 'drip'],
    [
      'menu-editor',
      'Start menu editor',
      'Create a destination and choose where it appears in the menu.',
      'start-menu',
    ],
    [
      'giveaway-editor',
      'Giveaway editor',
      'Choose a prize, entry requirements and a closing time.',
      'giveaways',
    ],
  ].map(([id, title, description, key]) => ({
    id,
    title,
    description,
    path: bot + '/m/' + key,
    group: sectionFor(key),
  })),
  workspace(
    'mini-form',
    'Form configuration',
    'Edit form fields and review responses alongside the preview.',
    bot + '/mini-apps',
  ),
  workspace(
    'mini-shop',
    'Shop configuration',
    'Manage products, prices and orders alongside the member preview.',
    bot + '/mini-apps',
  ),
  workspace(
    'operator-menu',
    'Operator navigation',
    'Search modules and open a favorite from the mobile operator menu.',
    bot + '?tg_admin=1',
    true,
  ),
  workspace(
    'operator-preferences',
    'Operator preferences',
    'Adjust the mobile layout for your own operator account.',
    bot + '?tg_admin=1',
    true,
  ),
  ...[
    [
      'asset-picker',
      'Media picker',
      'Choose an existing asset or register a reusable media file.',
      'media-library',
    ],
    [
      'member-record',
      'Member record',
      'Review a subscriber’s tags, notes and account details.',
      'crm',
    ],
    [
      'broadcast-review',
      'Announcement review',
      'Check the message and audience size before confirming delivery.',
      'broadcast',
    ],
    [
      'scan-accounts',
      'Scan accounts',
      'Manage the accounts available for importing chat history.',
      'connections',
    ],
    [
      'scan-wizard',
      'Connect a scan account',
      'Start the Telegram account setup wizard.',
      'connections',
    ],
  ].map(([id, title, description, key]) => ({
    id,
    title,
    description,
    group: sectionFor(key),
    path:
      bot +
      '/m/' +
      (id === 'asset-picker' ? 'broadcast' : key) +
      (id.startsWith('scan-') ? '?tab=scan-accounts' : ''),
  })),
  ...MODULES.map((module) => {
    const en = (labels as Record<string, { name?: string; description?: string }>)[module.key];
    return {
      id: module.key,
      title: en?.name || module.name,
      description: en?.description || module.description,
      group: sectionFor(module.key),
      path: bot + '/m/' + module.key + (module.key === 'support' ? '?person=101' : ''),
    };
  }),
  {
    id: 'app-standings',
    title: 'Chat standings',
    description: 'Compare social ratings over a chosen period.',
    group: 'apps',
    path: '/tma/profile',
    mobile: true,
  },
  ...[
    ['app-product', 'Product detail', 'Inspect an item and add it to the cart.'],
    ['app-cart', 'Shopping cart', 'Check quantities and the total before starting Stars checkout.'],
  ].map(([id, title, description]) => ({
    id,
    title,
    description,
    group: 'apps',
    path: '/tma/ecommerce',
    mobile: true,
  })),
  ...templates.map(([id, title, description]) => ({
    id: 'app-' + id,
    title,
    description,
    group: 'apps',
    path: '/tma/' + id,
    mobile: true,
  })),
];
