/**
 * Server-side access rules for every API route.
 *
 * The Super Admin may call everything. Other signed-in accounts (Business
 * Owner, Staff) get exactly what the admin app already lets them open: each
 * route needs the page, and where relevant the feature, that its screen needs
 * in the sidebar and route guard (frontend/src/lib/permissions.ts). Developer
 * Admin routes are Super Admin only. A route missing from this table is
 * refused for everyone but the Super Admin, so a new endpoint is never open by
 * accident.
 */

export interface AccessUser {
  role: string;
  pagePermissions?: string[];
  featurePermissions?: string[];
}

type Rule =
  | { superAdminOnly: true }
  | { anySignedIn: true }
  | { page: string; feature?: string; roles?: string[] };

// Matched in order against `METHOD /route/:params` as Express declares it; the first match wins.
const RULES: [method: string, path: RegExp, rule: Rule][] = [
  // Sign-in, session refresh and the public pay pages (which may still be sent a token).
  ['*', /^\/$/, { anySignedIn: true }],
  ['*', /^\/auth\/(login|session|forgot-password|reset-password)$/, { anySignedIn: true }],
  ['*', /^\/public\//, { anySignedIn: true }],
  ['GET', /^\/health$/, { anySignedIn: true }],
  // The customer payment portal; the controller itself checks the account is a CUSTOMER.
  ['GET', /^\/customer-portal(\/|$)/, { anySignedIn: true }],

  // Developer Admin: platform clients, their admins and features, role templates.
  ['GET', /^\/schools\/platform-clients\/admins\/:adminId\/permissions$/, { page: 'settings', roles: ['BUSINESS_OWNER'] }], // the User Permissions page; the controller checks it is the owner's own staff
  ['*', /^\/schools\/platform-clients(\/|$)/, { superAdminOnly: true }],
  ['*', /^\/schools\/:id\/(features|role-templates)(\/|$)/, { superAdminOnly: true }],
  ['POST', /^\/engagements\/trigger-recurring$/, { superAdminOnly: true }],

  // Staff management: the controller also checks the Business Owner and the tenant.
  ['*', /^\/schools\/staff(\/|$)/, { page: 'settings', roles: ['BUSINESS_OWNER', 'STAFF'] }],

  // Account.
  ['POST', /^\/auth\/change-password$/, { page: 'settings', feature: 'route-change-password' }],

  // Overview and insights.
  ['GET', /^\/dashboard(\/|$)/, { page: 'dashboard' }],
  ['GET', /^\/reports(\/|$)/, { page: 'reports', feature: 'route-reports' }],

  // Customers.
  ['*', /^\/customer-categories(\/|$)/, { page: 'customers' }],
  ['*', /^\/schools(\/|$)/, { page: 'customers' }],

  // Catalog.
  ['*', /^\/plans(\/|$)/, { page: 'catalog' }],
  ['*', /^\/subscription-plans(\/|$)/, { page: 'catalog' }],

  // Subscriptions.
  ['*', /^\/engagements(\/|$)/, { page: 'subscriptions' }],
  ['*', /^\/subscriptions(\/|$)/, { page: 'subscriptions' }],
  ['*', /^\/count-changes(\/|$)/, { page: 'subscriptions' }],

  // Billing & payments.
  ['*', /^\/payment-gateways(\/|$)/, { page: 'billing-payments', feature: 'route-payment-gateways' }],
  ['*', /^\/email-logs\/(overdue-reminders|reminders)(\/|$)/, { page: 'billing-payments', feature: 'route-payment-reminders' }],
  ['*', /^\/(invoices|proformas|payments|payment-methods|receipts)(\/|$)/, { page: 'billing-payments' }],

  // Administration.
  ['*', /^\/email-template-definitions(\/|$)/, { page: 'settings', feature: 'route-email-templates' }],
  ['*', /^\/email-templates(\/|$)/, { page: 'settings', feature: 'route-email-templates' }],
  ['GET', /^\/email-logs$/, { page: 'settings', feature: 'route-email-logs' }],
  ['GET', /^\/audit-logs$/, { page: 'settings', feature: 'route-audit-logs' }],
  // Read by the invoice and receipt pages too (number prefixes); the controller trims it for staff.
  ['GET', /^\/settings$/, { anySignedIn: true }],
  ['*', /^\/settings(\/|$)/, { page: 'settings', feature: 'route-settings' }],
];

export function findRule(method: string, routePath: string): Rule | null {
  const m = method.toUpperCase();
  for (const [ruleMethod, path, rule] of RULES) {
    if ((ruleMethod === '*' || ruleMethod === m) && path.test(routePath)) return rule;
  }
  return null;
}

/** Whether a signed-in account may call this route. */
export function canAccess(user: AccessUser, method: string, routePath: string): boolean {
  if (user.role === 'SUPER_ADMIN') return true;
  const rule = findRule(method, routePath);
  if (!rule || 'superAdminOnly' in rule) return false;
  if ('anySignedIn' in rule) return true;
  if (rule.roles && !rule.roles.includes(user.role)) return false;
  if (!(user.pagePermissions ?? []).includes(rule.page)) return false;
  return !rule.feature || (user.featurePermissions ?? []).includes(rule.feature);
}
