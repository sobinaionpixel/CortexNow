import type { NextFunction, Request, Response } from 'express';

/**
 * Security headers on every backend response. The API only returns JSON, PDFs
 * and uploaded images, so the default policy allows nothing to run or be
 * framed; the one HTML page (the PayU redirect) sets its own narrower policy.
 */
export function securityHeaders(req: Request, res: Response, next: NextFunction) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'no-referrer');
  // Logos and QR codes are shown by the admin app and in emails, which are other origins.
  res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
  res.setHeader('Content-Security-Policy', "default-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'");
  if (process.env.NODE_ENV === 'production') {
    res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  }
  next();
}
