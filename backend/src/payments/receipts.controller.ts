import { Controller, Get, Param } from '@nestjs/common';
import { ReceiptsService } from './receipts.service.js';

@Controller('receipts')
export class ReceiptsController {
  constructor(private readonly receipts: ReceiptsService) {}

  @Get()
  list() {
    return this.receipts.list();
  }

  @Get(':id')
  getById(@Param('id') id: string) {
    return this.receipts.getById(id);
  }
}
