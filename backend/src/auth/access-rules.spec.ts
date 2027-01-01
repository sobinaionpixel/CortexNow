import { describe, expect, it } from 'vitest';
import { canAccess, findRule } from './access-rules.js';

// Every route the backend mapped on 1 Jan 2027. A new route must get a rule in
// access-rules.ts (otherwise only the Super Admin can call it): add it here too.
const ROUTES: [string, string][] = [
  ['GET', '/'],
  ['GET', '/audit-logs'],
  ['POST', '/auth/change-password'],
  ['POST', '/auth/forgot-password'],
  ['POST', '/auth/login'],
  ['POST', '/auth/reset-password'],
  ['POST', '/auth/session'],
  ['GET', '/count-changes'],
  ['POST', '/count-changes/:id/approve'],
  ['POST', '/count-changes/:id/reject'],
  ['GET', '/customer-categories'],
  ['POST', '/customer-categories'],
  ['DELETE', '/customer-categories/:id'],
  ['PATCH', '/customer-categories/:id'],
  ['GET', '/dashboard/summary'],
  ['GET', '/email-logs'],
  ['GET', '/email-logs/overdue-reminders'],
  ['POST', '/email-logs/reminders/:invoiceId'],
  ['GET', '/email-template-definitions'],
  ['GET', '/email-template-definitions/:id'],
  ['PATCH', '/email-template-definitions/:id'],
  ['POST', '/email-template-definitions/:id/preview'],
  ['GET', '/email-templates'],
  ['GET', '/email-templates/:type/preview'],
  ['GET', '/health'],
  ['GET', '/engagements'],
  ['POST', '/engagements'],
  ['GET', '/engagements/:id'],
  ['POST', '/engagements/:id/cancel'],
  ['POST', '/engagements/:id/complete'],
  ['POST', '/engagements/:id/pause'],
  ['POST', '/engagements/:id/resume'],
  ['POST', '/engagements/trigger-recurring'],
  ['GET', '/invoices'],
  ['GET', '/invoices/:id'],
  ['POST', '/invoices/:id/cancel'],
  ['GET', '/invoices/:id/pdf'],
  ['POST', '/invoices/:id/send-email'],
  ['POST', '/invoices/:id/send-reminder'],
  ['GET', '/payment-gateways'],
  ['POST', '/payment-gateways'],
  ['DELETE', '/payment-gateways/:id'],
  ['PATCH', '/payment-gateways/:id'],
  ['POST', '/payment-gateways/:id/activate'],
  ['POST', '/payment-gateways/:id/deactivate'],
  ['POST', '/payment-gateways/:id/test'],
  ['GET', '/payment-gateways/attempts'],
  ['POST', '/payment-gateways/attempts/:id/recheck'],
  ['GET', '/payment-gateways/providers'],
  ['GET', '/payment-gateways/status'],
  ['GET', '/payment-methods'],
  ['GET', '/payments'],
  ['POST', '/payments'],
  ['GET', '/payments/:id'],
  ['POST', '/payments/:id/verify'],
  ['GET', '/plans'],
  ['POST', '/plans'],
  ['DELETE', '/plans/:id'],
  ['GET', '/plans/:id'],
  ['PATCH', '/plans/:id'],
  ['GET', '/proformas'],
  ['POST', '/proformas'],
  ['GET', '/proformas/:id'],
  ['POST', '/proformas/:id/cancel'],
  ['POST', '/proformas/:id/confirm'],
  ['POST', '/proformas/:id/convert'],
  ['PATCH', '/proformas/:id/edit'],
  ['PATCH', '/proformas/:id/items/:itemId'],
  ['PATCH', '/proformas/:id/number'],
  ['POST', '/proformas/:id/send-email'],
  ['GET', '/public/checkout/:attemptId/redirect'],
  ['GET', '/public/invoices/:id'],
  ['POST', '/public/invoices/:id/checkout'],
  ['POST', '/public/invoices/:id/checkout/confirm'],
  ['GET', '/public/invoices/:invoiceId/receipt-pdf'],
  ['POST', '/public/payment-gateways/:provider/return/:invoiceId'],
  ['POST', '/public/payment-gateways/:provider/webhook'],
  ['GET', '/receipts'],
  ['GET', '/receipts/:id'],
  ['PATCH', '/receipts/:id/number'],
  ['PATCH', '/receipts/:id/payment-details'],
  ['GET', '/receipts/:id/pdf'],
  ['POST', '/receipts/:id/send-email'],
  ['GET', '/reports/collection'],
  ['GET', '/reports/discount'],
  ['GET', '/reports/overdue'],
  ['GET', '/reports/payment'],
  ['GET', '/reports/pending'],
  ['GET', '/reports/school-billing'],
  ['GET', '/reports/student-count'],
  ['GET', '/reports/subscription'],
  ['GET', '/reports/tax'],
  ['GET', '/schools'],
  ['POST', '/schools'],
  ['GET', '/schools/:id'],
  ['PATCH', '/schools/:id'],
  ['GET', '/schools/:id/features'],
  ['PATCH', '/schools/:id/features'],
  ['GET', '/schools/:id/role-templates'],
  ['POST', '/schools/:id/role-templates'],
  ['PATCH', '/schools/:id/role-templates/:roleId/pages'],
  ['PATCH', '/schools/:id/status'],
  ['GET', '/schools/overview'],
  ['GET', '/schools/platform-clients'],
  ['GET', '/schools/platform-clients/:clientId/admins'],
  ['POST', '/schools/platform-clients/:clientId/admins'],
  ['POST', '/schools/platform-clients/admins/:adminId/password-reset'],
  ['GET', '/schools/platform-clients/admins/:adminId/permissions'],
  ['PATCH', '/schools/platform-clients/admins/:adminId/permissions'],
  ['GET', '/schools/staff'],
  ['POST', '/schools/staff'],
  ['POST', '/schools/staff/:staffId/password-reset'],
  ['PATCH', '/schools/staff/:staffId/permissions'],
  ['GET', '/settings'],
  ['PATCH', '/settings'],
  ['POST', '/settings/logo'],
  ['POST', '/settings/qr-code'],
  ['GET', '/subscription-plans'],
  ['POST', '/subscription-plans'],
  ['DELETE', '/subscription-plans/:id'],
  ['GET', '/subscription-plans/:id'],
  ['PATCH', '/subscription-plans/:id'],
  ['GET', '/subscription-plans/by-plan/:planId'],
  ['GET', '/subscription-plans/default/:planId'],
  ['GET', '/subscriptions'],
  ['POST', '/subscriptions'],
  ['GET', '/subscriptions/:id'],
  ['POST', '/subscriptions/:id/count-changes'],
];

