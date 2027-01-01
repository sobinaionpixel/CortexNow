import { Controller, Get, Header, Logger, ServiceUnavailableException } from '@nestjs/common';
import { Public } from '@nestjs/authentication';
import { PrismaService } from '../prisma/prisma.service.js';

const DATABASE_TIMEOUT_MS = 3_000;

/** For uptime monitors and deploy checks. Says only whether the app can serve requests. */
@Controller('health')
export class HealthController {
  private readonly logger = new Logger(HealthController.name);

  constructor(private readonly prisma: PrismaService) {}

  @Get()
  @Public()
  @Header('Cache-Control', 'no-store')
  async check() {
    let timer: NodeJS.Timeout | undefined;
    try {
      await Promise.race([
        this.prisma.$queryRaw`SELECT 1`,
        new Promise((_, reject) => {
          timer = setTimeout(() => reject(new Error('timed out')), DATABASE_TIMEOUT_MS);
        }),
      ]);
      return { status: 'ok' };
    } catch (error) {
      // The reason goes to the server log only.
      this.logger.error(`Database check failed: ${error instanceof Error ? error.message : String(error)}`);
      throw new ServiceUnavailableException({ status: 'unavailable' });
    } finally {
      clearTimeout(timer);
    }
  }
}
