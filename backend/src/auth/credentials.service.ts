import { Injectable } from '@nestjs/common';
import { PasswordHasher } from '@nestjs/authentication';
import { PrismaService } from '../prisma/prisma.service.js';

export interface AuthUser {
  id: string;
  email: string;
  name: string;
  role: string;
}

@Injectable()
export class CredentialsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly passwordHasher: PasswordHasher,
  ) {}

  /** The signed-in user, or null for a wrong password, unknown email, inactive or locked account. */
  async verify(email: string, password: string): Promise<AuthUser | null> {
    const found = await this.prisma.adminUser.findUnique({ where: { email } });
    // Checked even with no account, so an unknown email takes as long as a wrong password.
    const valid = await this.passwordHasher.verify(password, found?.passwordHash);
    if (!valid || !found) return null;
    if (!found.isActive) return null;
    if (found.lockedUntil && found.lockedUntil.getTime() > Date.now()) return null;
    return toAuthUser(found);
  }

  async findById(id: string): Promise<AuthUser | null> {
    const found = await this.prisma.adminUser.findUnique({ where: { id } });
    if (!found || !found.isActive) return null;
    return toAuthUser(found);
  }
}

function toAuthUser(user: { id: string; email: string; name: string; role: string }): AuthUser {
  return { id: user.id, email: user.email, name: user.name, role: user.role };
}
