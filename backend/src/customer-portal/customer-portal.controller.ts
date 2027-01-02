import { Controller, Get } from '@nestjs/common';
import { CurrentUser } from '@nestjs/authentication';
import type { AuthUser } from '../auth/credentials.service.js';
import { CustomerPortalService } from './customer-portal.service.js';

@Controller('customer-portal')
export class CustomerPortalController {
  constructor(private readonly portal: CustomerPortalService) {}

  @Get('invoices')
  listInvoices(@CurrentUser() user: AuthUser) {
    return this.portal.listInvoices(user);
  }
}
