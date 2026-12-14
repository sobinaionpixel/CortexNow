import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service.js';

interface RecordInput {
  actorId: string;
  action: string;
  entityType: string;
  entityId: string;
  tenantId?: string | null;
  before?: unknown;
  after?: unknown;
  reason?: string | null;
}

@Injectable()
export class AuditLogService {
  constructor(private readonly prisma: PrismaService) {}

  async record(input: RecordInput) {
    await this.prisma.auditLog.create({
      data: {
        actorId: input.actorId,
        actorType: 'ADMIN',
        action: input.action,
        entityType: input.entityType,
        entityId: input.entityId,
        tenantId: input.tenantId ?? null,
        before: input.before === undefined ? undefined : (input.before ?? undefined),
        after: input.after === undefined ? undefined : (input.after ?? undefined),
        reason: input.reason ?? null,
      },
    });
  }

  async list(filters: { entityType?: string; tenantId?: string; action?: string } = {}) {
    const logs = await this.prisma.auditLog.findMany({
      where: {
        entityType: filters.entityType || undefined,
        tenantId: filters.tenantId || undefined,
        action: filters.action || undefined,
      },
      include: { actor: true, tenant: true },
      orderBy: { createdAt: 'desc' },
      take: 200,
    });

    return logs.map((log) => ({
      id: log.id.toString(),
      actor: log.actor?.name ?? 'System',
      action: log.action,
      entityType: log.entityType,
      entityId: log.entityId,
      schoolName: log.tenant?.name ?? null,
      before: log.before,
      after: log.after,
      reason: log.reason,
      createdAt: log.createdAt,
    }));
  }
}
