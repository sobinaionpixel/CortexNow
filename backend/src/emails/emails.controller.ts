import { BadRequestException, Body, Controller, Get, Param, Patch, Post, Query } from '@nestjs/common';
import { CurrentUser } from '@nestjs/authentication';
import type { EmailType } from '@prisma/client';
import type { AuthUser } from '../auth/credentials.service.js';
import { EmailLogsService } from './email-logs.service.js';
import { EmailTemplateDefinitionsService } from './email-templates.service.js';

@Controller()
export class EmailsController {
  constructor(
    private readonly emailLogs: EmailLogsService,
    private readonly templateDefinitions: EmailTemplateDefinitionsService,
  ) {}

  @Get('email-logs')
  list(@Query('status') status?: string) {
    return this.emailLogs.list(status);
  }

  @Get('email-templates')
  listTemplates() {
    return this.emailLogs.listTemplates();
  }

  @Get('email-templates/:type/preview')
  previewTemplate(@Param('type') type: EmailType) {
    return this.emailLogs.previewTemplate(type);
  }

  @Get('email-template-definitions')
  listTemplateDefinitions() {
    return this.templateDefinitions.list();
  }

  @Get('email-template-definitions/:id')
  getTemplateDefinition(@Param('id') id: string) {
    return this.templateDefinitions.getById(id);
  }

  @Patch('email-template-definitions/:id')
  updateTemplateDefinition(
    @Param('id') id: string,
    @Body()
    body: { name?: string; description?: string; subject?: string; body?: string; isActive?: boolean },
    @CurrentUser() user: AuthUser,
  ) {
    return this.templateDefinitions.update(id, body, user.id);
  }

  @Post('email-template-definitions/:id/preview')
  previewTemplateDefinition(@Param('id') id: string, @Body() body: { variables?: Record<string, string> }) {
    return this.templateDefinitions.preview(id, body?.variables);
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
