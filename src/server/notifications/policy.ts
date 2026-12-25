import { z } from 'zod';
import type { Prisma } from '@prisma/client';
import { kinds, type NoticeKind } from './contract';
import { isValidTimeZone } from '../common/utils/tz.util';

export const includeTarget = {
  route: true,
  schedule: true,
  telegram: true,
  push: true,
  grant: true,
} as const;
export type Target = Prisma.NotificationTargetGetPayload<{ include: typeof includeTarget }>;
const clock = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
const events = z
  .array(z.enum(kinds as [NoticeKind, ...NoticeKind[]]))
  .max(kinds.length)
  .transform((a) => [...new Set(a)]);
export const preferences = z
  .object({
    events,
    bots: z.array(z.string().min(1).max(128)).max(500),
    quiet: z
      .object({
        enabled: z.boolean(),
        days: z.array(z.number().int().min(0).max(6)).min(1).max(7),
        start: clock,
        end: clock,
        zone: z.string().max(80).refine(isValidTimeZone),
        exceptions: events,
        digest: z.boolean(),
      })
      .strict()
      .refine((q) => q.start !== q.end),
  })
  .strict();
export const destination = z
  .object({
    chatId: z
      .string()
      .regex(/^-[1-9]\d{0,15}$/)
      .refine((v) => Number.isSafeInteger(Number(v))),
    topic: z.number().int().min(0).max(2147483647),
    sender: z.string().min(1).max(128),
  })
  .strict();
export function readPrefs(t: Target) {
  return preferences.parse({
    bots: JSON.parse(t.route!.bots),
    events: JSON.parse(t.route!.events),
    quiet: JSON.parse(t.schedule!.rules),
  });
}
export class DeliveryProblem extends Error {
  constructor(
    readonly code: string,
    readonly state: 'retry' | 'blocked' | 'failed' | 'cancelled' | 'unknown',
    readonly seconds = 15,
  ) {
    super(code);
  }
}
export { quietPeriod } from './quiet';
export type Payload = {
  title: string;
  body: string;
  open: string;
  label: string;
  read?: string;
  id: string;
};
export const appOrigin = () => {
  try {
    const u = new URL(process.env.APP_URL || '');
    if (u.protocol === 'https:' && !u.username && !u.password) return u.origin;
  } catch {
    /* not configured */
  }
  return '';
};
