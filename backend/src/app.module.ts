import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { createObserveModule } from '@nestjs/observe';
import { AuthenticationModule } from '@nestjs/authentication';
import { AppController } from './app.controller.js';
import { AppService } from './app.service.js';
import { HealthController } from './health/health.controller.js';
import { PrismaModule } from './prisma/prisma.module.js';
import { CommonModule } from './common/common.module.js';
import { AuthModule } from './auth/auth.module.js';
import { DashboardModule } from './dashboard/dashboard.module.js';
import { TenantsModule } from './tenants/tenants.module.js';
import { CustomerCategoriesModule } from './customer-categories/customer-categories.module.js';
import { SubscriptionsModule } from './subscriptions/subscriptions.module.js';
import { BillingPlansModule } from './billing-plans/billing-plans.module.js';
import { InvoicesModule } from './invoices/invoices.module.js';
import { PaymentsModule } from './payments/payments.module.js';
import { AuditModule } from './audit/audit.module.js';
import { SettingsModule } from './settings/settings.module.js';
import { EmailsModule } from './emails/emails.module.js';
import { ReportsModule } from './reports/reports.module.js';
import { EngagementsModule } from './engagements/engagements.module.js';
import { SubscriptionPlansModule } from './subscription-plans/subscription-plans.module.js';
import { PaymentGatewaysModule } from './payment-gateways/payment-gateways.module.js';
import { CustomerPortalModule } from './customer-portal/customer-portal.module.js';

export const { ObserveModule, ObserveInstrument } = createObserveModule();

/** Stops the app at startup rather than signing tokens with a missing, short or example secret. */
function jwtSecret(): string {
  const secret = process.env.JWT_SECRET;
  if (!secret || Buffer.byteLength(secret) < 32 || secret.startsWith('replace-this')) {
    throw new Error('JWT_SECRET must be set to a random value of at least 32 bytes (openssl rand -base64 32).');
  }
  return secret;
}

@Module({
  imports: [
    // Loads backend/.env into process.env before anything else needs it.
    ConfigModule.forRoot({ isGlobal: true }),
    // Distributed tracing, auto-correlated logs, request/job metrics, error
    // telemetry, alarms, and more — out of the box. Sign up at https://observe.nestjs.com,
    // then run `npx @nestjs/observe link` to write your key pair into .env.
    ObserveModule.forRoot({
      appKey: process.env.OBSERVE_APP_KEY ?? 'YOUR_APP_KEY',
      appSecret: process.env.OBSERVE_APP_SECRET ?? 'YOUR_APP_SECRET',
      serviceId: 'backend',
    }),
    // Bearer-token auth for the Super Admin app: short-lived access tokens,
    // no refresh-token store yet (clients sign in again once a token expires).
    AuthenticationModule.forRoot({
      accessToken: {
        key: jwtSecret(),
        ttl: '30m',
      },
      refreshToken: false,
    }),
    PrismaModule,
    CommonModule,
    AuthModule,
    DashboardModule,
    TenantsModule,
    CustomerCategoriesModule,
    SubscriptionsModule,
    BillingPlansModule,
    InvoicesModule,
    PaymentsModule,
    AuditModule,
    SettingsModule,
    EmailsModule,
    ReportsModule,
    EngagementsModule,
    SubscriptionPlansModule,
    PaymentGatewaysModule,
    CustomerPortalModule,
  ],
  controllers: [AppController, HealthController],
  providers: [AppService],
})
export class AppModule {}
