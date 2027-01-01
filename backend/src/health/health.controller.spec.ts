import { ServiceUnavailableException } from '@nestjs/common';
import type { PrismaService } from '../prisma/prisma.service.js';
import { HealthController } from './health.controller.js';

const controller = (query: () => Promise<unknown>) => new HealthController({ $queryRaw: query } as unknown as PrismaService);

describe('health check', () => {
  it('reports ok when the database answers', async () => {
    await expect(controller(async () => [1]).check()).resolves.toEqual({ status: 'ok' });
  });

  it('returns 503 without repeating the database error', async () => {
    const failure = await controller(async () => {
      throw new Error("Access denied for user 'secret'@'10.0.0.1'");
    }).check().catch((e: unknown) => e);
    expect(failure).toBeInstanceOf(ServiceUnavailableException);
    expect((failure as ServiceUnavailableException).getStatus()).toBe(503);
    expect((failure as ServiceUnavailableException).getResponse()).toEqual({ status: 'unavailable' });
  });

  it('returns 503 when the database does not answer in time', async () => {
    vi.useFakeTimers();
    const result = controller(() => new Promise(() => {})).check().catch((e: unknown) => e);
    await vi.advanceTimersByTimeAsync(3_000);
    expect(await result).toBeInstanceOf(ServiceUnavailableException);
    vi.useRealTimers();
  });
});
