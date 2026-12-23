import { z } from 'zod';
import type { Buttons, Content } from '../broadcast/announcement';

export const permissions = [
  'send_messages',
  'send_audios',
  'send_documents',
  'send_photos',
  'send_videos',
  'send_video_notes',
  'send_voice_notes',
  'send_polls',
  'send_other_messages',
  'add_web_page_previews',
  'react_to_messages',
  'change_info',
  'invite_users',
  'edit_tag',
  'pin_messages',
  'manage_topics',
] as const;
const admin = [
  'manage_chat',
  'delete_messages',
  'manage_video_chats',
  'restrict_members',
  'promote_members',
  'change_info',
  'invite_users',
  'post_stories',
  'edit_stories',
  'delete_stories',
  'send_welcome_messages',
];
export function adminRights(channel: boolean) {
  return [
    ...admin,
    ...(channel
      ? ['post_messages', 'edit_messages', 'manage_direct_messages']
      : ['pin_messages', 'manage_tags', 'manage_topics']),
  ];
}
export interface RecentMessage {
  id: number;
  author: string;
  user?: number;
  text: string;
  thread?: number;
  date: number;
  kind: string;
}
export interface ChatInfo {
  id: number;
  title: string;
  type: string;
  forum: boolean;
  direct: boolean;
  role: string;
  rights: string[];
  defaults: string[];
  description: string;
  recent: RecentMessage[];
  requests?: { name: string; user: number; date: number }[];
  count?: number;
  pinned?: number;
}
export type Section = 'send' | 'messages' | 'chat' | 'members' | 'invites' | 'topics';
const id = z
  .string()
  .regex(/^[1-9]\d{0,15}$/)
  .refine((s) => Number.isSafeInteger(Number(s)));
const short = z.string().trim().min(1).max(128);
const optional = (schema: z.ZodString) => schema.or(z.literal('')).optional();
const toggle = z.enum(['yes', 'no']).optional();
const fields = {
  message: id,
  thread: id,
  destination: id.or(z.literal('')).optional(),
  user: id,
  sender: z
    .string()
    .regex(/^-\d{1,16}$/)
    .refine((s) => Number.isSafeInteger(Number(s))),
  ids: z
    .string()
    .trim()
    .refine((s) => {
      const values = s.split(/[,\s]+/);
      return (
        values.length <= 100 &&
        values.every((v, i) => id.safeParse(v).success && (!i || Number(v) > Number(values[i - 1])))
      );
    }),
  source: z.string().regex(/^-\d{1,16}$/),
  silent: toggle,
  protect: toggle,
  revoke: toggle,
  approval: toggle,
  big: toggle,
  reaction: z.string().trim().max(32).optional(),
  text: z.string().min(1).max(4096),
  caption: z.string().max(1024).optional(),
  format: z.enum(['plain', 'HTML', 'MarkdownV2']).optional(),
  title: short,
  description: z.string().max(255).optional(),
  stickers: z.string().regex(/^\w{1,64}$/),
  tag: z.string().trim().max(16).optional(),
  minutes: optional(
    z
      .string()
      .regex(/^\d+$/)
      .refine((s) => Number(s) >= 1 && Number(s) <= 525600),
  ),
  name: z.string().trim().max(32).optional(),
  limit: optional(z.string().regex(/^[1-9]\d{0,4}$/)),
  invite: z
    .string()
    .trim()
    .regex(/^https:\/\/t\.me\/(?:joinchat\/|\+)[\w-]+$/),
  stars: z.string().regex(/^[1-9]\d{0,4}$/),
  icon: optional(z.string().regex(/^\d{1,24}$/)),
  photo: z.string().uuid(),
  buttons: z.string().max(65536).optional(),
  latitude: z
    .string()
    .trim()
    .min(1)
    .refine((v) => Math.abs(Number(v)) <= 90),
  longitude: z
    .string()
    .trim()
    .min(1)
    .refine((v) => Math.abs(Number(v)) <= 180),
  rights: z.string().max(800),
  grants: z.string().max(800),
  comment: z.string().max(128).optional(),
  media: z.string().min(1).max(8192),
};
export type Field = keyof typeof fields;
type Scope = 'all' | 'public' | 'group' | 'supergroup' | 'channel' | 'forum' | 'general' | 'direct';
type Spec = { section: Section; fields: Field[]; scope: Scope; right?: string; danger?: boolean };
function spec(
  section: Section,
  keys: Field[],
  scope: Scope = 'all',
  right?: string,
  danger = false,
): Spec {
  return { section, fields: keys, scope, right, danger };
}
const member = (keys: Field[], scope: Scope = 'public', right?: string, danger = false) =>
  spec('members', keys, scope, right, danger);
