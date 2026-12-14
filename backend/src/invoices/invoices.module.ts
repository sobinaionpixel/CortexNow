import { Module } from '@nestjs/common';
import { EmailsModule } from '../emails/emails.module.js';
import { SettingsModule } from '../settings/settings.module.js';
import { ProformasController } from './proformas.controller.js';
import { ProformasService } from './proformas.service.js';
import { InvoicesController } from './invoices.controller.js';
import { InvoicesService } from './invoices.service.js';

@Module({
  imports: [EmailsModule, SettingsModule],
  controllers: [ProformasController, InvoicesController],
  providers: [ProformasService, InvoicesService],
  exports: [InvoicesService],
})
export class InvoicesModule {}
