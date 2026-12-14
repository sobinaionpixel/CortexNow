import { Module } from '@nestjs/common';
import { EmailsModule } from '../emails/emails.module.js';
import { PaymentsController } from './payments.controller.js';
import { PaymentsService } from './payments.service.js';
import { ReceiptsController } from './receipts.controller.js';
import { ReceiptsService } from './receipts.service.js';

@Module({
  imports: [EmailsModule],
  controllers: [PaymentsController, ReceiptsController],
  providers: [PaymentsService, ReceiptsService],
})
export class PaymentsModule {}
