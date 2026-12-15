import { Module } from '@nestjs/common';
import { ThrottlerModule } from '@nestjs/throttler';
import { AuthController } from './auth.controller.js';
import { CredentialsService } from './credentials.service.js';
import { JwtAuth } from './jwt-auth.provider.js';
import './authentication-types.js';

@Module({
  imports: [
    // Used by the sign-in route only: 10 attempts per minute per IP address.
    ThrottlerModule.forRoot({
      throttlers: [{ ttl: 60_000, limit: 10 }],
      errorMessage: 'Too many sign-in attempts. Wait a minute and try again.',
    }),
  ],
  controllers: [AuthController],
  providers: [CredentialsService, JwtAuth],
})
export class AuthModule {}
