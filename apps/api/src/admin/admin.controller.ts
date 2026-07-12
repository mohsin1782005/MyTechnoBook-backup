import { Controller, Get, Patch, Param, Body } from '@nestjs/common';
import { AdminService } from './admin.service';
import { Roles } from '../common/decorators/roles.decorator';

@Controller('admin')
@Roles('SUPER_ADMIN')
export class AdminController {
  constructor(private adminService: AdminService) {}

  @Get('tenants')
  async getAllTenants() {
    return this.adminService.getAllTenants();
  }

  @Patch('tenants/:id/approve')
  async approveTenant(@Param('id') id: string) {
    return this.adminService.approveTenant(id);
  }

  @Patch('tenants/:id/suspend')
  async suspendTenant(@Param('id') id: string) {
    return this.adminService.suspendTenant(id);
  }
}