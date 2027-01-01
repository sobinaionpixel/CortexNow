import { join, resolve } from 'node:path';

/** Address of the admin and pay-page app (FRONTEND_URL). */
export function frontendUrl(): string {
  return process.env.FRONTEND_URL?.trim() || 'http://localhost:3001';
}

/**
 * Address at which customers' browsers, email clients and gateways reach this
 * server: BACKEND_PUBLIC_URL, or the older PUBLIC_URL, or this machine's port.
 */
export function backendPublicUrl(): string {
  return (process.env.BACKEND_PUBLIC_URL?.trim() || process.env.PUBLIC_URL?.trim() || `http://localhost:${process.env.PORT ?? 3000}`).replace(/\/+$/, '');
}

/** A stored upload path such as /uploads/logos/x.png as a full URL; full URLs are returned unchanged. */
export function publicUploadUrl(stored: string): string {
  const value = stored.trim();
  return /^https?:\/\//i.test(value) ? value : `${backendPublicUrl()}${value}`;
}

/**
 * Folder for uploaded logos, signatures and QR codes. Set UPLOADS_DIR to a
 * folder outside the app in production so uploads survive a redeploy;
 * defaults to backend/uploads as before.
 */
export function uploadsRoot(): string {
  return resolve(process.env.UPLOADS_DIR?.trim() || join(process.cwd(), 'uploads'));
}
