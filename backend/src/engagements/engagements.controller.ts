import { Body, Controller, Get, Param, Post, Query } from '@nestjs/common';
import { CurrentUser } from '@nestjs/authentication';
import type { AuthUser } from '../auth/credentials.service.js';
import { EngagementsService } from './engagements.service.js';

@Controller('engagements')
export class EngagementsController {
  constructor(private readonly engagements: EngagementsService) {}

  @Get()
  list(
    @Query('tenantId') tenantId?: string,
    @Query('chargeType') chargeType?: string,
    @Query('status') status?: string,
    @CurrentUser() _user?: AuthUser | null,
  ) {
    return this.engagements.list({ tenantId, chargeType, status });
  }

  @Get(':id')
  getById(@Param('id') id: string, @CurrentUser() _user?: AuthUser | null) {
    return this.engagements.getById(id);
  }

  @Post()
  create(
    @Body() body: Parameters<EngagementsService['create']>[0],
    @CurrentUser() user: AuthUser,
  ) {
    return this.engagements.create(body, user.id);
  }

  @Post(':id/cancel')
  cancel(
    @Param('id') id: string,
    @Body() body: { reason?: string },
    @CurrentUser() user: AuthUser,
  ) {
    return this.engagements.cancel(id, body?.reason, user.id);
  }

  @Post(':id/pause')
  pause(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.engagements.pause(id, user.id);
  }

  @Post(':id/resume')
  resume(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.engagements.resume(id, user.id);
  }

  @Post(':id/complete')
  complete(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.engagements.complete(id, user.id);
  }

  @Post('trigger-recurring')
  triggerRecurring(
    @Body() body: { billingPeriod: string },
    @CurrentUser() user: AuthUser,
  ) {
    return this.engagements.triggerRecurring(body.billingPeriod, user.id);
  }
}
