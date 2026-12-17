import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post, Query } from '@nestjs/common';
import { CurrentUser } from '@nestjs/authentication';
import type { AuthUser } from '../auth/credentials.service.js';
import { BillingPlansService } from './billing-plans.service.js';
import { BillingRatesService } from './billing-rates.service.js';

@Controller('plans')
export class BillingPlansController {
  constructor(
    private readonly plans: BillingPlansService,
    private readonly rates: BillingRatesService,
  ) {}

  @Get()
  list(
    @Query('group') group?: string,
    @Query('chargeType') chargeType?: string,
    @Query('isActive') isActive?: string,
  ) {
    const isActiveBool = isActive === 'true' ? true : isActive === 'false' ? false : undefined;
    return this.plans.list(group, chargeType, isActiveBool);
  }

  @Get(':id')
  getById(@Param('id') id: string) {
    return this.plans.getById(id);
  }

  @Post()
  create(@Body() body: Parameters<BillingPlansService['create']>[0], @CurrentUser() user: AuthUser) {
    return this.plans.create(body, user.id);
  }

  @Patch(':id')
  update(
    @Param('id') id: string,
    @Body() body: Parameters<BillingPlansService['update']>[1],
    @CurrentUser() user: AuthUser,
  ) {
    return this.plans.update(id, body, user.id);
  }

  @Delete(':id')
  @HttpCode(204)
  delete(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.plans.delete(id, user.id);
  }
}

@Controller('billing-rates')
export class BillingRatesController {
  constructor(private readonly rates: BillingRatesService) {}

  @Get()
  list(@Query('upcoming') upcoming?: string) {
    return this.rates.list({ upcomingOnly: upcoming === 'true' });
  }

  @Post()
  create(@Body() body: Parameters<BillingRatesService['create']>[0], @CurrentUser() user: AuthUser) {
    return this.rates.create(body, user.id);
  }

  @Patch(':id')
  update(
    @Param('id') id: string,
    @Body() body: Parameters<BillingRatesService['update']>[1],
    @CurrentUser() user: AuthUser,
  ) {
    return this.rates.update(id, body, user.id);
  }

  @Delete(':id')
  @HttpCode(204)
  delete(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.rates.delete(id, user.id);
  }
}
