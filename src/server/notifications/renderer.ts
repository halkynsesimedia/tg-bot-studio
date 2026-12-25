import type { NotificationDelivery, StudioNotification } from '@prisma/client';
import type { PrismaService } from '../database/prisma.service';
import { labels } from './labels';
import { eventCategory, type NoticeKind, type Notice } from './contract';
import { DeliveryProblem, readPrefs, type Payload, type Target } from './policy';

function clean(s: string) {
  return s
    .replace(/[\u202a-\u202e\u2066-\u2069]/g, '')
    .replace(/\b\d{6,12}:[\w-]{25,}\b/g, '•••')
    .replace(/(?:password|parola|token|secret|authorization)\s*[:=]\s*\S+/gi, '•••')
    .replace(/\s+/g, ' ')
    .trim();
}
export function localized(lang: string) {
  return Object.hasOwn(labels, lang) ? labels[lang as keyof typeof labels] : labels.en;
}
const gone = () => new DeliveryProblem('source', 'cancelled');
export async function resolveEvent(db: PrismaService, id: number) {
  const e = await db.studioNotification.findUnique({
    where: { id },
    include: { bot: { select: { name: true } } },
  });
  if (!e || !Object.hasOwn(eventCategory, e.kind)) throw gone();
  const message =
    e.kind === 'support' && e.ref
      ? await db.supportMessage.findFirst({
          where: { id: e.ref, botId: e.botId ?? '', direction: 'in' },
          select: {
            telegramId: true,
            senderName: true,
            messageText: true,
            mediaType: true,
          },
        })
      : null;
  if (e.kind === 'support' && (!message || message.mediaType === 'deleted')) throw gone();
  const item: Notice = {
    id,
    kind: e.kind as NoticeKind,
    botId: e.botId,
    botName: e.bot?.name ?? null,
    ref: message ? String(message.telegramId) : e.ref,
    detail: message ? message.senderName : e.detail,
    createdAt: e.createdAt.toISOString(),
  };
  return { item, message, messageId: e.ref };
}
function allowed(t: Target, e: StudioNotification) {
  const { events, bots } = readPrefs(t);
  return (
    events.includes(e.kind as NoticeKind) && (!bots.length || (!!e.botId && bots.includes(e.botId)))
  );
}
export async function digestRows(db: PrismaService, id: string, t: Target) {
  const digest = await db.notificationDigest.findFirst({
    where: { id, targetId: t.id, version: t.version },
    include: { items: { include: { event: { include: { bot: { select: { name: true } } } } } } },
  });
  if (!digest) throw gone();
  const events = digest.items.map((i) => i.event).filter((e) => allowed(t, e));
  if (!events.length) throw gone();
  return { events, digest };
}
export async function renderDelivery(
  db: PrismaService,
  t: Target,
  d: NotificationDelivery,
): Promise<Payload> {
  const l = localized(t.lang);
  const time = (date: Date) =>
    date.toLocaleString(t.lang, {
      timeZone: readPrefs(t).quiet.zone,
      dateStyle: 'short',
      timeStyle: 'short',
    });
  const payload: Payload = {
    title: 'TG Bot Studio',
    body: l.test,
    open: '/notifications/open/' + d.id,
    label: l.open,
    id: d.id,
  };
  if (d.kind === 'test') return { ...payload, open: '/notifications?tab=' + t.type };
  const source = d.source.split('/')[1];
  if (d.kind === 'digest') {
    const { events, digest } = await digestRows(db, source, t);
    const groups = new Map<string, number>();
    for (const e of events) {
      const name = (e.bot?.name ?? 'Studio') + ' · ' + l[e.kind as NoticeKind];
      groups.set(name, (groups.get(name) ?? 0) + 1);
    }
    const senders = await db.$queryRaw<
      { total: bigint }[]
    >`SELECT count(*) total FROM (SELECT DISTINCT m.bot_id,m.telegram_id FROM notification_digest_items i JOIN studio_notifications n ON i.eventId=n.id JOIN support_messages m ON n.ref=m.id AND n.bot_id=m.bot_id WHERE i.digestId=${source} AND n.kind='support')`;
    payload.title = l.digest + ' · ' + events.length;
    payload.body = [
      time(digest.start) + ' – ' + time(digest.until),
      ...Array.from(groups, ([k, v]) => clean(k) + ' × ' + v),
      ...(Number(senders[0].total) ? [l.people + ' · ' + senders[0].total] : []),
    ].join('\n');
  } else {
    const { item: e, message: m } = await resolveEvent(db, Number(source));
    if (e.kind !== d.kind || e.botId !== d.botId) throw gone();
    payload.title = clean((e.botName ?? 'Studio') + ' · ' + l[e.kind]).slice(0, 120);
    const lines = [time(new Date(e.createdAt))];
    if (m) {
      const user = await db.botUser.findUnique({
        where: { botId_telegramId: { botId: e.botId!, telegramId: m.telegramId } },
        select: { username: true },
      });
      const username = user?.username ? '@' + user.username : '';
      lines.push(
        clean([m.senderName, username, String(m.telegramId)].filter(Boolean).join(' · ')),
        clean(m.messageText || m.mediaType || ''),
      );
      payload.label = l.chat;
      payload.read = l.read;
    } else {
      if (e.detail) lines.push(clean(e.detail));
      if (['paid', 'review', 'refund'].includes(e.kind)) payload.label = l.payment;
      if (eventCategory[e.kind] === 'security') payload.label = l.security;
      if (e.kind === 'webhookFailed') payload.label = l.deliveries;
    }
    payload.body = lines.join('\n');
  }
  const limit = t.push ? 3000 : 3800;
  if (Buffer.byteLength(JSON.stringify(payload)) > limit) {
    const body = Array.from(payload.body);
    while (body.length && Buffer.byteLength(JSON.stringify(payload)) > limit) {
      body.splice(-Math.max(1, Math.floor(body.length / 8)));
      payload.body = body.join('') + '…';
    }
  }
  return payload;
}
