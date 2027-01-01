import { PasswordHasher } from '@nestjs/authentication';
import { Prisma, type PrismaClient } from '@prisma/client';

export const MIN_SUPER_ADMIN_PASSWORD_LENGTH = 12;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export interface SuperAdminInput {
  name?: string;
  email: string;
  password: string;
}

/** A reason to show the person running the command; nothing was created. */
export class SuperAdminError extends Error {}

/**
 * Creates the first Super Admin of an empty installation. Refuses once one
 * exists. The check and the insert share a serializable transaction, so two
 * runs at the same moment cannot both succeed.
 */
export async function createSuperAdmin(db: PrismaClient, input: SuperAdminInput) {
  const email = input.email.trim().toLowerCase();
  const name = input.name?.trim() || 'Super Admin';
  if (!EMAIL_PATTERN.test(email) || email.length > 255) throw new SuperAdminError('Enter a valid email address.');
  if (name.length > 150) throw new SuperAdminError('The name can be at most 150 characters.');
  if (input.password.length < MIN_SUPER_ADMIN_PASSWORD_LENGTH) {
    throw new SuperAdminError(`The password must be at least ${MIN_SUPER_ADMIN_PASSWORD_LENGTH} characters.`);
  }
  // The same hasher the sign-in route verifies with.
  const passwordHash = await new PasswordHasher().hash(input.password);

  return db.$transaction(
    async (tx) => {
      if (await tx.adminUser.count({ where: { role: 'SUPER_ADMIN' } })) {
        throw new SuperAdminError('A Super Admin already exists. Nothing was changed.');
      }
      if (await tx.adminUser.findUnique({ where: { email }, select: { id: true } })) {
        throw new SuperAdminError('An account with this email already exists. Nothing was changed.');
      }
      return tx.adminUser.create({
        data: { name, email, passwordHash, role: 'SUPER_ADMIN' },
        select: { id: true, email: true, name: true, role: true },
      });
    },
    { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
  );
}
