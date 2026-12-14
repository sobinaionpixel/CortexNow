import { Controller, Get, Query } from '@nestjs/common';
import { AuditLogService } from '../common/audit-log.service.js';

@Controller('audit-logs')
export class AuditController {
  constructor(private readonly auditLog: AuditLogService) {}

  @Get()
  list(@Query('entityType') entityType?: string, @Query('tenantId') tenantId?: string, @Query('action') action?: string) {
    return this.auditLog.list({ entityType, tenantId, action });
  }
}
