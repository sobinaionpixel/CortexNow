import { BadRequestException } from '@nestjs/common';
import type { PaymentGatewayAdapter } from './gateway-adapter.js';
import { RazorpayAdapter } from './adapters/razorpay.adapter.js';
import { EasebuzzAdapter } from './adapters/easebuzz.adapter.js';
import { PayUAdapter } from './adapters/payu.adapter.js';
import { PayPalAdapter } from './adapters/paypal.adapter.js';
import { PaddleAdapter } from './adapters/paddle.adapter.js';

/**
 * Gateways that can be added and switched on. To support another one, write
 * an adapter implementing PaymentGatewayAdapter and add it here: no database
 * change and no change to the billing code is needed.
 */
const OFFERED: PaymentGatewayAdapter[] = [new RazorpayAdapter(), new EasebuzzAdapter(), new PayUAdapter()];

/**
 * No longer offered, but still understood so that gateways saved earlier keep
 * their payment history and any open payment can still be confirmed. They
 * cannot be added or switched on. (Stripe, in adapters/stripe.adapter.ts, was
 * never saved anywhere and is not listed at all.)
 */
const RETIRED: PaymentGatewayAdapter[] = [new PayPalAdapter(), new PaddleAdapter()];

export function getAdapter(provider: string): PaymentGatewayAdapter {
  const adapter = [...OFFERED, ...RETIRED].find((a) => a.meta.provider === provider);
  if (!adapter) throw new BadRequestException(`Unsupported payment gateway: ${provider}.`);
  return adapter;
}

export function isOffered(provider: string) {
  return OFFERED.some((a) => a.meta.provider === provider);
}

export function offeredProviderIds() {
  return OFFERED.map((a) => a.meta.provider);
}

/** For the settings page: offered providers first; retired ones only to label saved gateways. */
export function listProviders() {
  return [...OFFERED.map((a) => ({ ...a.meta, offered: true })), ...RETIRED.map((a) => ({ ...a.meta, offered: false }))];
}
