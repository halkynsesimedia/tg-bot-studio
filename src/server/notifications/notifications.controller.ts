import {
  BadRequestException,
  Body,
  Controller,
  Get,
  HttpCode,
  Post,
  Query,
  UnauthorizedException,
  Header,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { CurrentSession } from '../common/decorators/current-session.decorator';
import { PrismaService } from '../database/prisma.service';
import { categories, eventCategory, type NoticeKind, type Summary, type Inbox } from './contract';

type Viewer = { sessionId: string };
const querySchema = z
  .object({
    before: z.coerce.number().int().positive().max(2147483647).optional(),
    category: z.enum(categories).optional(),
    botId: z.string().min(1).max(128).optional(),
  })
  .strict();
const receipt = z.object({ through: z.number().int().nonnegative().max(2147483647) }).strict();
const limit = 30;
async function counts(db: Prisma.TransactionClient, sessionId: string): Promise<Summary> {
  const [row] = await db.$queryRaw<{ seen: bigint; latest: bigint; unread: bigint }[]>`
    SELECT s.notification_cursor AS seen,
      (SELECT coalesce(max(id),0) FROM studio_notifications) AS latest,
      (SELECT count(*) FROM studio_notifications WHERE id>s.notification_cursor) AS unread
    FROM sessions s WHERE s.id=${sessionId} AND s.is_revoked=0`;
  if (!row) throw new UnauthorizedException();
  return { seen: Number(row.seen), latest: Number(row.latest), unread: Number(row.unread) };
}

@Controller('notifications')
export class NotificationsController {
  constructor(private readonly db: PrismaService) {}
  @Get('summary')
  @Header('Cache-Control', 'private, no-store')
  summary(@CurrentSession() session: Viewer) {
    return counts(this.db, session.sessionId);
  }

  @Get()
  @Header('Cache-Control', 'private, no-store')
  async list(@CurrentSession() session: Viewer, @Query() query: unknown): Promise<Inbox> {
    const parsed = querySchema.safeParse(query);
    if (!parsed.success) throw new BadRequestException('Invalid notification filters');
    const { category, botId, before } = parsed.data;
    return this.db.$transaction(async (tx) => {
      const summary = await counts(tx, session.sessionId);
      const kinds = (Object.keys(eventCategory) as NoticeKind[]).filter(
        (k) => !category || eventCategory[k] === category,
      );
      const rows = await tx.studioNotification.findMany({
        where: { kind: { in: kinds }, botId, ...(before && { id: { lt: before } }) },
        orderBy: { id: 'desc' },
        take: limit + 1,
        include: { bot: { select: { name: true } } },
      });
      const more = rows.length > limit;
      if (more) rows.pop();
      // Resolve sender metadata only while the underlying support record still exists.
      const messages = rows.flatMap((n) => (n.kind === 'support' && n.ref ? [n.ref] : []));
      const senders = new Map(
        (messages.length
          ? await tx.supportMessage.findMany({
              where: { id: { in: messages } },
              select: { id: true, telegramId: true, senderName: true, botId: true },
            })
          : []
        ).map((m) => [m.id, m]),
      );
      const items = rows.map((n) => {
        const msg = n.kind === 'support' && n.ref ? senders.get(n.ref) : undefined;
        const person = msg && msg.botId === n.botId ? msg : undefined;
        return {
          id: n.id,
          kind: n.kind as NoticeKind,
          botId: n.botId,
          botName: n.bot?.name ?? null,
          ref: n.kind === 'support' ? (person?.telegramId.toString() ?? null) : n.ref,
          detail: person?.senderName?.slice(0, 80) || person?.telegramId.toString() || n.detail,
          createdAt: n.createdAt.toISOString(),
        };
      });
      return { ...summary, items, next: more ? items[items.length - 1].id : null };
    });
  }

  // A slow tab must neither rewind the cursor nor acknowledge events newer than its response.
  @Post('seen')
  @HttpCode(200)
  @Header('Cache-Control', 'private, no-store')
  async seen(@CurrentSession() session: Viewer, @Body() body: unknown) {
    const parsed = receipt.safeParse(body);
    if (!parsed.success) throw new BadRequestException('Invalid notification cursor');
    const { through } = parsed.data;
    await this.db.$executeRaw`UPDATE sessions SET notification_cursor = max(notification_cursor,
        min(${through},coalesce((SELECT seq FROM sqlite_sequence WHERE name='studio_notifications'),0)))
      WHERE id=${session.sessionId} AND is_revoked=0 AND notification_cursor<${through}`;
    return counts(this.db, session.sessionId);
  }
}
