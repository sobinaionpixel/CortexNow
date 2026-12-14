import { BadRequestException, Body, Controller, Get, Param, Post, Query } from '@nestjs/common';
import { EmailLogsService } from './email-logs.service.js';

@Controller()
export class EmailsController {
  constructor(private readonly emailLogs: EmailLogsService) {}

  @Get('email-logs')
  list(@Query('status') status?: string) {
    return this.emailLogs.list(status);
  }

  @Get('email-logs/overdue-reminders')
  overdue() {
    return this.emailLogs.listOverdueForReminders();
  }

  @Post('email-logs/reminders/:invoiceId')
  async sendReminder(@Param('invoiceId') invoiceId: string, @Body() _body: unknown) {
    try {
      return await this.emailLogs.sendReminder(invoiceId);
    } catch (err) {
      throw new BadRequestException(err instanceof Error ? err.message : 'Could not send this reminder.');
    }
  }
}
