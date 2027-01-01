import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { frontendUrl, uploadsRoot } from './common/urls.js';
import { securityHeaders } from './common/security-headers.js';
import { AppModule, ObserveInstrument } from './app.module.js';

async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    instrument: ObserveInstrument,
    // Payment gateway webhooks are verified against the exact bytes received.
    rawBody: true,
  });
  app.disable('x-powered-by');
  app.use(securityHeaders);
  app.enableCors({ origin: frontendUrl() });
  app.useStaticAssets(uploadsRoot(), { prefix: '/uploads/' });
  await app.listen(process.env.PORT ?? 3000);
}
await bootstrap();
