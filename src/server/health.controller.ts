import { Controller, Get, Header, ServiceUnavailableException } from '@nestjs/common';
import { Public } from './common/decorators/public.decorator';
import { PrismaService } from './database/prisma.service';

/** Docker and external monitors must reach the API and its database. */
@Controller('health')
export class HealthController {
  private readonly startedAt = Date.now();
  constructor(private readonly prisma: PrismaService) {}

  @Public()
  @Get()
  @Header('Cache-Control', 'no-store')
  async check() {
    try {
      // An empty installation is healthy. Never expose a row, a path or an ORM error.
      await this.prisma.$queryRaw`SELECT 1 FROM bots LIMIT 1`;
    } catch {
      throw new ServiceUnavailableException('Studio storage unavailable');
    }
    return {
      status: 'ok',
      uptimeSeconds: Math.floor((Date.now() - this.startedAt) / 1000),
      timestamp: new Date().toISOString(),
    };
  }
}
