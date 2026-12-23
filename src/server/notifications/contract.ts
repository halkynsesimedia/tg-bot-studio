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
