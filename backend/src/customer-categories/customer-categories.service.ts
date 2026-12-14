import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service.js';
import { AuditLogService } from '../common/audit-log.service.js';

interface CategoryInput {
  name: string;
  description?: string | null;
}

@Injectable()
export class CustomerCategoriesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditLog: AuditLogService,
  ) {}

  async list() {
    const categories = await this.prisma.customerCategory.findMany({
      orderBy: { name: 'asc' },
      include: { _count: { select: { tenants: true } } },
    });
    return categories.map((c) => ({
      id: c.id,
      name: c.name,
      description: c.description,
      customerCount: c._count.tenants,
      createdAt: c.createdAt,
    }));
  }

  async create(input: CategoryInput, adminId?: string) {
    if (!input.name?.trim()) throw new BadRequestException('A category name is required.');

    const existing = await this.prisma.customerCategory.findUnique({ where: { name: input.name.trim() } });
    if (existing) throw new BadRequestException('A category with this name already exists.');

    const category = await this.prisma.customerCategory.create({
      data: { name: input.name.trim(), description: input.description?.trim() || null },
    });

    if (adminId) {
      await this.auditLog.record({
        actorId: adminId,
        action: 'CUSTOMER_CATEGORY_CREATED',
        entityType: 'CustomerCategory',
        entityId: category.id,
        after: { name: category.name, description: category.description },
      });
    }

    return category;
  }

  async update(id: string, input: CategoryInput, adminId?: string) {
    const existing = await this.prisma.customerCategory.findUnique({ where: { id } });
    if (!existing) throw new NotFoundException('Category not found.');
    if (!input.name?.trim()) throw new BadRequestException('A category name is required.');

    const nameTaken = await this.prisma.customerCategory.findUnique({ where: { name: input.name.trim() } });
    if (nameTaken && nameTaken.id !== id) {
      throw new BadRequestException('A category with this name already exists.');
    }

    const updated = await this.prisma.customerCategory.update({
      where: { id },
      data: { name: input.name.trim(), description: input.description?.trim() || null },
    });

    if (adminId) {
      await this.auditLog.record({
        actorId: adminId,
        action: 'CUSTOMER_CATEGORY_UPDATED',
        entityType: 'CustomerCategory',
        entityId: id,
        before: { name: existing.name, description: existing.description },
        after: { name: updated.name, description: updated.description },
      });
    }

    return updated;
  }

  async remove(id: string, adminId?: string) {
    const existing = await this.prisma.customerCategory.findUnique({
      where: { id },
      include: { _count: { select: { tenants: true } } },
    });
    if (!existing) throw new NotFoundException('Category not found.');
    if (existing._count.tenants > 0) {
      throw new BadRequestException(
        `Cannot delete this category — ${existing._count.tenants} customer(s) are still assigned to it.`,
      );
    }

    await this.prisma.customerCategory.delete({ where: { id } });

    if (adminId) {
      await this.auditLog.record({
        actorId: adminId,
        action: 'CUSTOMER_CATEGORY_DELETED',
        entityType: 'CustomerCategory',
        entityId: id,
        before: { name: existing.name, description: existing.description },
      });
    }

    return { id };
  }
}
