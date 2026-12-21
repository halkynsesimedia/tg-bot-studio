import 'reflect-metadata';
import { beforeAll, afterAll, describe, expect, it } from 'bun:test';
import { randomBytes, createHmac } from 'node:crypto';
import { Test } from '@nestjs/testing';
import { JwtService } from '@nestjs/jwt';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { ValidationPipe } from '@nestjs/common';
import { AuthController } from '../auth/auth.controller';
import { AuthService } from '../auth/auth.service';
import { SessionModel } from '../auth/session.model';
import { SseTicketService } from '../auth/sse-ticket.service';
import { BotAvatarService } from '../bots/bot-avatar.service';
import { BotsService } from '../bots/bots.service';
import { BotsController } from '../bots/bots.controller';
import { UploadsController } from '../uploads/uploads.controller';
import { UploadsService, UPLOAD_CHUNK_SIZE } from '../uploads/uploads.service';
import { WebhooksService } from '../modules/webhooks/webhooks.service';
import { WebhooksController } from '../modules/webhooks/webhooks.controller';
import { WebhookOutboxService } from '../modules/webhooks/webhook-outbox.service';
import { studioDb } from './helpers/studio-db';
import { configureHttp, corsOrigins, proxyTrust } from '../common/http-policy';
import { BODY_LIMITS, jsonPolicy } from '../common/interceptors/attachment-json.interceptor';
import { HttpExceptionFilter } from '../common/filters/http-exception.filter';

