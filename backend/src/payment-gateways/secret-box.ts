import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from 'node:crypto';

/**
 * Encrypts gateway secrets at rest with AES-256-GCM.
 *
 * The key comes from PAYMENT_GATEWAY_ENCRYPTION_KEY (32 bytes, base64) when set.
 * Otherwise it is derived from JWT_SECRET, which the app already requires, so
 * secrets are never stored in plain text. Changing the key makes stored secrets
 * unreadable: re-enter them on the Payment gateways page.
 */
function key(): Buffer {
  const explicit = process.env.PAYMENT_GATEWAY_ENCRYPTION_KEY?.trim();
  if (explicit) {
    const buf = Buffer.from(explicit, 'base64');
    if (buf.length !== 32) throw new Error('PAYMENT_GATEWAY_ENCRYPTION_KEY must be 32 bytes, base64-encoded.');
    return buf;
  }
  const secret = process.env.JWT_SECRET;
  if (!secret) throw new Error('JWT_SECRET is required to encrypt payment gateway secrets.');
  return Buffer.from(hkdfSync('sha256', secret, 'cortexnow', 'payment-gateway-secrets', 32));
}

const VERSION = 'v1';

export function encryptSecret(plain: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key(), iv);
  const data = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return [VERSION, iv.toString('base64'), tag.toString('base64'), data.toString('base64')].join(':');
}

export function decryptSecret(stored: string): string {
  const [version, iv, tag, data] = stored.split(':');
  if (version !== VERSION || !iv || !tag || !data) throw new Error('Stored gateway secret is not in a readable format.');
  const decipher = createDecipheriv('aes-256-gcm', key(), Buffer.from(iv, 'base64'));
  decipher.setAuthTag(Buffer.from(tag, 'base64'));
  return Buffer.concat([decipher.update(Buffer.from(data, 'base64')), decipher.final()]).toString('utf8');
}
