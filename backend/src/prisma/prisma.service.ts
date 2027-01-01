import { Injectable, OnApplicationShutdown, OnModuleInit } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';

@Injectable()
export class PrismaService extends PrismaClient implements OnModuleInit, OnApplicationShutdown {
  async onModuleInit() {
    await this.$connect();
  }

  // Runs after the HTTP server has closed, so requests still being answered
  // at shutdown keep their connection.
  async onApplicationShutdown() {
    await this.$disconnect();
  }
}
