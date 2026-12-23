import { describe, expect, it } from 'vitest';
import { renderEmailTemplate } from './email-templates.js';
import { companyVars, greetingName } from './template-vars.js';

const render = (body: string) =>
  renderEmailTemplate({ type: 'INVOICE', subject: 'Subject', body, toEmail: 'a@example.com', companyName: 'Acme' });

describe('customer email rendering', () => {
  it('turns web addresses in the text into links, leaving trailing punctuation out', () => {
    const { html } = render('Payment Link: https://pay.example.com/pay/abc-123.');
    expect(html).toContain('<a href="https://pay.example.com/pay/abc-123" target="_blank"');
    expect(html).toContain('</a>.');
  });

  it('does not let text break out of a link or inject markup', () => {
    const { html } = render('See https://x.example/"onmouseover="alert(1) and <script>alert(1)</script>');
    expect(html).not.toContain('"onmouseover="');
    expect(html).not.toContain('<script>');
  });

  it('leaves non-web schemes as plain text', () => {
    expect(render('javascript:alert(1)').html).not.toContain('href="javascript:');
  });

  it('drops the section marker from the plain-text version', () => {
    const { text } = render('First part\n---\nSecond part');
    expect(text).toContain('First part\n\nSecond part');
    expect(text).not.toContain('---');
  });
});

describe('email template variables', () => {
  it('greet the contact person, or the customer when the contact has no name', () => {
    expect(greetingName({ name: ' Rahul Varghese ' }, 'Mar Thoma School')).toBe('Rahul Varghese');
    expect(greetingName({ name: '' }, 'Mar Thoma School')).toBe('Mar Thoma School');
    expect(greetingName(null, 'Mar Thoma School')).toBe('Mar Thoma School');
  });

  it('sign with the company details from settings', () => {
    expect(companyVars({ companyName: 'Aionpixel', companyEmail: 'info@x.com', companyPhone: '+91 1' })).toEqual({
      companyName: 'Aionpixel', companyEmail: 'info@x.com', companyPhone: '+91 1',
    });
    expect(companyVars({}).companyName).toBe('CortexNow');
  });
});