const invite = (keys: Field[], scope: Scope = 'public', danger = false) =>
  spec('invites', keys, scope, 'invite_users', danger);
const topic = (keys: Field[], general = false, right = 'manage_topics', danger = false) =>
  spec('topics', keys, general ? 'general' : 'forum', right, danger);
export const actions = {
  send: spec('send', []),
  react: spec('messages', ['message', 'reaction', 'big']),
  pin: spec('messages', ['message', 'silent'], 'all', 'pin'),
  unpin: spec('messages', ['message'], 'all', 'pin'),
  unpinAll: spec('messages', [], 'all', 'pin', true),
  editText: spec('messages', ['message', 'text', 'format', 'buttons']),
  editCaption: spec('messages', ['message', 'caption', 'format', 'buttons']),
  editMedia: spec('messages', ['message', 'media', 'caption', 'format', 'buttons']),
  editButtons: spec('messages', ['message', 'buttons']),
  stopPoll: spec('messages', ['message']),
  moveLocation: spec('messages', ['message', 'latitude', 'longitude']),
  stopLocation: spec('messages', ['message']),
  copyMany: spec('messages', ['source', 'ids', 'destination', 'silent', 'protect'], 'all', 'post'),
  forwardMany: spec(
    'messages',
    ['source', 'ids', 'destination', 'silent', 'protect'],
    'all',
    'post',
  ),
  removeReaction: spec('messages', ['message', 'user'], 'public', 'delete_messages', true),
  removeSenderReaction: spec('messages', ['message', 'sender'], 'public', 'delete_messages', true),
  deleteMessages: spec('messages', ['ids'], 'all', undefined, true),
  approvePost: spec('messages', ['message'], 'direct'),
  declinePost: spec('messages', ['message', 'comment'], 'direct', undefined, true),
  rename: spec('chat', ['title'], 'public', 'change_info'),
  describe: spec('chat', ['description'], 'public', 'change_info'),
  photo: spec('chat', ['photo'], 'public', 'change_info'),
  removePhoto: spec('chat', [], 'public', 'change_info', true),
  permissions: spec('chat', ['rights'], 'group', 'restrict_members', true),
  stickers: spec('chat', ['stickers'], 'supergroup', 'change_info'),
  removeStickers: spec('chat', [], 'supergroup', 'change_info', true),
  leave: spec('chat', [], 'public', undefined, true),
  administrators: member([]),
  inspect: member(['user']),
  approve: member(['user'], 'public', 'invite_users'),
  decline: member(['user'], 'public', 'invite_users', true),
  tag: member(['user', 'tag'], 'group', 'manage_tags'),
  ban: member(['user', 'minutes', 'revoke'], 'public', 'restrict_members', true),
  unban: member(['user'], 'public', 'restrict_members'),
  restrict: member(['user', 'rights', 'minutes'], 'supergroup', 'restrict_members', true),
  restore: member(['user'], 'supergroup', 'restrict_members'),
  promote: member(['user', 'grants'], 'public', 'promote_members', true),
  demote: member(['user'], 'public', 'promote_members', true),
  adminTitle: member(['user', 'tag'], 'supergroup', 'promote_members'),
  banSender: member(['sender'], 'public', 'restrict_members', true),
  unbanSender: member(['sender'], 'public', 'restrict_members'),
  createInvite: invite(['name', 'minutes', 'limit', 'approval']),
  editInvite: invite(['invite', 'name', 'minutes', 'limit', 'approval']),
  revokeInvite: invite(['invite'], 'public', true),
  replaceInvite: invite([], 'public', true),
  subscription: invite(['name', 'stars'], 'channel'),
  editSubscription: invite(['invite', 'name'], 'channel'),
  createTopic: topic(['title', 'icon']),
  editTopic: topic(['thread', 'title', 'icon']),
  closeTopic: topic(['thread']),
  openTopic: topic(['thread']),
  clearTopic: topic(['thread'], false, 'pin_messages', true),
  deleteTopic: topic(['thread'], false, 'delete_messages', true),
  editGeneral: topic(['title'], true),
  closeGeneral: topic([], true),
  openGeneral: topic([], true),
  hideGeneral: topic([], true),
  showGeneral: topic([], true),
  clearGeneral: topic([], true, 'pin_messages', true),
};
export type Action = keyof typeof actions;
export type Values = Partial<Record<Field, string>>;
export function visible(a: Action, c: ChatInfo) {
  if (c.type === 'group' && ['promote', 'demote', 'unban', 'banSender', 'unbanSender'].includes(a))
    return false;

  const scope = actions[a].scope;
  return (
    scope === 'all' ||
    (scope === 'public' && c.type !== 'private' && !c.direct) ||
    (scope === 'group' && ['group', 'supergroup'].includes(c.type) && !c.direct) ||
    (scope === 'forum' && c.forum) ||
    (scope === 'general' && c.forum && c.type === 'supergroup') ||
    (scope === 'direct' && c.direct) ||
    (scope === c.type && !c.direct)
  );
}
export function requiredRight(a: Action, c: ChatInfo) {
  if (c.direct || c.type === 'private' || c.role === 'creator') return;
  let right = actions[a].right;
  if (a === 'send' || right === 'post') right = c.type === 'channel' ? 'post_messages' : undefined;
  if (right === 'pin') right = c.type === 'channel' ? 'edit_messages' : 'pin_messages';
  if (right && !c.rights.includes(right)) return right;
}
export function checkFields(a: Action, v: Values, c: ChatInfo) {
  if (
    (v.destination && !c.forum && !c.direct) ||
    (c.direct && ['copyMany', 'forwardMany'].includes(a) && !v.destination)
  )
    return false;
  if (Object.keys(v).some((k) => !actions[a].fields.includes(k as Field))) return false;
  if (!actions[a].fields.every((k) => fields[k].safeParse(v[k]).success)) return false;
  if ((v.limit && v.approval === 'yes') || Number(v.stars) > 2500) return false;
  if (
    v.grants !== undefined &&
    (!v.grants ||
      v.grants
        .split(',')
        .some((k) => !adminRights(c.type === 'channel').includes(k) || !c.rights.includes(k)))
  )
    return false;
  return !v.rights || v.rights.split(',').every((k) => permissions.some((p) => p === k));
}
export const routing = z
  .object({
    reply: id.optional(),
    quote: z.string().min(1).max(1024).optional(),
    thread: id.optional(),
    live: z
      .string()
      .regex(/^\d+$/)
      .refine((v) => Number(v) >= 60 && Number(v) <= 86400)
      .optional(),
  })
  .strict();
export type Routing = z.infer<typeof routing>;
export function compatible(c: ChatInfo, content: Content, buttons: Buttons, r: Routing) {
  const kind = content.extra?.kind;
  if (
    (r.thread && !c.forum && !c.direct) ||
    (c.direct && !r.thread) ||
    (r.quote && !r.reply) ||
    (r.reply && kind === 'forward') ||
    (r.live && kind !== 'location')
  )
    return false;
  if (
    c.type === 'channel' &&
    (content.keyboard ||
      kind === 'game' ||
      (content.extra?.kind === 'poll' && content.extra.anonymous === false))
  )
    return false;
  if (c.type !== 'private' && (content.effect || buttons.flat().some((b) => b.web_app)))
    return false;
  return true;
}
