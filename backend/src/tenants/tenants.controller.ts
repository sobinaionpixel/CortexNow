import { Body, Controller, Get, Param, Patch, Post } from '@nestjs/common';
import { CurrentUser } from '@nestjs/authentication';
import type { AuthUser } from '../auth/credentials.service.js';
import { TenantsService } from './tenants.service.js';

@Controller('schools')
export class TenantsController {
  constructor(private readonly tenants: TenantsService) {}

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
