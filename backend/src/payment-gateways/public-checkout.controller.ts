import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Req, Res, UseGuards } from '@nestjs/common';
import type { RawBodyRequest } from '@nestjs/common';
import type { Request, Response } from 'express';
import { Public } from '@nestjs/authentication';
import { ThrottlerGuard } from '@nestjs/throttler';
import { GatewayCheckoutService } from './gateway-checkout.service.js';
import { frontendUrl } from './urls.js';
import { getAdapter } from './gateway-registry.js';

const escapeHtml = (value: string) =>
  value.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

/**
 * Unauthenticated routes used by the customer's pay page and by the gateway.
 * They can start a checkout for the invoice's own balance and report its
 * result; they cannot change amounts, invoices or settings.
 */
@Public()
@Controller('public')
export class PublicCheckoutController {
  constructor(private readonly checkout: GatewayCheckoutService) {}

  @Post('invoices/:id/checkout')
  @UseGuards(ThrottlerGuard)
  @HttpCode(200)
  start(@Param('id', new ParseUUIDPipe()) id: string, @Body() body: unknown) {
    // Optional { amount } for a part payment; without it the whole balance is charged.
    const amount = body && typeof body === 'object' ? (body as { amount?: unknown }).amount : undefined;
    return this.checkout.startCheckout(id, amount);
  }

  @Post('invoices/:id/checkout/confirm')
  @UseGuards(ThrottlerGuard)
  @HttpCode(200)
  confirm(@Param('id', new ParseUUIDPipe()) id: string, @Body() body: unknown) {
    const params: Record<string, string> = {};
    if (body && typeof body === 'object') {
      for (const [key, value] of Object.entries(body)) {
        if (typeof value === 'string' && value.length <= 200) params[key] = value;
      }
    }
    return this.checkout.confirmReturn(id, params);
  }

  /**
   * For gateways whose checkout starts with a form POST (PayU): a page that
   * submits the signed checkout form to the gateway straight away. The address
   * holds the checkout's random id, which only the pay page is given.
   */
  @Get('checkout/:attemptId/redirect')
  @UseGuards(ThrottlerGuard)
  async redirect(@Param('attemptId', new ParseUUIDPipe()) attemptId: string, @Res() res: Response) {
    const result = await this.checkout.checkoutForm(attemptId);
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Referrer-Policy', 'no-referrer');
    // This page's inline script submits the signed form to the gateway (an https address).
    res.setHeader('Content-Security-Policy', "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; form-action https:; frame-ancestors 'none'; base-uri 'none'");
    if (!result) {
      res.status(410).type('html').send(
        '<!doctype html><meta charset="utf-8"><title>Payment link no longer valid</title>' +
          '<p style="font-family:sans-serif">This payment link is no longer valid: it has expired, or the amount due has changed. Go back to the invoice and click Pay again.</p>',
      );
      return;
    }
    const inputs = Object.entries(result.form.fields)
      .map(([name, value]) => `<input type="hidden" name="${escapeHtml(name)}" value="${escapeHtml(value)}">`)
      .join('');
    res.type('html').send(
      '<!doctype html><html><head><meta charset="utf-8"><title>Redirecting to payment…</title></head>' +
        '<body style="font-family:sans-serif;text-align:center;padding-top:15vh">' +
        `<form id="pay" method="post" action="${escapeHtml(result.form.action)}">${inputs}` +
        `<p>Taking you to ${escapeHtml(result.gateway)}…</p><button type="submit">Continue to payment</button></form>` +
        '<script>document.getElementById("pay").submit()</script></body></html>',
    );
  }

  /**
   * For gateways that send the customer back with a form POST: forwards the
   * browser to the pay page with the checkout's id, where the payment is then
   * confirmed with the gateway. Nothing is recorded here.
   */
  @Post('payment-gateways/:provider/return/:invoiceId')
  @UseGuards(ThrottlerGuard)
  postReturn(
    @Param('provider') provider: string,
    @Param('invoiceId', new ParseUUIDPipe()) invoiceId: string,
    @Body() body: unknown,
    @Res() res: Response,
  ) {
    const adapter = getAdapter(provider.toUpperCase());
    const picked = adapter.pickPostReturnParams?.(body && typeof body === 'object' ? (body as Record<string, unknown>) : {}) ?? {};
    const target = new URL(`${frontendUrl()}/pay/${invoiceId}`);
    target.searchParams.set('gateway_return', '1');
    for (const [key, value] of Object.entries(picked)) target.searchParams.set(key, value);
    res.redirect(303, target.toString());
  }

  /** Configure this URL in the gateway dashboard (shown on the Payment gateways page). */
  @Post('payment-gateways/:provider/webhook')
  @HttpCode(200)
  webhook(@Param('provider') provider: string, @Req() req: RawBodyRequest<Request>) {
    const headers: Record<string, string | undefined> = {};
    for (const [key, value] of Object.entries(req.headers)) headers[key.toLowerCase()] = Array.isArray(value) ? value[0] : value;
    return this.checkout.handleWebhook(provider, req.rawBody, headers);
  }
}