const owner = { role: 'BUSINESS_OWNER', pagePermissions: ['dashboard', 'customers', 'catalog', 'subscriptions', 'billing-payments', 'reports', 'settings'], featurePermissions: ['route-reports', 'route-payment-reminders', 'route-email-templates', 'route-email-logs', 'route-audit-logs', 'route-settings', 'route-change-password'] };
const bareStaff = { role: 'STAFF', pagePermissions: ['dashboard', 'customers', 'catalog', 'subscriptions', 'billing-payments', 'reports'], featurePermissions: ['route-reports', 'route-payment-reminders'] };

describe('access rules', () => {
  it('has a rule for every mapped route', () => {
    expect(ROUTES.filter(([m, p]) => !findRule(m, p))).toEqual([]);
  });

  it('lets the Super Admin call everything', () => {
    for (const [m, p] of ROUTES) expect(canAccess({ role: 'SUPER_ADMIN' }, m, p)).toBe(true);
  });

  it('keeps Developer Admin routes to the Super Admin', () => {
    for (const user of [owner, bareStaff]) {
      expect(canAccess(user, 'GET', '/schools/platform-clients')).toBe(false);
      expect(canAccess(user, 'POST', '/schools/platform-clients/:clientId/admins')).toBe(false);
      expect(canAccess(user, 'PATCH', '/schools/platform-clients/admins/:adminId/permissions')).toBe(false);
      expect(canAccess(user, 'PATCH', '/schools/:id/features')).toBe(false);
    }
  });

  it('gives staff only what was turned on', () => {
    expect(canAccess(bareStaff, 'GET', '/invoices')).toBe(true);
    expect(canAccess(bareStaff, 'GET', '/audit-logs')).toBe(false);
    expect(canAccess(bareStaff, 'PATCH', '/settings')).toBe(false);
    expect(canAccess(bareStaff, 'GET', '/settings')).toBe(true);
    const withLogs = { ...bareStaff, pagePermissions: [...bareStaff.pagePermissions, 'settings'], featurePermissions: [...bareStaff.featurePermissions, 'route-email-logs'] };
    expect(canAccess(withLogs, 'GET', '/email-logs')).toBe(true);
    expect(canAccess(withLogs, 'GET', '/audit-logs')).toBe(false);
  });

  it('needs the gateway feature for gateway routes', () => {
    expect(canAccess(owner, 'GET', '/payment-gateways')).toBe(false);
    expect(canAccess({ ...owner, featurePermissions: [...owner.featurePermissions, 'route-payment-gateways'] }, 'GET', '/payment-gateways')).toBe(true);
  });

  it('refuses an unknown route to everyone but the Super Admin', () => {
    expect(canAccess(owner, 'GET', '/something-new')).toBe(false);
  });
});