describe('production HTTP policy on loopback', () => {
  let app: NestExpressApplication,
    origin: string,
    state: Awaited<ReturnType<typeof studioDb>>,
    hooks: WebhooksService,
    uploads: UploadsService;
  const panel = 'https://panel.example.org';
  const key = randomBytes(32).toString('hex');
  beforeAll(async () => {
    state = await studioDb();
    await state.bot();
    const { db } = state;
    const auth = new AuthService(
      db,
      new SessionModel(db),
      new JwtService({ secret: randomBytes(32) }),
    );
    hooks = new WebhooksService(db, {
      getBot: () => ({ api: { sendMessage: async () => ({}) } }),
    } as never);
    uploads = new UploadsService(db);
    const testing = await Test.createTestingModule({
      controllers: [AuthController, BotsController, WebhooksController, UploadsController],
      providers: [
        { provide: AuthService, useValue: auth },
        SseTicketService,
        { provide: WebhooksService, useValue: hooks },
        { provide: UploadsService, useValue: uploads },
        { provide: WebhookOutboxService, useValue: {} },
        { provide: BotAvatarService, useValue: {} },
        {
          provide: BotsService,
          useValue: {
            findAll: () => [],
            importConfig: (_id: string, body: { title: string }) => ({ length: body.title.length }),
          },
        },
      ],
    }).compile();
    app = testing.createNestApplication<NestExpressApplication>({
      logger: false,
      bodyParser: false,
    });
    configureHttp(app, { NODE_ENV: 'production', TRUST_PROXY: '1', CORS_ORIGINS: panel });
    app.setGlobalPrefix('api');
    app.useGlobalFilters(new HttpExceptionFilter());
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    app.useGlobalGuards({
      canActivate: (ctx) => ctx.switchToHttp().getRequest().headers['x-fixture-access'] !== 'deny',
    });
    const old = process.env.ADMIN_MASTER_KEY;
    try {
      process.env.ADMIN_MASTER_KEY = key;
      await app.listen(0, '127.0.0.1');
    } finally {
      if (old === undefined) delete process.env.ADMIN_MASTER_KEY;
      else process.env.ADMIN_MASTER_KEY = old;
    }
    origin = await app.getUrl();
  });
  afterAll(async () => {
    await app?.close();
    await state?.close();
  });

  const post = (path: string, body: string, headers: Record<string, string> = {}) =>
    fetch(origin + '/api/' + path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...headers },
      body,
    });
  it('allows same-origin and non-browser clients and requires an exact production allowlist', async () => {
    expect(corsOrigins('', true).size).toBe(0);
    expect(proxyTrust()).toBe(false);
    for (const invalid of [
      '*',
      'http://panel.example.org',
      'https://*.example.org',
      'https://panel.example.org/extra',
    ])
      expect(() => corsOrigins(invalid, true)).toThrow();
    expect(corsOrigins('http://localhost:5173', false).size).toBe(1);
    for (const source of [undefined, origin, panel, 'https://elsewhere.example.org']) {
      const res = await fetch(origin + '/api/bots', { headers: source ? { Origin: source } : {} });
      expect(res.status).toBe(source === 'https://elsewhere.example.org' ? 403 : 200);
      expect(res.headers.get('access-control-allow-origin')).toBe(source === panel ? panel : null);
      await res.arrayBuffer();
    }
    const preflight = await fetch(origin + '/api/bots', {
      method: 'OPTIONS',
      headers: { Origin: panel, 'Access-Control-Request-Method': 'POST' },
    });
    expect(preflight.status).toBe(204);
    expect(preflight.headers.get('access-control-allow-credentials')).toBe('true');
  });
  it('uses the closest trusted hop for the lockout and marks HTTPS cookies Secure', async () => {
    await state.db.systemSetting.create({
      data: {
        key: 'login_throttle:192.0.2.8',
        value: JSON.stringify({ count: 5, lockedUntil: Date.now() + 60000 }),
      },
    });
    const login = (client: string) =>
      post('auth/login', JSON.stringify({ masterKey: key }), {
        'X-Forwarded-Proto': 'https',
        'X-Forwarded-For': '192.0.2.5, ' + client,
      });
    expect((await login('192.0.2.8')).status).toBe(429);
    await state.db.systemSetting.create({
      data: {
        key: 'login_throttle:192.0.2.9',
        value: JSON.stringify({ count: 1, lockedUntil: Date.now() - 7_200_000 }),
      },
    });
    const ok = await login('192.0.2.9');
    expect(ok.status).toBe(200);
    expect(await state.db.systemSetting.count({ where: { key: 'login_throttle:192.0.2.9' } })).toBe(
      0,
    );
    const cookie = ok.headers.get('set-cookie') ?? '';
    expect(['HttpOnly', 'SameSite=Strict', 'Secure'].every((v) => cookie.includes(v))).toBe(true);
    expect((await state.db.session.findFirst())?.ip).toBe('192.0.2.9');
  });
  it('parses large requests only after access control and retains the exact signed bytes', async () => {
    const body = JSON.stringify({ title: 'a'.repeat(300000) });
    expect((await post('auth/login', body)).status).toBe(413);
    expect((await post('bots/test/import', body, { 'x-fixture-access': 'deny' })).status).toBe(403);
    const imported = await post('bots/test/import', body);
    expect(imported.status).toBe(201);
    expect(await imported.json()).toEqual({ length: 300000 });
    expect((await post('bots/test/webhooks/endpoints', body)).status).toBe(413);
    const endpoint = await post(
      'bots/test/webhooks/endpoints',
      JSON.stringify({ url: 'https://example.org/?secret=x', events: ['order_paid'], secret: '' }),
    );
    expect(endpoint.status).toBe(201);
    const initial = (await endpoint.json()) as { secret: string };
    const reloaded = await fetch(origin + '/api/bots/test/webhooks/endpoints').then((r) =>
      r.text(),
    );
    expect(reloaded).toContain('order_paid');
    expect(reloaded).not.toContain(initial.secret);
    expect(reloaded).not.toContain('?secret');
    const inbound = await hooks.createInbound('test', { targetChatId: '123' });
    const raw = '{\n   "event" : "row"  }';
    const path = 'hooks/test/' + inbound.hookId;
    const headers = {
      'X-Webhook-Signature': createHmac('sha256', inbound.secret).update(raw).digest('hex'),
    };
    expect((await post(path, raw, headers)).status).toBe(200);
    expect((await post(path, JSON.stringify({ event: 'row' }), headers)).status).toBe(400);
    expect(
      (await post(path, JSON.stringify({ event: 'x'.repeat(BODY_LIMITS.webhook) }), headers))
        .status,
    ).toBe(413);
    expect(jsonPolicy('POST', '/api/bots/id/flows')).toBe('config');
    expect(jsonPolicy('PATCH', '/api/bots/id/autoresponders/id')).toBe('attachment');
  });
  it('preserves authenticated streaming at exactly 4 MiB and rejects an oversized chunk', async () => {
    const upload = await uploads.create({ size: UPLOAD_CHUNK_SIZE, fileName: 'test.bin' });
    const chunk = (size: number) =>
      fetch(origin + '/api/uploads/' + upload.id + '/chunk?offset=0', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/octet-stream' },
        body: new Uint8Array(size),
      });
    expect((await chunk(UPLOAD_CHUNK_SIZE + 1)).status).toBe(413);
    expect((await chunk(UPLOAD_CHUNK_SIZE)).status).toBe(200);
    expect((await uploads.get(upload.id)).complete).toBe(true);
  });
});
