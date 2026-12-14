import { Body, Controller, Delete, Get, Param, Patch, Post } from '@nestjs/common';
import { CurrentUser } from '@nestjs/authentication';
import type { AuthUser } from '../auth/credentials.service.js';
import { CustomerCategoriesService } from './customer-categories.service.js';

@Controller('customer-categories')
export class CustomerCategoriesController {
  constructor(private readonly categories: CustomerCategoriesService) {}

  @Get()
  list() {
    return this.categories.list();
  }

  @Post()
  create(@Body() body: Parameters<CustomerCategoriesService['create']>[0], @CurrentUser() user: AuthUser) {
    return this.categories.create(body, user.id);
  }

  @Patch(':id')
  update(
    @Param('id') id: string,
    @Body() body: Parameters<CustomerCategoriesService['update']>[1],
    @CurrentUser() user: AuthUser,
  ) {
    return this.categories.update(id, body, user.id);
  }

  @Delete(':id')
  remove(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.categories.remove(id, user.id);
  }
}
