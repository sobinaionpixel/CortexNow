import { Body, Controller, Get, Param, Post } from '@nestjs/common';
import { CurrentUser } from '@nestjs/authentication';
import type { CountChangeScope } from '@prisma/client';
import type { AuthUser } from '../auth/credentials.service.js';
import { SubscriptionsService } from './subscriptions.service.js';

@Controller()
export class SubscriptionsController {
  constructor(private readonly subscriptions: SubscriptionsService) {}

  @Get('subscriptions')
  list() {
    return this.subscriptions.list();
  }

  @Post('subscriptions')
  create(@Body() body: Parameters<SubscriptionsService['create']>[0], @CurrentUser() user: AuthUser) {
    return this.subscriptions.create(body, user.id);
  }

  @Get('count-changes')
  listCountChanges() {
    return this.subscriptions.listCountChanges();
  }

  @Get('subscriptions/:id')
  getById(@Param('id') id: string) {
    return this.subscriptions.getById(id);
  }

  @Post('subscriptions/:id/count-changes')
  recordCountChange(
    @Param('id') id: string,
    @Body() body: { newCount: number; reason: string; appliesTo?: CountChangeScope; billingPeriod?: string },
    @CurrentUser() user: AuthUser,
  ) {
    return this.subscriptions.recordCountChange(id, body, user.id);
  }

  @Post('count-changes/:id/approve')
  approveCountChange(@Param('id') id: string, @Body() body: { note?: string }, @CurrentUser() user: AuthUser) {
    return this.subscriptions.decideCountChange(id, 'APPROVED', user.id, body?.note);
  }

  @Post('count-changes/:id/reject')
  rejectCountChange(@Param('id') id: string, @Body() body: { note?: string }, @CurrentUser() user: AuthUser) {
    return this.subscriptions.decideCountChange(id, 'REJECTED', user.id, body?.note);
  }
}
