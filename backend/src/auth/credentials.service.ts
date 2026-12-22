import { Injectable } from '@nestjs/common';
import { PasswordHasher } from '@nestjs/authentication';
import { PrismaService } from '../prisma/prisma.service.js';

export interface AuthUser {
  id: string;
  email: string;
  name: string;
  role: string;
}

const MAX_FAILED_LOGINS = 5;
const LOCK_MINUTES = 15;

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
    if (!found || !found.isActive) return null;
    if (found.lockedUntil && found.lockedUntil.getTime() > Date.now()) return null;
    if (!valid) {
      await this.recordFailure(found.id);
      return null;
    }
    await this.prisma.adminUser.update({
      where: { id: found.id },
      data: { failedLoginCount: 0, lockedUntil: null, lastLoginAt: new Date() },
    });
    return toAuthUser(found);
  }

  /** Counts a wrong password, and locks the account after too many in a row. */
  private async recordFailure(id: string) {
    const { failedLoginCount } = await this.prisma.adminUser.update({
      where: { id },
      data: { failedLoginCount: { increment: 1 } },
    });
    if (failedLoginCount >= MAX_FAILED_LOGINS) {
      await this.prisma.adminUser.update({
        where: { id },
        data: { failedLoginCount: 0, lockedUntil: new Date(Date.now() + LOCK_MINUTES * 60_000) },
      });
    }
  }

  async findById(id: string): Promise<AuthUser | null> {
    const found = await this.prisma.adminUser.findUnique({ where: { id } });
    if (!found || !found.isActive) return null;
    return toAuthUser(found);
  }

  async changePassword(userId: string, currentPassword: string, newPassword: string) {
    const user = await this.prisma.adminUser.findUnique({ where: { id: userId } });
    if (!user || !(await this.passwordHasher.verify(currentPassword, user.passwordHash))) return false;
    await this.prisma.adminUser.update({ where: { id: userId }, data: { passwordHash: await this.passwordHasher.hash(newPassword) } });
    return true;
  }
}

function toAuthUser(user: { id: string; email: string; name: string; role: string }): AuthUser {
  return { id: user.id, email: user.email, name: user.name, role: user.role };
}
