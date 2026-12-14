import { Injectable } from '@nestjs/common';
import type { Prisma, SequenceType } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service.js';

type Client = PrismaService | Prisma.TransactionClient;

@Injectable()
export class NumberSequenceService {
  constructor(private readonly prisma: PrismaService) {}

  /** Atomically returns the next number for (type, scopeKey). Pass a transaction client to keep it inside a larger transaction. */
  async next(type: SequenceType, scopeKey: string, client: Client = this.prisma): Promise<number> {
    const seq = await client.numberSequence.upsert({
      where: { type_scopeKey: { type, scopeKey } },
      create: { type, scopeKey, lastValue: 1 },
      update: { lastValue: { increment: 1 } },
    });
    return seq.lastValue;
  }
}
