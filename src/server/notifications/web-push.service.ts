import { Injectable } from '@nestjs/common';
import { createHash, createPublicKey } from 'node:crypto';
import { generateRequestDetails, generateVAPIDKeys } from 'web-push';
import { z } from 'zod';
import { DataKeysService } from '../database/data-keys.service';
import { PrismaService } from '../database/prisma.service';
import { sealSecret, openSecret } from '../common/utils/secret-box.util';
import { isCurrentOperator } from '../operator-client/operator-access';
import { DeliveryProblem, appOrigin, type Target, type Payload } from './policy';

// Only provider-controlled origins. No arbitrary URL, port, redirect or proxy supplied by a subscriber.
export function provider(value: string) {
  try {
    const u = new URL(value);
    return (
      u.protocol === 'https:' &&
      !u.username &&
      !u.password &&
      !u.port &&
      !u.hash &&
      /^(?:fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|(?:[a-z0-9-]+\.)*push\.apple\.com|(?:[a-z0-9-]+\.)+notify\.windows\.com)$/.test(
        u.hostname,
      )
    );
  } catch {
    return false;
  }
}
export const subscription = z
  .object({
    endpoint: z.string().max(3072).refine(provider),
    expirationTime: z.number().nullable().optional(),
    keys: z.object({
      auth: z.string().regex(/^[\w-]{22}$/),
      p256dh: z
        .string()
        .regex(/^[\w-]{87}$/)
        .refine((v) => {
          try {
            const k = Buffer.from(v, 'base64url');
            if (k[0] !== 4) return false;
            createPublicKey({
              format: 'jwk',
              key: {
                kty: 'EC',
                crv: 'P-256',
                x: k.subarray(1, 33).toString('base64url'),
                y: k.subarray(33).toString('base64url'),
              },
            });
            return true;
          } catch {
            return false;
          }
        }),
    }),
  })
  .strict();
export const deviceKey = (url: string) => 'push/' + createHash('sha256').update(url).digest('hex');
export function grantActive(g: Target['grant']) {
  return (
    !!g &&
    (g.persistent || g.expires.getTime() > Date.now()) &&
    (g.owner === 'master' || isCurrentOperator(Number(g.owner), g.fingerprint || ''))
  );
}
@Injectable()
export class WebPushService {
  constructor(
    private db: PrismaService,
    private keys: DataKeysService,
  ) {}
  seal(value: unknown) {
    const { key, id } = this.keys.store.current('push');
    return id + '.' + sealSecret(JSON.stringify(value), key.toString('base64'));
  }
  private unpack(value: string) {
    try {
      const [id, body] = value.split('.');
      return JSON.parse(
        openSecret(body, this.keys.store.get('push', id).toString('base64')),
      ) as unknown;
    } catch {
      throw new DeliveryProblem('keys', 'blocked');
    }
  }
  sameInstallation(sealed: string, supplied: z.infer<typeof subscription>) {
    const saved = subscription.parse(this.unpack(sealed));
    return (
      saved.endpoint === supplied.endpoint &&
      saved.keys.p256dh === supplied.keys.p256dh &&
      saved.keys.auth === supplied.keys.auth
    );
  }
  async vapid() {
    const key = 'notification_vapid_v1';
    let row = await this.db.systemSetting.findUnique({ where: { key } });
    if (!row) {
      if (await this.db.pushSubscription.count()) throw new DeliveryProblem('keys', 'blocked');
      row = await this.db.systemSetting.upsert({
        where: { key },
        update: {},
        create: { key, value: this.seal(generateVAPIDKeys()) },
      });
    }
    return z
      .object({ publicKey: z.string(), privateKey: z.string() })
      .parse(this.unpack(row.value));
  }
  async prepare(t: Target, payload: Payload) {
    if (!t.push || !grantActive(t.grant)) throw new DeliveryProblem('expired', 'cancelled');
    const data = subscription.parse(this.unpack(t.push.sealed));
    const subject = process.env.WEB_PUSH_SUBJECT || appOrigin();
    if (!/^(mailto:[^@\s]+@[^@\s]+|https:\/\/[^\s]+)$/.test(subject))
      throw new DeliveryProblem('contact', 'failed');
    const request = generateRequestDetails(data, JSON.stringify(payload), {
      TTL: 3600,
      vapidDetails: {
        ...(await this.vapid()),
        subject,
      },
    });
    if (!provider(request.endpoint) || request.endpoint !== data.endpoint)
      throw new DeliveryProblem('provider', 'blocked');
    // A logout, targeted revocation or a support deletion can race rendering.
    const current = await this.db.notificationTarget.findFirst({
      where: { id: t.id, version: t.version, enabled: true },
      include: { grant: true },
    });
    if (!grantActive(current?.grant ?? null)) throw new DeliveryProblem('changed', 'cancelled');
    return async () => {
      const response = await fetch(data.endpoint, {
        method: 'POST',
        headers: new Headers(
          Object.entries(request.headers).map(([k, v]) => [k, String(v)] as [string, string]),
        ),
        body: new Uint8Array(request.body!),
        signal: AbortSignal.timeout(15000),
        redirect: 'manual',
      });
      await response.body?.cancel();
      if (response.ok) return 'accepted';
      if ([404, 410].includes(response.status)) throw new DeliveryProblem('expired', 'blocked');
      if (response.status === 429) {
        const raw = response.headers.get('retry-after');
        throw new DeliveryProblem(
          'rate',
          'retry',
          Math.max(1, Number(raw) || (Date.parse(raw || '') - Date.now()) / 1000 || 60),
        );
      }
      throw new DeliveryProblem('provider', response.status >= 500 ? 'unknown' : 'failed');
    };
  }
}
