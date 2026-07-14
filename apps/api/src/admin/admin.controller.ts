import { Controller, Get, Patch, Post, Param, Body } from '@nestjs/common';
import { AdminService } from './admin.service';
import { Roles } from '../common/decorators/roles.decorator';
import { createClient } from '@supabase/supabase-js';

@Controller('admin')
@Roles('SUPER_ADMIN')
export class AdminController {
  private supabase = createClient(
    process.env.SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_KEY!,
  );

  constructor(private adminService: AdminService) {}

  @Get('tenants')
  async getAllTenants() {
    return this.adminService.getAllTenants();
  }

  @Get('tenants/:id')
  async getTenantById(@Param('id') id: string) {
    return this.adminService.getTenantById(id);
  }

  @Patch('tenants/:id/approve')
  async approveTenant(@Param('id') id: string) {
    return this.adminService.approveTenant(id, 'superadmin');
  }

  @Patch('tenants/:id/suspend')
  async suspendTenant(@Param('id') id: string) {
    return this.adminService.suspendTenant(id);
  }

  @Post('tenants/:id/branches')
  async createBranch(
    @Param('id') tenantId: string,
    @Body() body: { name: string; location?: string },
  ) {
    return this.adminService.createBranch(tenantId, body.name, body.location);
  }

  @Post('branches/:id/tills')
  async createTill(
    @Param('id') branchId: string,
    @Body() body: { label: string; tenantId: string },
  ) {
    return this.adminService.createTill(branchId, body.label, body.tenantId);
  }

  @Post('tenants/:id/users')
  async createAdminUser(
    @Param('id') tenantId: string,
    @Body() body: { name: string; email: string; password: string },
  ) {
    return this.adminService.createAdminUser(
      tenantId,
      body.name,
      body.email,
      body.password,
      this.supabase,
    );
  }
}