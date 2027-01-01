import { Module } from '@nestjs/common';
import { SettingsModule } from '../settings/settings.module.js';
import { EmailsController } from './emails.controller.js';
import { EmailLogsService } from './email-logs.service.js';
import { MailService } from './mail.service.js';
import { EmailTemplateDefinitionsService } from './email-templates.service.js';
import { ReminderScheduleService } from './reminder-schedule.service.js';

@Module({
  imports: [SettingsModule],
  controllers: [EmailsController],
  providers: [EmailLogsService, MailService, EmailTemplateDefinitionsService, ReminderScheduleService],
  exports: [MailService, EmailTemplateDefinitionsService],
})
export class EmailsModule {}
