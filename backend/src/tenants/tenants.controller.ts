import { Body, Controller, Get, Param, Patch, Post } from '@nestjs/common';
import { CurrentUser } from '@nestjs/authentication';
import type { AuthUser } from '../auth/credentials.service.js';
import { TenantsService } from './tenants.service.js';
import { CredentialsService } from '../auth/credentials.service.js';

@Controller('schools')
export class TenantsController {
  constructor(private readonly tenants: TenantsService, private readonly credentials: CredentialsService) {}

  @Get('platform-clients/:clientId/admins')
  listClientAdmins(@Param('clientId') clientId: string) { return this.credentials.listClientAdmins(clientId); }

  @Post('platform-clients/:clientId/admins')
  async registerClientAdmin(@Param('clientId') clientId: string, @Body() body: { name?: string; email?: string; password?: string; roleTemplateId?: string }) { if (!body.name || !body.email || !body.password) throw new Error('Name, email and password are required.'); return this.credentials.registerClientAdmin({ name: body.name, email: body.email, password: body.password, clientTenantId: clientId, roleTemplateId: body.roleTemplateId }); }

  @Get('platform-clients/admins/:adminId/permissions')
  adminPermissions(@Param('adminId') adminId: string) { return this.credentials.getAdminPermissions(adminId); }

  @Patch('platform-clients/admins/:adminId/permissions')
  saveAdminPermissions(@Param('adminId') adminId: string, @Body() body: { pages?: { pageId: string; canView: boolean }[]; features?: { featureId: string; enabled: boolean }[] }) {
    return this.credentials.saveAdminPermissions(adminId, body.pages ?? [], body.features ?? []);
  }

  @Get()
  list() {
    return this.tenants.list();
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
