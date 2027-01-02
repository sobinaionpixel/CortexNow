import { describe, it, beforeAll, afterAll, expect, vi } from 'vitest';
import { execSync, spawn, spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { Test } from '@nestjs/testing';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { PrismaClient } from '@prisma/client';

// Opt-in only. Point at an EMPTY throwaway MySQL database whose name ends in
// _init_test: its accounts are deleted. Run `npm run build` first.
const url = process.env.CORTEX_INIT_TEST_DATABASE_URL;
const MIGRATION = 'prisma/migrations/20270101000000_default_email_templates/migration.sql';
const CODES = ['INVOICE_ISSUED', 'PAYMENT_RECEIPT', 'PAYMENT_REMINDER'];
const ADMIN = { email: 'first.admin@example.test', password: 'Test-only-password-1' };

describe.skipIf(!url)('production readiness', () => {
  const env = {
    ...process.env,
    DATABASE_URL: url!,
    SHADOW_DATABASE_URL: '',
    JWT_SECRET: 'readiness-test-jwt-secret-not-used-elsewhere-01',
    BACKGROUND_JOBS: 'off',
    OBSERVE_APP_KEY: '',
    PAYMENT_GATEWAY_ENCRYPTION_KEY: '',
    FRONTEND_URL: 'https://app.example.test',
  };
  let db: PrismaClient;
  let app: NestExpressApplication;
  let base: string;
  let createSuperAdmin: typeof import('../src/cli/super-admin.js').createSuperAdmin;
  let PrismaService: typeof import('../src/prisma/prisma.service.js').PrismaService;

  beforeAll(async () => {
    if (!new URL(url!).pathname.endsWith('_init_test')) throw new Error('Use a database whose name ends in _init_test');
    Object.assign(process.env, env);
    execSync('npx prisma migrate deploy', { env, stdio: 'pipe' });
    db = new PrismaClient({ datasourceUrl: url });
    await db.adminUser.deleteMany();

    ({ createSuperAdmin } = await import('../src/cli/super-admin.js'));
    ({ PrismaService } = await import('../src/prisma/prisma.service.js'));
    const { AppModule } = await import('../src/app.module.js');
    const { configureApp } = await import('../src/app.setup.js');
    const module = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = module.createNestApplication<NestExpressApplication>({ rawBody: true });
    configureApp(app);
    await app.listen(0, '127.0.0.1');
    base = `http://127.0.0.1:${(app.getHttpServer().address() as AddressInfo).port}`;
  }, 120_000);

  afterAll(async () => {
    await app?.close();
    await db?.$disconnect();
  });

  const post = (path: string, body: unknown, forwardedFor?: string) =>
    fetch(base + path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(forwardedFor ? { 'X-Forwarded-For': forwardedFor } : {}) },
      body: JSON.stringify(body),
    }).then((r) => r.status);

  describe('email template migration', () => {
    it('gives a new database the three templates, active, with every placeholder declared', async () => {
      const templates = await db.emailTemplate.findMany({ where: { code: { in: CODES } }, orderBy: { code: 'asc' } });
      expect(templates.map((t) => t.code)).toEqual(CODES);
      for (const t of templates) {
        expect(t.isActive).toBe(true);
        expect(t.body).not.toContain('\r');
        expect(t.body).toContain('\n---\n');
        const used = [...`${t.subject} ${t.body}`.matchAll(/\{\{(\w+)\}\}/g)].map((m) => m[1]);
        expect((t.variables as string[])).toEqual(expect.arrayContaining(used));
      }
    });

    it('leaves edited and switched-off templates alone when its statements run again', async () => {
      const before = await db.emailTemplate.findMany({ where: { code: { in: CODES } }, orderBy: { code: 'asc' } });
      await db.emailTemplate.update({ where: { code: 'PAYMENT_RECEIPT' }, data: { subject: 'My own subject', isActive: false } });
      await db.emailTemplate.delete({ where: { code: 'PAYMENT_REMINDER' } });
      for (const statement of readFileSync(MIGRATION, 'utf8').split(/;\r?\n/).filter((s) => s.includes('INSERT'))) {
        await db.$executeRawUnsafe(statement);
      }
      const after = await db.emailTemplate.findMany({ where: { code: { in: CODES } }, orderBy: { code: 'asc' } });
      expect(after.map((t) => t.code)).toEqual(CODES);
      expect(after[1]).toMatchObject({ subject: 'My own subject', isActive: false, id: before[1].id });
      expect(after[0]).toEqual(before[0]);
      const { subject, isActive } = before[1];
      await db.emailTemplate.update({ where: { code: 'PAYMENT_RECEIPT' }, data: { subject, isActive } });
    });
  });

  describe('first Super Admin', () => {
    it('refuses a short password or a bad email without creating anything', async () => {
      await expect(createSuperAdmin(db, { email: ADMIN.email, password: 'short' })).rejects.toThrow(/at least 12/);
      await expect(createSuperAdmin(db, { email: 'not-an-email', password: ADMIN.password })).rejects.toThrow(/valid email/);
      expect(await db.adminUser.count()).toBe(0);
    });

    it('creates exactly one when two runs start together', async () => {
      const results = await Promise.allSettled([
        createSuperAdmin(db, ADMIN),
        createSuperAdmin(db, { email: 'other@example.test', password: ADMIN.password }),
      ]);
      expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
      expect(await db.adminUser.count({ where: { role: 'SUPER_ADMIN' } })).toBe(1);
    });

    it('works from the command line once, signs in, and refuses a second run', async () => {
      await db.adminUser.deleteMany();
      expect(existsSync('dist/cli/create-super-admin.js'), 'run npm run build first').toBe(true);
      const run = (extra: Record<string, string>) =>
        spawnSync(process.execPath, ['dist/cli/create-super-admin.js'], { env: { ...env, ADMIN_EMAIL: '', ADMIN_PASSWORD: '', ...extra }, encoding: 'utf8' });

      const missing = run({});
      expect(missing.status).toBe(1);
      expect(missing.stderr).toMatch(/ADMIN_EMAIL and ADMIN_PASSWORD/);

      const first = run({ ADMIN_EMAIL: ADMIN.email.toUpperCase(), ADMIN_PASSWORD: ADMIN.password });
      expect(first.status, first.stderr).toBe(0);
      expect(first.stdout + first.stderr).not.toContain(ADMIN.password);

      const second = run({ ADMIN_EMAIL: 'second@example.test', ADMIN_PASSWORD: ADMIN.password });
      expect(second.status).toBe(1);
      expect(second.stderr).toMatch(/already exists/);

      const admins = await db.adminUser.findMany();
      expect(admins).toHaveLength(1);
      expect(admins[0]).toMatchObject({ email: ADMIN.email, role: 'SUPER_ADMIN' });
      expect(admins[0].passwordHash).not.toContain(ADMIN.password);
      expect(await post('/auth/login', ADMIN, '198.51.100.200')).toBe(200);
    }, 60_000);
  });

  describe('health endpoint', () => {
    it('is public and says only that the app is up', async () => {
      const res = await fetch(`${base}/health`);
      expect(res.status).toBe(200);
      expect(res.headers.get('cache-control')).toBe('no-store');
      expect(await res.json()).toEqual({ status: 'ok' });
      expect((await fetch(base)).status).toBe(401); // everything else still needs a sign-in
    });

    it('returns 503 with no error details when the database fails', async () => {
      const spy = vi.spyOn(app.get(PrismaService), '$queryRaw').mockRejectedValueOnce(new Error('password=hunter2 host=db.internal'));
      const res = await fetch(`${base}/health`);
      expect(res.status).toBe(503);
      expect(await res.text()).toBe('{"status":"unavailable"}');
      spy.mockRestore();
    });
  });

  describe('proxy trust and rate limits', () => {
    const wrong = { email: 'nobody@example.test', password: 'wrong-password' };
    const attempts = async (n: number, forwardedFor: (i: number) => string) => {
      const statuses: number[] = [];
      for (let i = 0; i < n; i++) statuses.push(await post('/auth/login', wrong, forwardedFor(i)));
      return statuses;
    };

    it('trusts only a proxy on this machine', () => {
      const trust = app.getHttpAdapter().getInstance().get('trust proxy fn') as (address: string, hop: number) => boolean;
      expect([trust('127.0.0.1', 0), trust('::1', 0)]).toEqual([true, true]);
      expect([trust('203.0.113.9', 0), trust('10.0.0.5', 0), trust('192.168.1.5', 0)]).toEqual([false, false, false]);
    });

    it('limits sign-in to 10 a minute for each visitor separately', async () => {
      expect(await attempts(11, () => '203.0.113.10')).toEqual([...Array(10).fill(401), 429]);
      expect(await attempts(1, () => '203.0.113.11')).toEqual([401]);
    });

    it('cannot be dodged by sending a made-up address ahead of the real one', async () => {
      // Nginx appends the real address after whatever the visitor sent.
      expect(await attempts(11, (i) => `10.9.8.${i}, 203.0.113.20`)).toEqual([...Array(10).fill(401), 429]);
    });

    it('keeps the 30 a minute limit on public payment routes, per visitor', async () => {
      const call = (ip: string) => post('/public/invoices/00000000-0000-4000-8000-000000000000/checkout', {}, ip);
      const statuses: number[] = [];
      for (let i = 0; i < 31; i++) statuses.push(await call('203.0.113.30'));
      expect(statuses.slice(0, 30)).not.toContain(429);
      expect(statuses[30]).toBe(429);
      expect(await call('203.0.113.31')).not.toBe(429);
    });
  });

  describe('graceful shutdown', () => {
    it('stops the built server on SIGTERM and SIGINT, closing the database last', async () => {
      for (const signal of ['SIGTERM', 'SIGINT']) {
        // Windows cannot deliver these signals to another process, so a preload raises it inside.
        const raise = `process.on('message', () => process.emit('${signal}', '${signal}'));`;
        const child = spawn(process.execPath, ['--import', `data:text/javascript,${encodeURIComponent(raise)}`, 'dist/main.js'], {
          env: { ...env, PORT: '4199', BACKGROUND_JOBS: 'on' },
          stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
        });
        let output = '';
        child.stdout!.on('data', (d) => (output += d));
        child.stderr!.on('data', (d) => (output += d));
        const exited = new Promise((done) => child.on('exit', done));
        await vi.waitFor(async () => expect((await fetch('http://127.0.0.1:4199/health')).status).toBe(200), { timeout: 30_000, interval: 250 });
        child.send('stop');
        let stoppedItself = true;
        const timeout = setTimeout(() => {
          stoppedItself = false;
          child.kill();
        }, 15_000);
        await exited;
        clearTimeout(timeout);
        expect(output).not.toMatch(/Unhandled|TypeError/);
        await expect(fetch('http://127.0.0.1:4199/health')).rejects.toThrow();
        expect(stoppedItself, `${signal} did not stop the server`).toBe(true);
      }
    }, 90_000);

    it('finishes a request that is in progress before closing the database', async () => {
      const prisma = app.get(PrismaService);
      const order: string[] = [];
      const query = vi.spyOn(prisma, '$queryRaw').mockImplementationOnce((async () => {
        await new Promise((r) => setTimeout(r, 800));
        order.push('answered');
        return [1];
      }) as never);
      const disconnect = prisma.$disconnect.bind(prisma);
      vi.spyOn(prisma, '$disconnect').mockImplementation(async () => {
        order.push('disconnected');
        await disconnect();
      });

      const inFlight = fetch(`${base}/health`, { headers: { Connection: 'close' } });
      await vi.waitFor(() => expect(query).toHaveBeenCalled());
      await app.close();
      expect((await inFlight).status).toBe(200);
      expect(order).toEqual(['answered', 'disconnected']);
    }, 30_000);
  });
});
