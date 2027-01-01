import { ForbiddenException, Injectable, Logger, type CallHandler, type ExecutionContext, type NestInterceptor } from '@nestjs/common';
import type { Request } from 'express';
import type { Observable } from 'rxjs';
import { canAccess, type AccessUser } from './access-rules.js';

/**
 * Enforces access-rules.ts on every HTTP request. It runs as an interceptor so
 * it always comes after the authentication guard: `request.user` is then the
 * signed-in account, reloaded from the database on each request, or absent on
 * a @Public() route, which this leaves alone.
 */
@Injectable()
export class AccessInterceptor implements NestInterceptor {
  private readonly logger = new Logger(AccessInterceptor.name);

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    if (context.getType() !== 'http') return next.handle();
    const req = context.switchToHttp().getRequest<Request & { user?: AccessUser }>();
    const user = req.user;
    if (user) {
      const routePath: string = (req.route as { path?: string } | undefined)?.path ?? req.path;
      if (!canAccess(user, req.method, routePath)) {
        this.logger.warn(`Refused ${req.method} ${routePath} for a ${user.role} account`);
        throw new ForbiddenException('You do not have permission to do this.');
      }
    }
    return next.handle();
  }
}
