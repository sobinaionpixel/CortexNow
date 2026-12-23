import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import type { PaymentGateway } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service.js';
import { AuditLogService } from '../common/audit-log.service.js';
import { optionalText } from '../common/validation.js';
import { decryptSecret, encryptSecret } from './secret-box.js';
import { backendPublicUrl } from './urls.js';
import { getAdapter, isOffered, listProviders, offeredProviderIds } from './gateway-registry.js';
import { GatewayError, type GatewayCredentials } from './gateway-adapter.js';

interface GatewayInput {
  provider?: unknown;
  displayName?: unknown;
  mode?: unknown;
  keyId?: unknown;
  /** Blank on update keeps the stored secret. */
  keySecret?: unknown;
  webhookSecret?: unknown;
}

function requiredText(value: unknown, label: string, max: number) {
  const text = optionalText(value, label, max);
  if (!text) throw new BadRequestException(`${label} is required.`);
  return text;
}

function parseMode(value: unknown): 'TEST' | 'LIVE' {
  if (value === 'TEST' || value === 'LIVE') return value;
  throw new BadRequestException('Mode must be TEST or LIVE.');
}

@Injectable()
export class PaymentGatewaysService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditLog: AuditLogService,
  ) {}

  providers() {
    return listProviders();
  }

  /** What the admin sees. Secrets are reported as set or not set, never returned. */
  private toView(g: PaymentGateway) {
    return {
      id: g.id,
      provider: g.provider,
      providerLabel: getAdapter(g.provider).meta.label,
      offered: isOffered(g.provider),
      webhookEvents: getAdapter(g.provider).meta.webhookEvents,
      displayName: g.displayName,
      mode: g.mode,
      // A gateway whose provider is no longer offered is not used, even if it was left switched on.
      isActive: g.isActive && isOffered(g.provider),
      keyId: g.keyId,
      keySecretSet: Boolean(g.keySecretEnc),
      webhookSecretSet: Boolean(g.webhookSecretEnc),
      webhookUrl: `${backendPublicUrl()}/public/payment-gateways/${g.provider.toLowerCase()}/webhook`,
      lastTestedAt: g.lastTestedAt,
      lastTestOk: g.lastTestOk,
      lastTestMessage: g.lastTestMessage,
      createdAt: g.createdAt,
      updatedAt: g.updatedAt,
    };
  }

  async list() {
    const gateways = await this.prisma.paymentGateway.findMany({ orderBy: [{ isActive: 'desc' }, { createdAt: 'asc' }] });
    return gateways.map((g) => this.toView(g));
  }

  private async find(id: string) {
    const gateway = await this.prisma.paymentGateway.findUnique({ where: { id } });
    if (!gateway) throw new NotFoundException('Payment gateway not found.');
    return gateway;
  }

  async create(input: GatewayInput, adminId: string) {
    const provider = requiredText(input.provider, 'Provider', 30).toUpperCase();
    const meta = getAdapter(provider).meta;
    if (!isOffered(provider)) throw new BadRequestException(`${meta.label} is no longer offered.`);
    const gateway = await this.prisma.paymentGateway.create({
      data: {
        provider,
        displayName: optionalText(input.displayName, 'Display name', 100) ?? meta.label,
        mode: parseMode(input.mode ?? 'TEST'),
        keyId: meta.keyIdRequired ? requiredText(input.keyId, meta.keyIdLabel, 255) : (optionalText(input.keyId, meta.keyIdLabel, 255) ?? ''),
        keySecretEnc: encryptSecret(requiredText(input.keySecret, meta.keySecretLabel, 255)),
        webhookSecretEnc: optionalText(input.webhookSecret, 'Webhook secret', 255)
          ? encryptSecret(optionalText(input.webhookSecret, 'Webhook secret', 255)!)
          : null,
      },
    });
    await this.auditLog.record({
      actorId: adminId,
      action: 'PAYMENT_GATEWAY_CREATED',
      entityType: 'PaymentGateway',
      entityId: gateway.id,
      after: { provider, displayName: gateway.displayName, mode: gateway.mode, keyId: gateway.keyId },
    });
    return this.toView(gateway);
  }

  async update(id: string, input: GatewayInput, adminId: string) {
    const existing = await this.find(id);
    const data: Partial<PaymentGateway> = {};
    if (input.displayName !== undefined) data.displayName = requiredText(input.displayName, 'Display name', 100);
    if (input.mode !== undefined) data.mode = parseMode(input.mode);
    const meta = getAdapter(existing.provider).meta;
    if (input.keyId !== undefined) {
      data.keyId = meta.keyIdRequired ? requiredText(input.keyId, meta.keyIdLabel, 255) : (optionalText(input.keyId, meta.keyIdLabel, 255) ?? '');
    }
    const keySecret = optionalText(input.keySecret, 'Key secret', 255);
    if (keySecret) data.keySecretEnc = encryptSecret(keySecret);
    const webhookSecret = optionalText(input.webhookSecret, 'Webhook secret', 255);
    if (webhookSecret) data.webhookSecretEnc = encryptSecret(webhookSecret);

    const credentialsChanged = Boolean(data.mode || data.keyId !== undefined || keySecret);
    if (credentialsChanged) {
      // New keys must pass a fresh test before payments go through them.
      Object.assign(data, { lastTestOk: null, lastTestMessage: null, lastTestedAt: null, isActive: false });
    }

    const gateway = await this.prisma.paymentGateway.update({ where: { id }, data });
    await this.auditLog.record({
      actorId: adminId,
      action: 'PAYMENT_GATEWAY_UPDATED',
      entityType: 'PaymentGateway',
      entityId: id,
      before: { displayName: existing.displayName, mode: existing.mode, keyId: existing.keyId, isActive: existing.isActive },
      after: {
        displayName: gateway.displayName,
        mode: gateway.mode,
        keyId: gateway.keyId,
        isActive: gateway.isActive,
        keySecretChanged: Boolean(keySecret),
        webhookSecretChanged: Boolean(webhookSecret),
      },
    });
    return this.toView(gateway);
  }

  async remove(id: string, adminId: string) {
    const gateway = await this.find(id);
    const used = await this.prisma.gatewayPaymentAttempt.count({ where: { gatewayId: id } });
    if (used > 0) {
      throw new BadRequestException('This gateway has payment history, so it cannot be deleted. Turn it off instead.');
    }
    await this.prisma.paymentGateway.delete({ where: { id } });
    await this.auditLog.record({
      actorId: adminId,
      action: 'PAYMENT_GATEWAY_DELETED',
      entityType: 'PaymentGateway',
      entityId: id,
      before: { provider: gateway.provider, displayName: gateway.displayName, mode: gateway.mode },
    });
    return { deleted: true };
  }

  credentials(gateway: PaymentGateway): GatewayCredentials {
    return {
      keyId: gateway.keyId,
      keySecret: decryptSecret(gateway.keySecretEnc),
      webhookSecret: gateway.webhookSecretEnc ? decryptSecret(gateway.webhookSecretEnc) : null,
      mode: gateway.mode,
    };
  }

  async test(id: string, adminId: string) {
    const gateway = await this.find(id);
    let ok = true;
    let message = 'Connected successfully.';
    try {
      await getAdapter(gateway.provider).testCredentials(this.credentials(gateway));
    } catch (error) {
      ok = false;
      message = error instanceof GatewayError || error instanceof Error ? error.message : 'Connection test failed.';
    }
    const updated = await this.prisma.paymentGateway.update({
      where: { id },
      data: { lastTestedAt: new Date(), lastTestOk: ok, lastTestMessage: message.slice(0, 500), ...(ok ? {} : { isActive: false }) },
    });
    await this.auditLog.record({
      actorId: adminId,
      action: 'PAYMENT_GATEWAY_TESTED',
      entityType: 'PaymentGateway',
      entityId: id,
      after: { ok, message },
    });
    return this.toView(updated);
  }

  /** Turns this gateway on and every other one off: invoices then collect through it. */
  async activate(id: string, adminId: string) {
    const gateway = await this.find(id);
    if (!isOffered(gateway.provider)) {
      throw new BadRequestException(`${getAdapter(gateway.provider).meta.label} is no longer offered and cannot be turned on.`);
    }
    if (!gateway.lastTestOk) {
      throw new BadRequestException('Test the connection successfully before turning this gateway on.');
    }
    await this.prisma.$transaction([
      this.prisma.paymentGateway.updateMany({ where: { id: { not: id }, isActive: true }, data: { isActive: false } }),
      this.prisma.paymentGateway.update({ where: { id }, data: { isActive: true } }),
    ]);
    await this.auditLog.record({
      actorId: adminId,
      action: 'PAYMENT_GATEWAY_ACTIVATED',
      entityType: 'PaymentGateway',
      entityId: id,
      after: { provider: gateway.provider, mode: gateway.mode },
    });
    return this.list();
  }

  /** Turns online payments off: invoices go back to the manual UTR flow. */
  async deactivate(id: string, adminId: string) {
    await this.find(id);
    await this.prisma.paymentGateway.update({ where: { id }, data: { isActive: false } });
    await this.auditLog.record({
      actorId: adminId,
      action: 'PAYMENT_GATEWAY_DEACTIVATED',
      entityType: 'PaymentGateway',
      entityId: id,
    });
    return this.list();
  }

  /** The gateway new payments go through. One switched on before its provider was retired does not count. */
  getActive() {
    return this.prisma.paymentGateway.findFirst({ where: { isActive: true, provider: { in: offeredProviderIds() } } });
  }

  /** Safe summary for the public pay page and the developer admin. */
  async activeSummary() {
    const gateway = await this.getActive();
    return gateway
      ? {
          enabled: true,
          provider: gateway.provider,
          displayName: gateway.displayName,
          mode: gateway.mode,
          // Public by design: Paddle's checkout runs in the browser with this token.
          ...(gateway.provider === 'PADDLE' ? { clientToken: gateway.keyId } : {}),
        }
      : { enabled: false as const };
  }

  async recentAttempts(limit = 50) {
    const attempts = await this.prisma.gatewayPaymentAttempt.findMany({
      orderBy: { createdAt: 'desc' },
      take: limit,
      include: {
        gateway: { select: { displayName: true, mode: true } },
        invoice: { select: { invoiceNumber: true, tenant: { select: { name: true } } } },
        payment: { select: { status: true, receipts: { select: { receiptNumber: true }, take: 1 } } },
      },
    });
    return attempts.map((a) => ({
      id: a.id,
      gateway: a.gateway.displayName,
      mode: a.gateway.mode,
      invoiceId: a.invoiceId,
      invoiceNumber: a.invoice.invoiceNumber,
      customer: a.invoice.tenant?.name ?? '—',
      status: a.status,
      amount: Number(a.amount),
      amountPaid: a.amountPaid === null ? null : Number(a.amountPaid),
      method: a.method,
      gatewayOrderId: a.gatewayOrderId,
      gatewayPaymentId: a.gatewayPaymentId,
      paymentStatus: a.payment?.status ?? null,
      receiptNumber: a.payment?.receipts[0]?.receiptNumber ?? null,
      failureReason: a.failureReason,
      createdAt: a.createdAt,
      paidAt: a.paidAt,
    }));
  }
}
