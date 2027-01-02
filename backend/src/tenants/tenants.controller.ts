import { BadRequestException, Body, Controller, ForbiddenException, Get, Param, Patch, Post } from '@nestjs/common';
import { CurrentUser } from '@nestjs/authentication';
import type { AuthUser } from '../auth/credentials.service.js';
import { TenantsService } from './tenants.service.js';
import { CredentialsService } from '../auth/credentials.service.js';

const STAFF_PAGE_KEYS = new Set(['settings']);
const STAFF_FEATURE_KEYS = new Set([
  'route-email-templates', 'route-email-logs', 'route-audit-logs', 'route-settings', 'route-change-password',
  'settings-invoice-pdf', 'settings-receipt-pdf', 'settings-numbering', 'settings-bank-account', 'settings-smtp', 'settings-reminders', 'route-payment-gateways',
]);

@Controller('schools')
export class TenantsController {
  constructor(private readonly tenants: TenantsService, private readonly credentials: CredentialsService) {}

  @Get('staff')
  async staff(@CurrentUser() user: AuthUser) {
    if (!user.clientTenantId || !['BUSINESS_OWNER', 'STAFF'].includes(user.role)) return [];
    return (await this.credentials.listClientAdmins(user.clientTenantId)).filter((admin) => admin.role === 'STAFF');
  }

  @Post('staff')
  async registerStaff(@Body() body: { name?: string; email?: string; password?: string }, @CurrentUser() user: AuthUser) {
    if (user.role !== 'BUSINESS_OWNER' || !user.clientTenantId) throw new ForbiddenException('Only the Business Owner can manage staff.');
    if (!body.name || !body.email || !body.password) throw new BadRequestException('Name, email and password are required.');
    if (body.password.length < 8) throw new BadRequestException('Password must be at least 8 characters.');
    return this.credentials.registerClientAdmin({ name: body.name, email: body.email, password: body.password, clientTenantId: user.clientTenantId, role: 'STAFF' });
  }

  @Patch('staff/:staffId/permissions')
  async updateStaffPermissions(@Param('staffId') staffId: string, @Body() body: { pages?: { pageId: string; canView: boolean }[]; features?: { featureId: string; enabled: boolean }[] }, @CurrentUser() user: AuthUser) {
    if (user.role !== 'BUSINESS_OWNER' || !user.clientTenantId) throw new ForbiddenException('Only the Business Owner can manage staff.');
    const staff = await this.credentials.findClientAdmin(staffId);
    if (!staff || staff.clientTenantId !== user.clientTenantId || staff.role !== 'STAFF') throw new BadRequestException('Staff member not found.');
    // Only what the Staff & Permissions page offers: the Administration page and the features below.
    const catalogue = await this.credentials.getAdminPermissions(staffId);
    const pageIds = new Set(catalogue.pages.filter((p) => STAFF_PAGE_KEYS.has(p.key)).map((p) => p.id));
    const featureIds = new Set(catalogue.features.filter((f) => STAFF_FEATURE_KEYS.has(f.key)).map((f) => f.id));
    return this.credentials.saveAdminPermissions(staffId, (body.pages ?? []).filter((p) => pageIds.has(p.pageId)), (body.features ?? []).filter((f) => featureIds.has(f.featureId)));
  }

  @Post('staff/:staffId/password-reset')
  async sendStaffPasswordReset(@Param('staffId') staffId: string, @CurrentUser() user: AuthUser) {
    if (user.role !== 'BUSINESS_OWNER' || !user.clientTenantId) throw new ForbiddenException('Only the Business Owner can manage staff.');
    const staff = await this.credentials.findClientAdmin(staffId);
    if (!staff || staff.clientTenantId !== user.clientTenantId || staff.role !== 'STAFF') throw new BadRequestException('Staff member not found.');
    const account = await this.credentials.findClientAdminContact(staffId);
    await this.credentials.requestPasswordReset(account.email);
    return { message: 'Password reset email sent.' };
  }

