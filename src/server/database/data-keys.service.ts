import { Injectable, Logger, type OnModuleInit } from '@nestjs/common';
import { PrismaService } from './prisma.service';
import { StudioKeys } from './studio-keys';

@Injectable()
export class DataKeysService implements OnModuleInit {
  readonly store = new StudioKeys();
  private readonly logger = new Logger(DataKeysService.name);
  constructor(private readonly prisma: PrismaService) {}

  async onModuleInit() {
    const { total, migrated, unavailable } = await this.migrateSessions();
    if (migrated) this.logger.log(`Migrated and verified ${migrated} of ${total} scan sessions`);
    if (unavailable)
      this.logger.warn(
        `${unavailable} scan sessions cannot be opened. Restore the previous keys or reconnect these accounts.`,
      );
  }

  /** Verify every rewritten session in the same transaction. Never overwrite an unreadable row. */
  async migrateSessions() {
    return this.prisma.$transaction(
      async (tx) => {
        const fields = { id: true, sessionEnc: true };
        const rows = await tx.scanAccount.findMany({ select: fields });
        let migrated = 0,
          unavailable = 0;
        for (const row of rows) {
          let plain: string;
          try {
            plain = this.store.openSession(row.sessionEnc);
          } catch {
            unavailable++;
            continue;
          }
          const { id } = this.store.current('session');
          if (row.sessionEnc.startsWith(`v2:${id}:`)) continue;
          const sessionEnc = this.store.sealSession(plain);
          const updated = await tx.scanAccount.update({
            where: { id: row.id, sessionEnc: row.sessionEnc },
            data: { sessionEnc },
            select: fields,
          });
          if (this.store.openSession(updated.sessionEnc) !== plain)
            throw new Error('Session migration did not verify');
          migrated++;
        }
        if ((await tx.scanAccount.count()) !== rows.length)
          throw new Error('Session count changed during migration');
        return { total: rows.length, migrated, unavailable, verified: rows.length - unavailable };
      },
      { timeout: 30000 },
    );
  }
}
