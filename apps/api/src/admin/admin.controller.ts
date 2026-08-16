import {
  Controller,
  Get,
  Patch,
  Post,
  Delete,
  Param,
  Body,
  Request,
} from '@nestjs/common';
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

  // Section 6.5: must be registered before 'tenants/:id' below, or Express
  // would match "demo" as an :id param instead of this route.
  @Get('tenants/demo')
  async getDemoTenants() {
    return this.adminService.getDemoTenants();
  }

  @Get('tenants/:id')
  async getTenantById(@Param('id') id: string) {
    return this.adminService.getTenantById(id);
  }

  // LOW-01: previously hardcoded the literal string 'superadmin' here instead of the
  // real actor - harmless while nothing read approvedBy, but the audit log needs the
  // real user id to be a real audit trail rather than a placeholder.
  @Patch('tenants/:id/approve')
  async approveTenant(@Request() req: any, @Param('id') id: string) {
    return this.adminService.approveTenant(id, req.user.id);
  }

  @Patch('tenants/:id/suspend')
  async suspendTenant(@Request() req: any, @Param('id') id: string) {
    return this.adminService.suspendTenant(id, req.user.id);
  }

  // A business's own currency, same ownership pattern as branches/tills below: an
  // ADMIN can only ever act on their own tenant regardless of the path param.
  @Patch('tenants/:id/currency')
  @Roles('SUPER_ADMIN', 'ADMIN')
  async updateTenantCurrency(
    @Request() req: any,
    @Param('id') tenantId: string,
    @Body() body: { currency: string },
  ) {
    const isSuperAdmin = req.user.role === 'SUPER_ADMIN';
    const targetTenantId = isSuperAdmin ? tenantId : req.user.tenantId;
    return this.adminService.updateTenantCurrency(
      targetTenantId,
      body.currency,
      req.user.id,
    );
  }

  // Section 6.1/6.4: the trial-gate popup's (and Owner Dashboard trial
  // banner's) "Request Upgrade" button, now with an optional rough duration.
  // MANAGER included alongside ADMIN (not just the ADMIN-only pattern the
  // two endpoints above use) since a Manager can also see the gated
  // Accounting/CSV-import pages this popup lives on - always self-service on
  // the caller's own tenant, no SUPER_ADMIN-acting-for-another-tenant case
  // here.
  @Post('tenants/:id/upgrade-request')
  @Roles('ADMIN', 'MANAGER')
  async requestUpgrade(@Request() req: any, @Body() body: { months?: number }) {
    return this.adminService.requestUpgrade(req.user.tenantId, body?.months);
  }

  // Section 6.5: Super Admin's calendar-driven grant, from the Demo
  // Businesses tab - covers both a trial tenant's first-ever paid grant and
  // a lapsed tenant's renewal. SUPER_ADMIN-only (class default, no @Roles
  // override), unlike upgrade-request above which is self-service.
  @Patch('tenants/:id/grant-access')
  async grantAccess(
    @Request() req: any,
    @Param('id') id: string,
    @Body()
    body: {
      subscriptionStart: string;
      subscriptionEnd: string;
      planName?: string;
    },
  ) {
    return this.adminService.grantAccess(id, req.user.id, body);
  }

  // Section 6.5: soft-delete (see Tenant.deletedAt schema comment). SUPER_ADMIN-only.
  @Delete('tenants/:id')
  async deleteTenant(@Request() req: any, @Param('id') id: string) {
    return this.adminService.deleteTenant(id, req.user.id);
  }

  // Same ADMIN-acts-on-own-tenant pattern. Frontend converts the plain-English
  // "1 point per $X" / "Y points = $1" inputs into these raw decimals before sending.
  @Patch('tenants/:id/loyalty-rates')
  @Roles('SUPER_ADMIN', 'ADMIN')
  async updateLoyaltyRates(
    @Request() req: any,
    @Param('id') tenantId: string,
    @Body() body: { earnRate: number; redeemRate: number },
  ) {
    const isSuperAdmin = req.user.role === 'SUPER_ADMIN';
    const targetTenantId = isSuperAdmin ? tenantId : req.user.tenantId;
    return this.adminService.updateLoyaltyRates(
      targetTenantId,
      body.earnRate,
      body.redeemRate,
      req.user.id,
    );
  }

  // Same ADMIN-acts-on-own-tenant pattern once more.
  @Patch('tenants/:id/features')
  @Roles('SUPER_ADMIN', 'ADMIN')
  async updateFeatures(
    @Request() req: any,
    @Param('id') tenantId: string,
    @Body() body: { enabledFeatures: Record<string, boolean> },
  ) {
    const isSuperAdmin = req.user.role === 'SUPER_ADMIN';
    const targetTenantId = isSuperAdmin ? tenantId : req.user.tenantId;
    return this.adminService.updateFeatures(
      targetTenantId,
      body.enabledFeatures,
      req.user.id,
    );
  }

  // Branches and tills are a business's own setup, so an ADMIN manages them for their
  // own tenant. Method-level @Roles overrides the SUPER_ADMIN default on the class.
  // For an ADMIN the tenant is taken from their token and the path/body value is
  // ignored, so they can only ever act on their own business.
  @Post('tenants/:id/branches')
  @Roles('SUPER_ADMIN', 'ADMIN')
  async createBranch(
    @Request() req: any,
    @Param('id') tenantId: string,
    @Body() body: { name: string; location?: string },
  ) {
    const isSuperAdmin = req.user.role === 'SUPER_ADMIN';
    const targetTenantId = isSuperAdmin ? tenantId : req.user.tenantId;
    return this.adminService.createBranch(
      targetTenantId,
      body.name,
      body.location,
    );
  }

  @Post('branches/:id/tills')
  @Roles('SUPER_ADMIN', 'ADMIN')
  async createTill(
    @Request() req: any,
    @Param('id') branchId: string,
    @Body() body: { label: string; tenantId: string },
  ) {
    const isSuperAdmin = req.user.role === 'SUPER_ADMIN';
    const targetTenantId = isSuperAdmin ? body.tenantId : req.user.tenantId;
    return this.adminService.createTill(
      branchId,
      body.label,
      targetTenantId,
      // Non-super-admins additionally have to own the branch they're adding a till to,
      // otherwise the branch id alone would let them file a till under someone else's.
      isSuperAdmin ? undefined : req.user.tenantId,
    );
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
