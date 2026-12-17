import { Body, Controller, Delete, Get, Param, Patch, Post } from '@nestjs/common';
import { CurrentUser } from '@nestjs/authentication';
import type { AuthUser } from '../auth/credentials.service.js';
import { BillingOptionsService } from './billing-options.service.js';

@Controller('plans/:planId/billing-options')
export class BillingOptionsController {
  constructor(private readonly options: BillingOptionsService) {}

  @Get()
  list(@Param('planId') planId: string) {
    return this.options.listByPlan(planId);
  }

  @Post()
  create(
    @Param('planId') planId: string,
    @Body() body: Parameters<BillingOptionsService['create']>[1],
    @CurrentUser() user: AuthUser,
  ) {
    return this.options.create(planId, body, user.id);
  }

  @Get(':id')
  getById(@Param('id') id: string) {
    return this.options.getById(id);
  }

  @Patch(':id')
  update(
    @Param('id') id: string,
    @Body() body: Parameters<BillingOptionsService['update']>[1],
    @CurrentUser() user: AuthUser,
  ) {
    return this.options.update(id, body, user.id);
  }

  @Delete(':id')
  remove(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.options.remove(id, user.id);
  }
}
