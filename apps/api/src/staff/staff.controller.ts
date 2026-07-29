import { Controller, Get, Post, Patch, Body, Param, Request } from '@nestjs/common';
import { StaffService } from './staff.service';
import { Roles } from '../common/decorators/roles.decorator';
import { createClient } from '@supabase/supabase-js';

@Controller('staff')
@Roles('ADMIN')
export class StaffController {
  private supabase = createClient(
    process.env.SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_KEY!,
  );

  constructor(private staffService: StaffService) {}

  @Get()
  async getStaff(@Request() req: any) {
    return this.staffService.getStaff(req.user.tenantId);
  }

  @Post()
  async inviteStaff(
    @Request() req: any,
    @Body() body: { name: string; email: string; role: string; branchId?: string },
  ) {
    return this.staffService.inviteStaff(
      req.user.tenantId,
      body.name,
      body.email,
      body.role,
      body.branchId,
      this.supabase,
    );
  }

  @Patch(':id/deactivate')
  async deactivateStaff(@Request() req: any, @Param('id') id: string) {
    return this.staffService.deactivateStaff(req.user.tenantId, id, req.user.id);
  }

  @Patch(':id/reactivate')
  async reactivateStaff(@Request() req: any, @Param('id') id: string) {
    return this.staffService.reactivateStaff(req.user.tenantId, id);
  }
}
