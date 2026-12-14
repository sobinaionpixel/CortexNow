import { Injectable } from '@nestjs/common';
import { AuthenticationRegistry, JwtBearerProvider } from '@nestjs/authentication';
import type { JwtClaims } from '@nestjs/authentication';
import { CredentialsService, type AuthUser } from './credentials.service.js';

@Injectable()
export class JwtAuth extends JwtBearerProvider<AuthUser> {
  constructor(
    private readonly credentials: CredentialsService,
    registry: AuthenticationRegistry,
  ) {
    super(); // verifies tokens signed with the module's `accessToken` options
    registry.registerProvider(this);
  }

  validate(claims: JwtClaims) {
    return claims.sub ? this.credentials.findById(claims.sub) : null;
  }
}