  @Get('platform-clients/:clientId/admins')
  async listClientAdmins(@Param('clientId') clientId: string) { return (await this.credentials.listClientAdmins(clientId)).filter((admin) => admin.role === 'BUSINESS_OWNER'); }

  @Post('platform-clients/:clientId/admins')
  async registerClientAdmin(@Param('clientId') clientId: string, @Body() body: { name?: string; email?: string; password?: string; roleTemplateId?: string }) { if (!body?.name || !body?.email || !body?.password) throw new BadRequestException('Name, email and password are required.'); return this.credentials.registerClientAdmin({ name: body.name, email: body.email, password: body.password, clientTenantId: clientId, roleTemplateId: body.roleTemplateId }); }

  @Get('platform-clients/admins/:adminId/permissions')
  async adminPermissions(@Param('adminId') adminId: string, @CurrentUser() user: AuthUser) {
    // The Super Admin reads anyone's; a Business Owner only their own staff (the User Permissions page).
    if (user.role !== 'SUPER_ADMIN') {
      const target = await this.credentials.findClientAdmin(adminId);
      if (!target || target.role !== 'STAFF' || !user.clientTenantId || target.clientTenantId !== user.clientTenantId) {
        throw new ForbiddenException('You do not have permission to do this.');
      }
    }
    return this.credentials.getAdminPermissions(adminId);
  }

  @Post('platform-clients/admins/:adminId/password-reset')
  async sendTenantAdminPasswordReset(@Param('adminId') adminId: string) {
    const account = await this.credentials.findClientAdminContact(adminId);
    await this.credentials.requestPasswordReset(account.email);
    return { message: 'Password reset email sent.' };
  }

  @Patch('platform-clients/admins/:adminId/permissions')
  saveAdminPermissions(@Param('adminId') adminId: string, @Body() body: { pages?: { pageId: string; canView: boolean }[]; features?: { featureId: string; enabled: boolean }[] }) {
    return this.credentials.saveAdminPermissions(adminId, body.pages ?? [], body.features ?? []);
  }

  @Get()
  list() {
    return this.tenants.list();
  }

  @Post(':id/welcome-email')
  sendWelcomeEmail(@Param('id') id: string) {
    return this.tenants.sendWelcomeEmail(id);
  }

  @Get('platform-clients')
  listClientTenants() { return this.tenants.listClientTenants(); }

  @Get('overview')
  overview() {
    return this.tenants.getOverview();
  }

  @Get(':id')
  getById(@Param('id') id: string) {
    return this.tenants.getById(id);
  }

  @Get(':id/features')
  features(@Param('id') id: string) { return this.tenants.listFeatures(id); }

  @Patch(':id/features')
  updateFeatures(@Param('id') id: string, @Body() body: { items?: { featureId: string; enabled: boolean }[] }) {
    return this.tenants.updateFeatures(id, Array.isArray(body?.items) ? body.items : []);
  }

  @Get(':id/role-templates')
  roleTemplates(@Param('id') id: string) { return this.tenants.listRoleTemplates(id); }

  @Post(':id/role-templates')
  createRoleTemplate(@Param('id') id: string, @Body() body: { name?: string }) { return this.tenants.createRoleTemplate(id, body.name ?? 'Business Owner'); }

  @Patch(':id/role-templates/:roleId/pages')
  updateRolePages(@Param('roleId') roleId: string, @Body() body: { items?: { pageId: string; canView: boolean }[] }) { return this.tenants.updateRolePages(roleId, body.items ?? []); }

  @Post()
  create(@Body() body: Parameters<TenantsService['create']>[0], @CurrentUser() user: AuthUser) {
    return this.tenants.create(body, user.id);
  }

  @Patch(':id')
  update(@Param('id') id: string, @Body() body: Parameters<TenantsService['update']>[1], @CurrentUser() user: AuthUser) {
    return this.tenants.update(id, body, user.id);
  }

  @Patch(':id/status')
  updateStatus(@Param('id') id: string, @Body() body: { status: string }, @CurrentUser() user: AuthUser) {
    return this.tenants.updateStatus(id, body?.status, user.id);
  }
}
