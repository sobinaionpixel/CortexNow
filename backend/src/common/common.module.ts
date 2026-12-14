import { Global, Module } from '@nestjs/common';
import { NumberSequenceService } from './number-sequence.service.js';
import { AuditLogService } from './audit-log.service.js';

@Global()
@Module({
  providers: [NumberSequenceService, AuditLogService],
  exports: [NumberSequenceService, AuditLogService],
})
export class CommonModule {}
