/**
 * One-time setup of a new installation:  npm run create:super-admin
 * Reads ADMIN_EMAIL, ADMIN_PASSWORD and optionally ADMIN_NAME from the
 * environment, or asks for them. Nothing is stored in the code or printed.
 */
import { createInterface } from 'node:readline/promises';
import { Writable } from 'node:stream';
import { PrismaClient } from '@prisma/client';
import { createSuperAdmin, SuperAdminError } from './super-admin.js';

async function ask(question: string, hidden = false): Promise<string> {
  if (!process.stdin.isTTY) throw new SuperAdminError('Set ADMIN_EMAIL and ADMIN_PASSWORD, or run this in a terminal.');
  let muted = false;
  const output = new Writable({
    write(chunk, _encoding, done) {
      if (!muted) process.stdout.write(chunk);
      done();
    },
  });
  const terminal = createInterface({ input: process.stdin, output, terminal: true });
  const answer = terminal.question(question);
  muted = hidden;
  const value = await answer;
  terminal.close();
  if (hidden) process.stdout.write('\n');
  return value;
}

async function main() {
  try {
    process.loadEnvFile('.env'); // Variables already set in the environment win.
  } catch {
    // No .env file: the environment must provide DATABASE_URL.
  }
  const db = new PrismaClient();
  try {
    const email = process.env.ADMIN_EMAIL || (await ask('Super Admin email: '));
    let password = process.env.ADMIN_PASSWORD;
    if (!password) {
      password = await ask('Password (12 or more characters, not shown): ', true);
      if ((await ask('Repeat the password: ', true)) !== password) {
        throw new SuperAdminError('The passwords do not match. Nothing was changed.');
      }
    }
    const admin = await createSuperAdmin(db, { email, password, name: process.env.ADMIN_NAME });
    console.log(`Super Admin created for ${admin.email}.`);
  } finally {
    await db.$disconnect();
  }
}

main().catch((error: unknown) => {
  // Database errors can carry the connection string's host and user: show the code only.
  const code = (error as { code?: string; errorCode?: string }).code ?? (error as { errorCode?: string }).errorCode;
  console.error(error instanceof SuperAdminError ? error.message : `Could not create the Super Admin${code ? ` (${code})` : ''}. Check DATABASE_URL and that the migrations are applied.`);
  process.exitCode = 1;
});
