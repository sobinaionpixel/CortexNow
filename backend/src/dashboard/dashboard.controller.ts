import { Controller, Get, Query } from '@nestjs/common';
import { DashboardService } from './dashboard.service.js';

@Controller('dashboard')
export class DashboardController {
  constructor(private readonly dashboard: DashboardService) {}

  // Signed-in Super Admins only: no @Public() here, the global guard applies.
  @Get('summary')
  summary(@Query('period') period?: string) {
    return this.dashboard.getSummary(period);
  }
}
