import type { NestExpressApplication } from '@nestjs/platform-express';
import type { Request, Response, NextFunction } from 'express';
import { RequestBodyInterceptor } from './interceptors/attachment-json.interceptor';

export function corsOrigins(value: string, production: boolean) {
  const origins = new Set<string>();
  for (const raw of value
    .split(',')
    .map((v) => v.trim())
    .filter(Boolean)) {
    if (!production && raw === '*') {
      origins.add('*');
      continue;
    }
    const invalid = () =>
      new Error('CORS_ORIGINS must contain exact HTTPS origins without paths or wildcards');
    let parsed: URL;
    try {
      parsed = new URL(raw);
    } catch {
      throw invalid();
    }
    if (
      raw.includes('*') ||
      parsed.username ||
      parsed.password ||
      parsed.pathname !== '/' ||
      parsed.search ||
      parsed.hash ||
      !['https:', 'http:'].includes(parsed.protocol) ||
      (production && parsed.protocol !== 'https:') ||
      !/^https?:\/\/[^/?#\\\s]+\/?$/i.test(raw)
    )
      throw invalid();
    origins.add(parsed.origin);
  }
  return origins;
}

export function proxyTrust(raw = ''): number | string | false {
  const value = raw.trim();
  if (!value || value === '0' || value === 'false') return false;
  if (/^[1-9]\d?$/.test(value)) return Number(value);
  if (['true', '*'].includes(value) || value.split(',').some((part) => part.trim().endsWith('/0')))
    throw new Error('Set an explicit proxy hop count or a trusted proxy subnet in TRUST_PROXY');
  // Express validates individual IP addresses, named subnets and CIDRs at boot.
  return value;
}

export function configureHttp(app: NestExpressApplication, env: NodeJS.ProcessEnv = process.env) {
  const production = env.NODE_ENV === 'production';
  const allowed = corsOrigins(env.CORS_ORIGINS ?? '', production);
  app.getHttpAdapter().getInstance().set('trust proxy', proxyTrust(env.TRUST_PROXY));
  if (production) {
    app.use((req: Request, res: Response, next: NextFunction) => {
      const origin = req.headers.origin;
      if (!origin || !/^\/api(?:\/|$)/i.test(req.path) || allowed.has(origin)) return next();
      if (origin === `${req.protocol}://${req.get('host')}`) return next();
      res.status(403).json({ statusCode: 403, code: 'FORBIDDEN', message: 'Origin not allowed' });
    });
  }
  if (allowed.size) {
    app.enableCors({
      origin: (origin: string | undefined, done: (error: Error | null, ok?: boolean) => void) =>
        done(null, !!origin && (allowed.has(origin) || allowed.has('*'))),
      credentials: true,
    });
  }
  // All body parsing happens after guards and before DTO pipes. Binary chunks remain streams.
  app.useGlobalInterceptors(new RequestBodyInterceptor());
}
