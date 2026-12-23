import { Module } from '@nestjs/common';
import { EmailsModule } from '../emails/emails.module.js';
import { SettingsModule } from '../settings/settings.module.js';
import { CommonModule } from '../common/common.module.js';
import { PaymentsController } from './payments.controller.js';
import { PaymentsService } from './payments.service.js';
import { ReceiptsController } from './receipts.controller.js';
import { ReceiptsService } from './receipts.service.js';
import { ReceiptPdfService } from './receipt-pdf.service.js';

@Module({
  imports: [EmailsModule, SettingsModule, CommonModule],
  controllers: [PaymentsController, ReceiptsController],
  providers: [PaymentsService, ReceiptsService, ReceiptPdfService],
  exports: [PaymentsService, ReceiptsService],
})
export class PaymentsModule {}
