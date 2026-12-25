export const categories = [
  'groups',
  'support',
  'security',
  'publishing',
  'business',
  'operations',
] as const;
export type Category = (typeof categories)[number];
export const eventCategory = {
  raid: 'groups',
  nightClose: 'groups',
  nightRestore: 'groups',
  backupFailed: 'operations',
  updateAvailable: 'operations',
  botDeleted: 'security',
  discovery: 'groups',
  joinRequest: 'groups',
  support: 'support',
  login: 'security',
  operatorLogin: 'security',
  sessionEnded: 'security',
  login_failed: 'security',
  login_throttled: 'security',
  master_key_changed: 'security',
  master_key_change_failed: 'security',
  posted: 'publishing',
  postFailed: 'publishing',
  postUnknown: 'publishing',
  broadcastStopped: 'publishing',
  broadcastErrors: 'publishing',
  broadcastDone: 'publishing',
  giveaway: 'publishing',
  form: 'business',
  order: 'business',
  review: 'business',
  paid: 'business',
  refund: 'business',
  vipActive: 'business',
  vipExpired: 'business',
  inviteFailed: 'business',
  health_failed: 'operations',
  health_recovering: 'operations',
  health_recovered: 'operations',
  health_stopped: 'operations',
  webhookFailed: 'operations',
} as const satisfies Record<string, Category>;
export type NoticeKind = keyof typeof eventCategory;
export type Summary = { unread: number; latest: number; seen: number };
export type Notice = {
  id: number;
  kind: NoticeKind;
  botId: string | null;
  botName: string | null;
  ref: string | null;
  detail: string | null;
  createdAt: string;
};
export type Inbox = Summary & { items: Notice[]; next: number | null };

export const kinds = Object.keys(eventCategory) as NoticeKind[];
export const defaults: NoticeKind[] = [
  'raid',
  'backupFailed',
  'botDeleted',
  'support',
  'login_failed',
  'login_throttled',
  'master_key_changed',
  'master_key_change_failed',
  'postFailed',
  'postUnknown',
  'broadcastStopped',
  'broadcastErrors',
  'order',
  'paid',
  'refund',
  'health_failed',
  'health_recovered',
  'webhookFailed',
];
export type Quiet = {
  enabled: boolean;
  days: number[];
  start: string;
  end: string;
  zone: string;
  exceptions: NoticeKind[];
  digest: boolean;
};
export const initialQuiet: Quiet = {
  enabled: false,
  days: [1, 2, 3, 4, 5, 6, 0],
  start: '23:00',
  end: '08:00',
  zone: 'Europe/Istanbul',
  exceptions: ['health_failed', 'login_throttled', 'master_key_changed'],
  digest: true,
};
export type Preferences = { events: NoticeKind[]; bots: string[]; quiet: Quiet };
export type Destination = { chatId: string; topic: number; sender: string };
export type Channel = Preferences & {
  id: string;
  name: string;
  lang: string;
  enabled: boolean;
  version: number;
  reason: string | null;
  type: string;
  telegram: Destination | null;
  persistent: boolean;
  current: boolean;
  expired: boolean;
  last?: { state: string; created: string; code: string | null };
};
export type DeliveryInfo = {
  id: string;
  created: string;
  kind: string;
  state: string;
  target: { name: string };
  botId: string | null;
  code: string | null;
  tries: number;
  due: string;
  attempts: {
    created: string;
    sequence: number;
    manual: boolean;
    result: string;
    code: string | null;
  }[];
};
