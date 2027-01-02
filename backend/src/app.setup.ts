import type { NestExpressApplication } from '@nestjs/platform-express';
import { frontendUrl, uploadsRoot } from './common/urls.js';
import { securityHeaders } from './common/security-headers.js';

/** HTTP settings shared by the server (main.ts) and the tests. */
export function configureApp(app: NestExpressApplication) {
  // Nginx runs on the same machine. Trust X-Forwarded-For only from a loopback
  // connection, so the rate limits count each visitor's own address and a
  // request sent straight to this port cannot claim to be someone else.
  app.set('trust proxy', 'loopback');
  app.disable('x-powered-by');
  app.use(securityHeaders);
  app.enableCors({ origin: frontendUrl() });
  app.useStaticAssets(uploadsRoot(), { prefix: '/uploads/' });
  // On SIGTERM/SIGINT: stop the background timers, finish open requests, then
  // close the database connections.
  app.enableShutdownHooks();
}
