import { Controller, Get, Post, Patch, Body, Param, Request } from '@nestjs/common';
import { IsEmail, IsOptional, IsString, MinLength } from 'class-validator';
import { StaffService } from './staff.service';
import { Roles } from '../common/decorators/roles.decorator';
import { createClient } from '@supabase/supabase-js';

// MED-01: a staff invite creates a real Supabase auth user and emails a temp
// password - one of the highest-risk inputs in the app alongside auth's own
// DTOs. `role` is deliberately left as a plain string (not @IsIn) - the
// authoritative allow-list already lives in staff.service.ts's
// INVITABLE_ROLES check, and duplicating it here would be a second copy
// that could silently drift out of sync.
class InviteStaffDto {
  @IsString()
  @MinLength(1)
  name!: string;

  // Section 2.2: optional now - a real business's branch staff may not
  // have email addresses. Omitted entirely -> a generated Staff ID
  // (email-shaped placeholder identifier) is used instead; see
  // staff.service.ts's inviteStaff() for the full split.
  @IsOptional()
  @IsEmail()
  email?: string;

  @IsString()
  @MinLength(1)
  role!: string;

  @IsOptional()
  @IsString()
  branchId?: string;
}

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

  // Section 2 (Ex-Staff): permanently-deleted staff, separate from the
  // active list above. No route-ordering conflict with a `:id` param
  // route - this controller doesn't have a GET :id at all.
  @Get('ex-staff')
  async getExStaff(@Request() req: any) {
    return this.staffService.getExStaff(req.user.tenantId);
  }

  @Post()
  async inviteStaff(@Request() req: any, @Body() body: InviteStaffDto) {
    return this.staffService.inviteStaff(
      req.user.tenantId,
      body.name,
      body.email,
      body.role,
      body.branchId,
      this.supabase,
      req.user.id,
    );
  }

  @Patch(':id/deactivate')
  async deactivateStaff(@Request() req: any, @Param('id') id: string) {
    return this.staffService.deactivateStaff(req.user.tenantId, id, req.user.id);
  }

  @Patch(':id/reactivate')
  async reactivateStaff(@Request() req: any, @Param('id') id: string) {
    return this.staffService.reactivateStaff(req.user.tenantId, id, req.user.id);
  }

  // Section 2 (Ex-Staff): distinct from deactivate/reactivate above -
  // PATCH (not a literal HTTP DELETE) to match this controller's existing
  // convention for status-changing actions, since this is a soft status
  // change (deletedAt), never a hard delete - "no hard delete, ever" per
  // the same rule staff accounts have always followed.
  @Patch(':id/delete')
  async deleteStaff(@Request() req: any, @Param('id') id: string) {
    return this.staffService.deleteStaff(req.user.tenantId, id, req.user.id, this.supabase);
  }
}
