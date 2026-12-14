import { Controller, Get, Query } from '@nestjs/common';
import { ReportsService } from './reports.service.js';

interface Filters {
  from?: string;
  to?: string;
  tenantId?: string;
}

@Controller('reports')
export class ReportsController {
  constructor(private readonly reports: ReportsService) {}

  @Get('school-billing')
  schoolBilling(@Query() q: Filters) {
    return this.reports.schoolBilling(q);
  }

  @Get('collection')
  collection(@Query() q: Filters) {
    return this.reports.collection(q);
  }

  @Get('pending')
  pending(@Query() q: Filters) {
    return this.reports.pending(q);
  }

  @Get('overdue')
  overdue(@Query() q: Filters) {
    return this.reports.overdue(q);
  }

  @Get('student-count')
  studentCount(@Query() q: Filters) {
    return this.reports.studentCount(q);
  }

  @Get('discount')
  discount(@Query() q: Filters) {
    return this.reports.discount(q);
  }

  @Get('subscription')
  subscription(@Query() q: Filters) {
    return this.reports.subscription(q);
  }

  @Get('tax')
  tax(@Query() q: Filters) {
    return this.reports.tax(q);
  }

  @Get('payment')
  payment(@Query() q: Filters) {
    return this.reports.payment(q);
  }
}
