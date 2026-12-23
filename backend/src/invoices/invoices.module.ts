import { Module } from '@nestjs/common';
import { EmailsModule } from '../emails/emails.module.js';
import { SettingsModule } from '../settings/settings.module.js';
import { ProformasController } from './proformas.controller.js';
import { ProformasService } from './proformas.service.js';
import { InvoicesController } from './invoices.controller.js';
import { InvoicesService } from './invoices.service.js';
import { InvoicePdfService } from './invoice-pdf.service.js';
import { PublicInvoicesController } from './public-invoices.controller.js';
import { ReceiptPdfService } from '../payments/receipt-pdf.service.js';
import { PaymentGatewaysModule } from '../payment-gateways/payment-gateways.module.js';

@Module({
  imports: [EmailsModule, SettingsModule, PaymentGatewaysModule],
  controllers: [ProformasController, InvoicesController, PublicInvoicesController],
  providers: [ProformasService, InvoicesService, InvoicePdfService, ReceiptPdfService],
  exports: [InvoicesService],
})
export class InvoicesModule {}
