import { Module } from '@nestjs/common';
import { CustomerCategoriesController } from './customer-categories.controller.js';
import { CustomerCategoriesService } from './customer-categories.service.js';

@Module({
  controllers: [CustomerCategoriesController],
  providers: [CustomerCategoriesService],
})
export class CustomerCategoriesModule {}
