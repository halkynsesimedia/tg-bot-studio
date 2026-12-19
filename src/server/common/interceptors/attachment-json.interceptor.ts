import {
  Injectable,
  type CallHandler,
  type ExecutionContext,
  type NestInterceptor,
} from '@nestjs/common';
import { json, urlencoded, type Request, type Response } from 'express';
import { MAX_ATTACHMENT_BYTES } from '../utils/attachment-upload.util';

const MiB = 1024 * 1024;
export const BODY_LIMITS = {
  control: 16 * 1024,
  standard: 256 * 1024,
  webhook: MiB,
  config: 4 * MiB,
  import: 25 * MiB,
  // Compatibility with 50 MB base64 attachment writes plus metadata.
  attachment: Math.ceil(MAX_ATTACHMENT_BYTES / 3) * 4 + MiB,
} as const;

const parsers = {
  control: json({ limit: BODY_LIMITS.control }),
  standard: json({ limit: BODY_LIMITS.standard }),
  webhook: json({
    limit: BODY_LIMITS.webhook,
    inflate: false,
    verify: (req, _res, bytes) => {
      (req as Request & { rawBody?: Buffer }).rawBody = bytes;
    },
  }),
  config: json({ limit: BODY_LIMITS.config }),
  import: json({ limit: BODY_LIMITS.import }),
  attachment: json({ limit: BODY_LIMITS.attachment }),
  form: urlencoded({ limit: BODY_LIMITS.control, extended: false, parameterLimit: 100 }),
};

export function isAttachmentSaveRequest(method: string | undefined, url: string | undefined) {
  const path = url?.split('?', 1)[0] ?? '';
  const match = /^\/api\/bots\/[^/]+\/(?:autoresponders|scheduler\/posts)(?:\/([^/]+))?\/?$/i.exec(
    path,
  );
  if (!match) return false;
  return match[1] ? method === 'PATCH' : method === 'POST';
}

export function jsonPolicy(method: string, path: string): keyof typeof BODY_LIMITS {
  if (isAttachmentSaveRequest(method, path)) return 'attachment';
  if (/^\/api\/hooks\/[^/]+\/[^/]+\/?$/i.test(path) && method === 'POST') return 'webhook';
  if (/^\/api\/bots\/[^/]+\/import\/?$/i.test(path) && method === 'POST') return 'import';
  if (/^\/api\/(?:auth|uploads|health)(?:\/|$)/i.test(path)) return 'control';
  if (
    /^\/api\/(?:templates|bots\/[^/]+\/(?:flows|mini-apps|modules|ai-assistant\/docs|media|templates))(?:\/|$)/i.test(
      path,
    )
  )
    return 'config';
  return 'standard';
}

@Injectable()
export class RequestBodyInterceptor implements NestInterceptor {
  async intercept(context: ExecutionContext, next: CallHandler) {
    const http = context.switchToHttp();
    const req = http.getRequest<Request>();
    if (!['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method)) return next.handle();
    if (!req.is(['application/json', 'application/x-www-form-urlencoded'])) return next.handle();
    const parser = req.is('application/x-www-form-urlencoded')
      ? parsers.form
      : parsers[jsonPolicy(req.method, req.path)];
    await new Promise<void>((resolve, reject) => {
      parser(req, http.getResponse<Response>(), (error) => (error ? reject(error) : resolve()));
    });
    return next.handle();
  }
}
