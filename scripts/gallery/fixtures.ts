import { MODULE_REGISTRY } from '../../src/server/bot-engine/module-registry';
import { templates } from '../../website/catalog';
import pkg from '../../package.json';

export const date = '2026-06-18T12:00:00.000Z';
const chatId = '-100100001';
const config = {
  suggestions: [
    {
      title: 'Workshop notes',
      description: 'Find the latest field notes.',
      content: 'The workshop guide is available in the reading room.',
    },
  ],
  template: 'Welcome to Atlas Workshop, {first_name}!',
  thanksWords: 'thanks, thank you',
  minusText: 'One point deducted from {name}: {reason}',
  undoMinusText: 'Point restored.',
  awardText: '{giver} thanked {name}.',
  balanceText: 'Social rating for {name}: {score}',
  topTitle: 'Community standings',
  emptyText: 'No thanks recorded yet.',
  unlockText: '{name} unlocked {title}! {description}',
  unlockButton: 'View achievements',
  targetChats: [chatId],
  welcomeText: 'Welcome to Atlas Workshop, {first_name}!',
  rulesText: 'Be kind. Credit your sources. Share what you learn.',
};
const modules = MODULE_REGISTRY.map((m) => ({
  ...m,
  isEnabled: true,
  config: {
    ...m.defaultConfig,
    ...config,
    ...(m.key === 'locks'
      ? { lockedTypes: ['poll', 'gif', 'sticker'], allowlist: ['stickerpack:WorkshopPack'] }
      : {}),
    ...(m.key === 'moderation'
      ? { blockLinks: true, allowedDomains: ['atlas.example'], deleteForwardedFiles: true }
      : {}),
  },
}));
const bots = ['Atlas Workshop', 'Harbor Dispatch', 'Juniper Club'].map((name, i) => ({
  id: ['atlas', 'harbor', 'juniper'][i],
  name,
  username: ['atlas_workshop_bot', 'harbor_dispatch_bot', 'juniper_club_bot'][i],
  is_active: 1,
  status: 'active',
  activeModules: i ? 12 - i : modules.length,
  miniApps: i ? 2 : 9,
  subscribers: [1284, 862, 319][i],
  dailyVolume: [428, 214, 87][i],
}));
const connections = ['Workshop Commons', 'Atlas Bulletin'].map((title, i) => ({
  id: i ? 'bulletin' : 'lobby',
  botId: 'atlas',
  chat_id: i ? '-100100002' : chatId,
  title,
  username: i ? 'atlas_bulletin' : 'workshop_commons',
  type: i ? 'channel' : 'supergroup',
  is_active: 1,
  created_at: date,
}));
const users = ['Morgan Reed', 'Avery Lane', 'Riley Brooks', 'Ellis Park'].map((name, i) => ({
  telegram_id: 101 + i,
  first_name: name.split(' ')[0],
  last_name: name.split(' ')[1],
  username: name.toLowerCase().replace(' ', '_'),
  tags: [i ? 'Member' : 'Organizer'],
  notes: 'Attends the weekly workshop.',
  points: 820 - 91 * i,
  language_code: 'en',
  last_seen_at: date,
  messages: 92 - i * 12,
  replies: 37 - i * 3,
  media: 9 - i,
  score: 348 - 19 * i,
}));
const appConfig: Record<string, object> = {
  ecommerce: {
    products: [
      {
        id: 'notes',
        title: 'Field notebook',
        description: 'A pocket-sized log for workshop notes.',
        price: 75,
        category: 'Stationery',
      },
      {
        id: 'guide',
        title: 'Workshop guide',
        description: 'A digital companion for new members.',
        price: 45,
        category: 'Guides',
      },
    ],
  },
  forms: {
    fields: [
      { id: 'name', label: 'Your name', type: 'text', required: true },
      {
        id: 'session',
        label: 'Workshop session',
        type: 'select',
        options: ['Design systems', 'Community operations'],
      },
      { id: 'question', label: 'What would you like to learn?', type: 'text' },
    ],
  },
  loyalty: {
    tiers: [
      { name: 'Explorer', minPoints: 0 },
      { name: 'Contributor', minPoints: 500 },
      { name: 'Guide', minPoints: 1000 },
    ],
  },
  spin: {
    prizes: [
      { label: 'Discovery', points: 10 },
      { label: 'Trail bonus', points: 25 },
      { label: 'Field reward', points: 50 },
      { label: 'Grand prize', points: 100 },
    ],
  },
  support: { greeting: 'Need a hand with a workshop? Send the Atlas team a message.' },
  webview: { url: 'https://reading.example/guide' },
};
const apps = templates.map(([slug, title, description]) => ({
  id: slug,
  slug,
  title,
  name: title,
  description,
  templateType: slug,
  isActive: 1,
  theme: {},
  config: appConfig[slug] || {},
}));
const achievements = [
  {
    id: 'a1',
    kind: 'messages',
    title: 'Conversation starter',
    description: 'Send 25 messages in Workshop Commons.',
    condition: 'Send 25 messages',
    threshold: 25,
    value: 25,
    unlocked: '2026-06-18 12:00:00',
    icon: '',
  },
  {
    id: 'a2',
    kind: 'rating',
    title: 'Community guide',
    description: 'Earn 1,000 social rating points.',
    condition: 'Reach 1,000 points',
    threshold: 1000,
    value: 820,
    unlocked: null,
    icon: '',
  },
];
const flow = {
  id: 'orientation',
  name: 'Workshop orientation',
  triggerType: 'command',
  triggerValue: '/hello',
  isActive: true,
  updatedAt: date,
  graph: {
    start: 'hello',
    nodes: [
      { id: 'hello', type: 'message', text: 'Welcome to Atlas Workshop!', next: 'name' },
      {
        id: 'name',
        type: 'input',
        text: 'What should we call you?',
        variable: 'name',
        next: 'done',
      },
      { id: 'done', type: 'end', text: 'See you at the workshop!' },
    ],
  },
};
const broadcast = {
  id: 'dispatch',
  target_type: 'all',
  message_text: 'Registration is open for the next Atlas workshop.',
  total_recipients: 1284,
  success_count: 1284,
  failed_count: 0,
  status: 'done',
  created_at: date,
  clicks: 318,
};
const thread = {
  latest_id: 'm1',
  unread: false,
  read_at: date,
  last_incoming: date,
  first_activity: date,
  last_reply: null,
  telegram_id: 101,
  sender_name: 'Morgan Reed',
  message_count: 4,
  unanswered_count: 2,
  last_activity: date,
  last_message: 'Where can I find the workshop notes?',
};
const messages = [
  {
    id: 'm1',
    ...thread,
    user_message_id: 14,
    direction: 'in',
    message_text: thread.last_message,
    media_type: 'text',
    created_at: date,
  },
  {
    ...thread,
    id: 'm2',
    user_message_id: 13,
    direction: 'in',
    message_text: 'Thanks, I can see the recording now.',
    media_type: 'text',
    created_at: date,
  },
  {
    ...thread,
    id: 'm3',
    user_message_id: 12,
    direction: 'out',
    message_text: 'Yes, open Recordings in the workshop menu.',
    telegram: { web: true, replyTo: 11 },
    media_type: 'text',
    created_at: date,
  },
  {
    ...thread,
    id: 'm4',
    user_message_id: 11,
    direction: 'in',
    message_text: 'Is the replay available?',
    media_type: 'text',
    created_at: date,
  },
];
const rule = {
  id: 'rule1',
  command: '/guide',
  responseText: 'Find the weekly workshop notes in the reading room.',
  matchMode: 'literal',
  isActive: 1,
  trigger_type: 'command',
  trigger_value: '/guide',
  response_type: 'text',
  response_text: 'Find the weekly workshop notes in the reading room.',
  is_active: 1,
};
const routes: Record<string, unknown> = {
  '/notifications/summary': { latest: 6, seen: 6, unread: 0 },
  '/notifications/seen': { latest: 6, seen: 6, unread: 0 },
  '/notifications': {
    latest: 6,
    seen: 3,
    unread: 3,
    next: null,
    items: [
      {
        id: 6,
        kind: 'discovery',
        botId: 'atlas',
        botName: 'Atlas Workshop',
        detail: 'Workshop Volunteers',
        ref: chatId,
        createdAt: date,
      },
      {
        id: 5,
        kind: 'support',
        botId: 'atlas',
        botName: 'Atlas Workshop',
        detail: 'Morgan Reed',
        ref: '101',
        createdAt: '2026-06-18T11:54:00.000Z',
      },
      {
        id: 4,
        kind: 'login',
        botId: null,
        botName: null,
        detail: 'Firefox · Linux',
        ref: null,
        createdAt: '2026-06-18T11:50:00.000Z',
      },
      {
        id: 3,
        kind: 'review',
        botId: 'atlas',
        botName: 'Atlas Workshop',
        detail: null,
        ref: null,
        createdAt: '2026-06-18T11:42:00.000Z',
      },
      {
        id: 2,
        kind: 'broadcastDone',
        botId: 'atlas',
        botName: 'Atlas Workshop',
        detail: null,
        ref: null,
        createdAt: '2026-06-18T11:26:00.000Z',
      },
      {
        id: 1,
        kind: 'health_recovered',
        botId: 'atlas',
        botName: 'Atlas Workshop',
        detail: null,
        ref: null,
        createdAt: '2026-06-18T10:20:00.000Z',
      },
    ],
  },
  '/auth/me': { authenticated: true },
  '/auth/telegram-login': { authenticated: true },
  '/auth/security-status': { isDefaultMasterKey: false, isDefaultJwtSecret: false },
  '/auth/sessions': [
    {
      id: 'session',
      ip: '192.0.2.8',
      browser: 'Chromium',
      os: 'Linux',
      device_type: 'Desktop',
      created_at: date,
      last_active_at: date,
      is_revoked: 0,
    },
  ],
  '/auth/security-logs': [
    {
      id: 'log',
      event: 'login_success',
      ip: '192.0.2.8',
      details: 'Operator sign-in',
      created_at: date,
    },
  ],
  '/auth/sse-ticket': { ticket: 'gallery' },
  '/operator/preferences': { favoriteModules: ['flows', 'support'], compactMode: false },
  '/updates': {
    currentVersion: pkg.version,
    latestVersion: pkg.version,
    status: 'current',
    checkedAt: date,
  },
  '/bots': bots,
  '/modules': modules,
  '/connections': connections,
  '/connections/discoveries': [
    { chatId: '-100100004', title: 'Atlas News', type: 'channel', rejected: false },
    { chatId: '-100100003', title: 'Workshop Reading Club', type: 'supergroup', rejected: false },
  ],
  '/settings': { timezone: 'UTC' },
  '/mini-apps': apps,
  '/templates': [
    {
      id: 'starter',
      name: 'Workshop starter',
      description: 'Welcome flows and community tools.',
      createdAt: date,
    },
  ],
  '/analytics': {
    totalUsers: 1284,
    activeLast7d: 632,
    daily: [142, 203, 176, 320, 286, 371, 428].map((messages, i) => ({
      day: '2026-06-' + (12 + i),
      messages,
      replies: 42,
      media: 14,
    })),
  },
  '/health/alerts': { enabled: true, alertChatId: chatId },
  '/health/events': [
    {
      id: 'event',
      level: 'recovered',
      message: 'Bot connection restored.',
      notified: true,
      createdAt: date,
    },
  ],
  '/support/attention': { telegramId: 101, senderName: 'Morgan Reed', awaiting: true },
  '/support/threads': [
    thread,
    {
      ...thread,
      telegram_id: 102,
      sender_name: 'Sam Rivera',
      latest_id: 'm5',
      unread: true,
      read_at: null,
      message_count: 1,
      unanswered_count: 1,
      last_message: null,
      last_media_type: 'document',
    },
    {
      ...thread,
      telegram_id: 103,
      sender_name: 'Jamie Lee',
      latest_id: 'm6',
      last_reply: date,
      message_count: 6,
      unanswered_count: 0,
      last_message: 'Your registration is confirmed.',
    },
  ],
  '/support/messages': messages,
  '/support/threads/101/messages': messages,
  '/support/escalations': [],
  '/broadcasts': [broadcast],
  '/broadcasts/audience': { count: 1284, reviewId: 'workshop-june' },
  '/flows': [flow],
  '/users': users,
  '/users/tags/distinct': ['Organizer', 'Member'],
  '/message-score/leaderboard': users,
  '/message-score/schedules': [],
  '/engagement/reactions/summary': { '👍': 62, '🎉': 37 },
  '/engagement/quizzes': [
    {
      id: 'quiz',
      question: 'Which topic should we cover next?',
      options: ['Tool design', 'Community events'],
      correctOptionId: 0,
      points: 10,
    },
  ],
  '/monetization/vip': [
    { id: 'pass', telegram_id: 101, channel_id: chatId, expires_at: '2026-07-18', is_active: 1 },
  ],
  '/menu-items': [
    {
      id: 'guide',
      title: 'Workshop guide',
      type: 'link',
      url: 'https://atlas.example/guide',
      order_index: 1,
      click_count: 216,
      is_active: 1,
    },
  ],
  '/scheduler/posts': connections.map((chat, i) => ({
    id: 'post-' + i,
    batchId: 'doors',
    revision: 0,
    retryCount: 0,
    target_chat_id: chat.chat_id,
    message_text: 'Doors open at 10 tomorrow. Bring your field notebook.',
    scheduled_at: date,
    status: 'pending',
  })),
  '/giveaways': [
    {
      id: 'draw',
      participants: 84,
      title: 'Field notebook giveaway',
      prize: 'Field notebook',
      winners_count: 2,
      ends_at: date,
      status: 'active',
    },
  ],
  '/drip/campaigns': [
    {
      id: 'drip',
      subscribers: 216,
      name: 'First week at Atlas',
      steps: [],
      steps_json: '[]',
      is_active: 1,
    },
  ],
  '/autoresponders': [rule],
  '/media': [
    ...[
      ['Field notes.pdf', 'application/pdf', 'document', 'Workshop'],
      ['Starter files.zip', 'application/zip', 'document', 'Workshop'],
      ['Welcome.mp4', 'video/mp4', 'video', 'Orientation'],
      ['Audio guide.ogg', 'audio/ogg', 'voice', 'Orientation'],
      ['Agenda.csv', 'text/csv', 'document', 'Workshop'],
      ['Bot example.json', 'application/json', 'document', 'Examples'],
      [
        'Materials.docx',
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        'document',
        'Workshop',
      ],
    ].map(([name, mimeType, kind, folder], i) => ({
      name,
      mimeType,
      kind,
      folder,
      id: 'sample-' + i,
      source: 'upload',
      value: 'upload:00000000-0000-4000-8000-' + String(i + 1).padStart(12, '0'),
      createdAt: date,
      fileSize: [183245, 4821352, 8132417, 241883, 3721, 1964, 139121][i],
      favorite: i === 0 || i === 2,
      tags: folder.toLowerCase(),
    })),

    {
      id: 'handbook',
      name: 'Workshop handbook',
      source: 'url',
      value: 'https://atlas.example/handbook.pdf',
      kind: 'document',
      tags: 'workshop',
      createdAt: date,
    },
  ],
  '/ai-assistant/group-usage': [
    {
      user: '101',
      chat: chatId,
      model: 'Workshop assistant',
      requests: 24,
      input: 6200,
      output: 2800,
      errors: 0,
      missing: 0,
    },
  ],
  '/simulator/send': { text: 'Welcome to Atlas Workshop! How can I help?' },
  '/ai-assistant/docs': [
    {
      id: 'handbook',
      title: 'Member handbook',
      content: 'Workshops run every Thursday. Notes are posted in the reading room.',
      tags: 'community',
      created_at: date,
    },
  ],
  '/ai-assistant/metrics': {
    requests: 128,
    errors: 0,
    promptTokens: 2400,
    completionTokens: 830,
    avgLatencyMs: 640,
  },
  '/ai-assistant/profiles': [
    {
      id: 'member',
      chat_id: chatId,
      user_id: 101,
      display_name: 'Morgan Reed',
      address_as: 'Morgan',
      facts: 'Coordinates the weekly workshop.',
      updated_at: date,
      ...users[0],
      summary: 'Organizes weekly planning sessions.',
    },
  ],
  '/federation': [
    {
      id: 'fed',
      name: 'Atlas community groups',
      chatCount: 2,
      totalChatCount: 2,
      banCount: 0,
      adminCount: 1,
      createdAt: date,
    },
  ],
  '/moderation/blocked': [],
  '/file-index': [
    {
      id: 'guide',
      chatId,
      messageId: 12,
      kind: 'document',
      fileName: 'workshop-guide.pdf',
      caption: 'Workshop guide',
      fileSize: 82136,
      senderName: 'Morgan Reed',
      sentAt: date,
    },
  ],
  '/file-index/backfill/status': {
    phase: 'done',
    running: false,
    scanned: 420,
    indexed: 28,
    errors: 0,
  },
  '/scan-accounts/mtproto-status': { configured: true },
  '/scan-accounts': [
    {
      id: 'archive',
      phone: '+1 202-555-0148',
      label: 'Workshop archive',
      username: 'atlas_archive',
      firstName: 'Workshop archive',
      status: 'active',
      lastUsedAt: date,
    },
  ],
  '/webhooks/endpoints': [
    { id: 'events', url: 'https://events.example/studio', events: ['message'], secret: '••••' },
  ],
  '/webhooks/inbound': [
    { hookId: 'workshop', targetChatId: chatId, template: 'New workshop: {title}' },
  ],
  '/webhooks/log': [
    { event: 'message', url: 'https://events.example/studio', status: 200, at: date },
  ],
  '/diagnostics': {
    ok: true,
    botId: 'atlas',
    runtimeStatus: 'active',
    botInfo: { username: bots[0].username },
    checks: [
      {
        key: 'runtime',
        title: 'Bot runtime',
        status: 'pass',
        details: 'The bot is polling and responding.',
      },
    ],
    recommendations: [],
  },
};
export function fixture(url: URL): unknown {
  const path = url.pathname.replace(/^\/api/, '').replace(/^\/bots\/atlas(?=\/)/, '');
  if (path === '/broadcasts' && (url.searchParams.get('page') || url.searchParams.get('before')))
    return { items: [broadcast], nextCursor: null };
  if (path in routes) return routes[path];
  const parts = path.split('/').filter(Boolean);
  if (parts[0] === 'telegram') {
    const row = connections.find((c) => c.chat_id === parts[1]);
    return {
      id: Number(parts[1]),
      title: row?.title ?? 'Morgan Reed',
      type: row?.type ?? 'private',
      forum: row?.type === 'supergroup',
      direct: false,
      role: row ? 'administrator' : 'private',
      rights: [
        'post_messages',
        'pin_messages',
        'change_info',
        'manage_topics',
        'invite_users',
        'restrict_members',
        'delete_messages',
        'promote_members',
        'edit_messages',
      ],
      defaults: ['send_messages', 'send_photos', 'send_videos', 'send_documents'],
      description: 'Weekly workshop',
      count: row ? 186 : undefined,
      pinned: row ? 98 : undefined,
      recent: [
        {
          id: 106,
          author: 'Avery',
          user: 102,
          text: 'Will the slides be available after the workshop?',
          date: 1781783640,
          thread: row?.type === 'supergroup' ? 8 : undefined,
          kind: 'text',
        },
        {
          id: 105,
          author: 'Morgan',
          user: 101,
          text: 'I have added a few examples to the guide.',
          date: 1781783500,
          kind: 'document',
        },
        {
          id: 104,
          author: 'Atlas Workshop',
          text: 'Our next session starts at 16:30. See you there!',
          date: 1781783000,
          kind: 'text',
        },
      ],
    };
  }
  if (parts[0] === 'tma') {
    if (parts.length === 2) return apps.find((app) => app.slug === parts[1]);
    switch (parts[2]) {
      case 'me':
        return { points: 820, checkedInToday: false };
      case 'achievements':
        return achievements;
      case 'summary':
        return { name: 'Morgan Reed', score: 820, chatTitle: 'Workshop Commons' };
      case 'tops':
        return {
          rows: users.map((u, i) => ({
            place: i + 1,
            name: u.first_name,
            score: u.score,
            mine: i === 0,
          })),
          me: { place: 1, name: 'Morgan Reed', score: users[0].score, mine: true },
          total: 4,
        };
      case 'leaderboard':
        return {
          entries: users.map((u, i) => ({
            rank: i + 1,
            name: u.first_name,
            username: u.username,
            points: u.points,
            isMe: i === 0,
          })),
          total: 4,
          myPoints: 820,
          myRank: 1,
        };
    }
  }
  if (parts[0] === 'modules' && parts[2] === 'chat-overrides')
    return [
      { chatId, override: { ...modules.find((m) => m.key === parts[1])?.config, enabled: true } },
    ];
  if (parts[0] === 'modules') return modules.find((m) => m.key === parts[1]);
  if (parts[0] === 'chat-settings')
    return {
      chatId,
      override: { ...modules.find((m) => m.key === parts[2])?.config, enabled: true },
      effective: modules.find((m) => m.key === parts[2])?.config,
      overridden: true,
    };
  if (parts[0] === 'chat-achievements')
    return { conditions: { messages: 'Messages', rating: 'Rating' }, items: achievements };
  if (parts[0] === 'connections' && parts[2] === 'modules')
    return modules
      .filter((m) => m.chatScoped)
      .map((m) => ({
        key: m.key,
        active: ['rules', 'welcome', 'achievements', 'social-rating'].includes(m.key),
        available: true,
        enabledForBot: true,
      }));
  if (parts[0] === 'scan-accounts' && parts[2] === 'profile')
    return {
      profile: {
        title: 'Workshop archive',
        description: 'Community archive account',
        username: 'atlas_archive',
        photo: null,
      },
    };
  if (parts[0] === 'scan-accounts' && parts[2] === 'chats')
    return { page: 0, hasMore: false, chats: connections };
  if (parts[0] === 'connections' && parts[2] === 'profile')
    return {
      profile: {
        ...connections.find((c) => c.id === parts[1]),
        description: 'The community space for Atlas Workshop members.',
      },
    };
  if (parts[0] === 'mini-apps' && parts[2] === 'orders')
    return parts[1] === 'ecommerce'
      ? [{ id: 'A-104', product: 'Field notebook', stars: 75, status: 'paid' }]
      : [];
  if (parts[0] === 'mini-apps' && parts[2] === 'forms')
    return [
      { id: 'F-28', member: 'Morgan Reed', session: 'Community operations', submitted: date },
    ];
  throw new Error('Missing gallery fixture: ' + path);
}
