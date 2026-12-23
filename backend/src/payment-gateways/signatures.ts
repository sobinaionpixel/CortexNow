import { createHmac, timingSafeEqual } from 'node:crypto';

export function hmacHex(secret: string, data: string | Buffer) {
  return createHmac('sha256', secret).update(data).digest('hex');
}

/** Constant-time comparison of two signatures. */
export function sameSignature(expected: string, given: string | undefined) {
  if (!given) return false;
  const a = Buffer.from(expected);
  const b = Buffer.from(given);
  return a.length === b.length && timingSafeEqual(a, b);
}

/** Parses "t=123,v1=abc,v1=def" (Stripe) or "ts=123;h1=abc" (Paddle). */
export function parseSignatureHeader(header: string | undefined, separator: string) {
  const parts: Record<string, string[]> = {};
  for (const piece of (header ?? '').split(separator)) {
    const [key, ...rest] = piece.trim().split('=');
    if (key && rest.length) (parts[key] ??= []).push(rest.join('='));
  }
  return parts;
}

/** Rejects signatures older than five minutes, so a captured request cannot be replayed later. */
export function freshTimestamp(seconds: string | undefined, toleranceSeconds = 300) {
  const ts = Number(seconds);
  return Number.isFinite(ts) && Math.abs(Date.now() / 1000 - ts) <= toleranceSeconds;
}
