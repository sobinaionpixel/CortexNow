import { describe, expect, it } from 'vitest';
import { payuFailureReason } from './payu.adapter.js';

describe('PayU failure reasons shown to the customer', () => {
  it('explains a payment left unfinished on the PayU page (PayU says "NO ERROR")', () => {
    // As PayU's test server reported it for CN-2026-12-0028.
    expect(
      payuFailureReason({ status: 'failure', unmappedstatus: 'bounced', error_Message: 'NO ERROR', field9: 'Category not recieved' }),
    ).toBe('The payment was not completed on the PayU page. No money was charged.');
  });

  it('explains a cancelled payment', () => {
    expect(payuFailureReason({ status: 'failure', unmappedstatus: 'userCancelled' })).toBe(
      'The payment was cancelled on the PayU page. No money was charged.',
    );
  });

  it("passes on PayU's message for a declined payment, never 'NO ERROR'", () => {
    expect(payuFailureReason({ status: 'failure', unmappedstatus: 'failed', error_Message: 'Insufficient funds' })).toBe(
      'The payment was declined: Insufficient funds. No money was charged.',
    );
    expect(payuFailureReason({ status: 'failure', error_Message: 'NO ERROR', field9: 'Card expired' })).toBe(
      'The payment was declined: Card expired. No money was charged.',
    );
    expect(payuFailureReason({ status: 'failure', error_Message: 'NO ERROR' })).toBe(
      'The payment was declined. No money was charged.',
    );
  });
});
