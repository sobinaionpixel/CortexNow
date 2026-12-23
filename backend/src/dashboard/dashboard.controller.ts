import { Controller, Get, Query } from '@nestjs/common';
import { CurrentUser } from '@nestjs/authentication';
import type { AuthUser } from '../auth/credentials.service.js';
import { DashboardService } from './dashboard.service.js';

@Controller('dashboard')
export class DashboardController {
  constructor(private readonly dashboard: DashboardService) {}

  // Signed-in Super Admins only: no @Public() here, the global guard applies.
  @Get('summary')
  summary(@Query('period') period?: string, @CurrentUser() user?: AuthUser) {
    return this.dashboard.getSummary(period, user);
  }
}
