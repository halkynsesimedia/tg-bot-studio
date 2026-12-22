import { Logger } from '@nestjs/common';
import type { PrismaService } from '../database/prisma.service';
import type { NoticeKind } from './contract';

const logger = new Logger('Notifications');
type RuntimeNotice = Extract<
  NoticeKind,
  'raid' | 'nightClose' | 'nightRestore' | 'backupFailed' | 'updateAvailable' | 'botDeleted'
>;

/** Coalesce retries from workers without blocking their recovery when storage is unavailable. */
export async function recordRuntimeNotice(
  db: PrismaService,
  kind: RuntimeNotice,
  botId: string | null,
  detail: string,
) {
  const window =
    kind === 'updateAvailable' ? '-30 days' : kind === 'backupFailed' ? '-1 day' : '-1 hour';
  const label = detail.slice(0, 96);
  try {
    await db.$executeRaw`INSERT INTO studio_notifications(kind,bot_id,detail)
   SELECT ${kind},${botId},${label} WHERE NOT EXISTS (
     SELECT 1 FROM studio_notifications
     WHERE bot_id IS ${botId} AND kind=${kind} AND detail=${label} AND created_at>=datetime('now',${window})
   )`;
  } catch {
    logger.warn('Could not record ' + kind + ' notification');
  }
}
