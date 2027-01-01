import { Module } from '@nestjs/common';
import { APP_INTERCEPTOR } from '@nestjs/core';
import { ThrottlerModule } from '@nestjs/throttler';
import { AuthController } from './auth.controller.js';
import { AccountAuthController } from './account-auth.controller.js';
import { CredentialsService } from './credentials.service.js';
import { JwtAuth } from './jwt-auth.provider.js';
import { AccessInterceptor } from './access.interceptor.js';
import { EmailsModule } from '../emails/emails.module.js';
import './authentication-types.js';

@Module({
  imports: [
    EmailsModule,
    // Used by the sign-in route only: 10 attempts per minute per IP address.
    ThrottlerModule.forRoot({
      throttlers: [{ ttl: 60_000, limit: 10 }],
      errorMessage: 'Too many sign-in attempts. Wait a minute and try again.',
    }),
  ],
  controllers: [AuthController, AccountAuthController],
  // AccessInterceptor: server-side page and feature checks on every route (access-rules.ts).
  providers: [CredentialsService, JwtAuth, { provide: APP_INTERCEPTOR, useClass: AccessInterceptor }],
  exports: [CredentialsService],
})
export class AuthModule {}
