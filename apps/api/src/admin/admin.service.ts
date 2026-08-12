import {
  Injectable,
  NotFoundException,
  ForbiddenException,
  BadRequestException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { AccountingService } from '../accounting/accounting.service';
import { AuditLogService } from '../audit-log/audit-log.service';
import { Resend } from 'resend';

@Injectable()
export class AdminService {
  private resend = new Resend(process.env.RESEND_API_KEY);

  constructor(
    private prisma: PrismaService,
    private accountingService: AccountingService,
    private auditLogService: AuditLogService,
  ) {}

  async getAllTenants() {
    return this.prisma.tenant.findMany({
      orderBy: { createdAt: 'desc' },
      select: {
        id: true,
        name: true,
        subdomain: true,
        status: true,
        planName: true,
        currency: true,
        createdAt: true,
        approvedAt: true,
      },
    });
  }

  async getTenantById(id: string) {
    const tenant = await this.prisma.tenant.findUnique({
      where: { id },
      include: { branches: { include: { tills: true } } },
    });
    if (!tenant) throw new NotFoundException('Business not found');
    return tenant;
  }

  async approveTenant(id: string, approvedBy: string) {
    const tenant = await this.prisma.tenant.findUnique({ where: { id } });
    if (!tenant) throw new NotFoundException('Business not found');

    const updatedTenant = await this.prisma.tenant.update({
      where: { id },
      data: {
        status: 'ACTIVE',
        approvedAt: new Date(),
        approvedBy,
      },
    });

    await this.accountingService.seedChartOfAccounts(id);

    await this.auditLogService.log({
      tenantId: id,
      userId: approvedBy,
      action: 'TENANT_APPROVED',
      tableName: 'tenants',
      recordId: id,
      oldData: { status: tenant.status },
      newData: { status: 'ACTIVE' },
    });

    // Get the business owner's email to send the approval notification
    const owner = await this.prisma.user.findFirst({
      where: { tenantId: id, role: 'ADMIN' },
    });

    if (owner) {
      try {
        await this.resend.emails.send({
          from: 'YourPOS <onboarding@resend.dev>',
          to: owner.email,
          subject: 'Your business has been approved!',
          html: `
            <h2>Welcome to YourPOS, ${tenant.name}!</h2>
            <p>Great news — your business account has been approved and is now active.</p>
            <p>You can now log in and start using your POS system.</p>
            <p>Business: ${tenant.name}</p>
            <p>Subdomain: ${tenant.subdomain}</p>
          `,
        });
      } catch (error) {
        // Don't fail the approval if email fails - just log it
        console.error('Failed to send approval email:', error);
      }
    }

    return updatedTenant;
  }

  async suspendTenant(id: string, suspendedBy: string) {
    const tenant = await this.prisma.tenant.findUnique({ where: { id } });
    if (!tenant) throw new NotFoundException('Business not found');

    const updated = await this.prisma.tenant.update({
      where: { id },
      data: { status: 'SUSPENDED' },
    });

    await this.auditLogService.log({
      tenantId: id,
      userId: suspendedBy,
      action: 'TENANT_SUSPENDED',
      tableName: 'tenants',
      recordId: id,
      oldData: { status: tenant.status },
      newData: { status: 'SUSPENDED' },
    });

    return updated;
  }

  async updateTenantCurrency(tenantId: string, currency: string) {
    const tenant = await this.prisma.tenant.findUnique({
      where: { id: tenantId },
    });
    if (!tenant) throw new NotFoundException('Business not found');

    const code = currency?.trim().toUpperCase();
    // Node's Intl already knows every ISO 4217 code - no hardcoded list to keep in sync.
    const known = (Intl as any).supportedValuesOf?.('currency') as
      string[] | undefined;
    if (!code || (known && !known.includes(code))) {
      throw new BadRequestException(
        `"${currency}" is not a recognized currency code`,
      );
    }

    return this.prisma.tenant.update({
      where: { id: tenantId },
      data: { currency: code },
    });
  }

  // Section 6.1/6.4: the trial-gate popup's (and now the Owner Dashboard
  // trial banner's) "Request Upgrade" button. Section 6.4 adds an optional
  // rough duration (months) - a starting signal for Dhanan's conversation
  // with the owner, not a binding grant; 6.5's grantAccess() sets the real
  // dates independently and can differ from what was requested. Also
  // doubles as 6.8's renewal-request action for an already-paid tenant
  // whose access lapsed back to PENDING - same "ask for more access" shape
  // either way. Idempotent - a repeat call just moves the timestamp/months
  // forward, doesn't create duplicate records to dedupe.
  private static readonly ALLOWED_ACCESS_MONTHS = [6, 12, 24];

  async requestUpgrade(tenantId: string, months?: number) {
    const tenant = await this.prisma.tenant.findUnique({
      where: { id: tenantId },
    });
    if (!tenant) throw new NotFoundException('Business not found');

    const requestedAccessMonths =
      months && AdminService.ALLOWED_ACCESS_MONTHS.includes(months)
        ? months
        : null;

    return this.prisma.tenant.update({
      where: { id: tenantId },
      data: { upgradeRequestedAt: new Date(), requestedAccessMonths },
    });
  }

  async updateLoyaltyRates(
    tenantId: string,
    earnRate: number,
    redeemRate: number,
  ) {
    const tenant = await this.prisma.tenant.findUnique({
      where: { id: tenantId },
    });
    if (!tenant) throw new NotFoundException('Business not found');

    if (!(earnRate > 0) || !(redeemRate > 0)) {
      throw new BadRequestException('Both rates must be greater than zero');
    }

    return this.prisma.tenant.update({
      where: { id: tenantId },
      data: { loyaltyEarnRate: earnRate, loyaltyRedeemRate: redeemRate },
    });
  }

  private static readonly TOGGLEABLE_FEATURES = [
    'loyalty',
    'giftCards',
    'cheques',
    'promotions',
  ];

  async updateFeatures(
    tenantId: string,
    enabledFeatures: Record<string, boolean>,
  ) {
    const tenant = await this.prisma.tenant.findUnique({
      where: { id: tenantId },
    });
    if (!tenant) throw new NotFoundException('Business not found');

    const current =
      (tenant.enabledFeatures as Record<string, boolean> | null) ?? {};
    const next = { ...current };
    // Only known keys are ever written - an unrecognized key in the request is
    // silently ignored rather than polluting the JSON column with typos.
    for (const key of AdminService.TOGGLEABLE_FEATURES) {
      if (typeof enabledFeatures[key] === 'boolean') {
        next[key] = enabledFeatures[key];
      }
    }

    return this.prisma.tenant.update({
      where: { id: tenantId },
      data: { enabledFeatures: next },
    });
  }

  async createBranch(tenantId: string, name: string, location?: string) {
    const tenant = await this.prisma.tenant.findUnique({
      where: { id: tenantId },
    });
    if (!tenant) throw new NotFoundException('Business not found');

    return this.prisma.branch.create({
      data: { tenantId, name, location },
    });
  }

  async createTill(
    branchId: string,
    label: string,
    tenantId: string,
    /** When set, the branch must belong to this tenant. Omitted for SUPER_ADMIN,
     *  which keeps the original behaviour untouched. */
    requireBranchTenantId?: string,
  ) {
    const branch = await this.prisma.branch.findUnique({
      where: { id: branchId },
    });
    if (!branch) throw new NotFoundException('Branch not found');

    if (requireBranchTenantId && branch.tenantId !== requireBranchTenantId) {
      throw new ForbiddenException(
        'You can only add tills to your own branches',
      );
    }

    return this.prisma.till.create({
      data: { branchId, label, tenantId },
    });
  }

  async createAdminUser(
    tenantId: string,
    name: string,
    email: string,
    password: string,
    supabase: any,
  ) {
    const { data, error } = await supabase.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
    });

    if (error) throw new Error(error.message);

    return this.prisma.user.create({
      data: {
        tenantId,
        email,
        name,
        role: 'ADMIN',
        authId: data.user.id,
      },
    });
  }
}
