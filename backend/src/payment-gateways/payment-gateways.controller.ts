import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post } from '@nestjs/common';
import { CurrentUser } from '@nestjs/authentication';
import type { AuthUser } from '../auth/credentials.service.js';
import { PaymentGatewaysService } from './payment-gateways.service.js';
import { GatewayCheckoutService } from './gateway-checkout.service.js';

/** Super Admin only: the global guard applies (no @Public here). */
@Controller('payment-gateways')
export class PaymentGatewaysController {
  constructor(
    private readonly gateways: PaymentGatewaysService,
    private readonly checkout: GatewayCheckoutService,
  ) {}

  @Get()
  list() {
    return this.gateways.list();
  }

  @Get('providers')
  providers() {
    return this.gateways.providers();
  }

  @Get('status')
  status() {
    return this.gateways.activeSummary();
  }

  @Get('attempts')
  attempts() {
    return this.gateways.recentAttempts();
  }

  @Post('attempts/:id/recheck')
  @HttpCode(200)
  recheck(@Param('id') id: string) {
    return this.checkout.recheck(id);
  }

  @Post()
  create(@Body() body: Record<string, unknown>, @CurrentUser() user: AuthUser) {
    return this.gateways.create(body, user.id);
  }

  @Patch(':id')
  update(@Param('id') id: string, @Body() body: Record<string, unknown>, @CurrentUser() user: AuthUser) {
    return this.gateways.update(id, body, user.id);
  }

  @Delete(':id')
  remove(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.gateways.remove(id, user.id);
  }

  @Post(':id/test')
  @HttpCode(200)
  test(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.gateways.test(id, user.id);
  }

  @Post(':id/activate')
  @HttpCode(200)
  activate(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.gateways.activate(id, user.id);
  }

  @Post(':id/deactivate')
  @HttpCode(200)
  deactivate(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.gateways.deactivate(id, user.id);
  }
}
