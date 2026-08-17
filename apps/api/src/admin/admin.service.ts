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
  // Bug fix (found via a real boot failure with RESEND_API_KEY unset): same
  // issue and fix as staff.service.ts's getResendClient() - the Resend
  // constructor throws synchronously on a missing/empty key, and this used
  // to run eagerly as a class field initializer at DI instantiation time,
  // crashing the entire API at boot over one optional credential. Lazily
  // constructed now, only right when an email is actually about to be sent,
  // inside the same try/catch that already wraps .emails.send() below.
  private getResendClient(): Resend {
    if (!process.env.RESEND_API_KEY) {
      throw new Error('RESEND_API_KEY is not set - email delivery skipped');
    }
    return new Resend(process.env.RESEND_API_KEY);
  }

  constructor(
    private prisma: PrismaService,
    private accountingService: AccountingService,
    private auditLogService: AuditLogService,
  ) {}

  // Section 6.5: lazy sweep of every ACTIVE tenant whose granted access
  // period has quietly run out - same condition as the login-time check in
  // AuthService.login(), just applied in bulk here so a Super Admin sees
  // accurate PENDING/"needs approval" status on the businesses lists even
  // for a tenant nobody has tried to log into since it expired. A single
  // updateMany, cheap and idempotent - safe to call at the top of every
  // list/detail read below.
  private async sweepExpiredSubscriptions() {
    await this.prisma.tenant.updateMany({
      where: { status: 'ACTIVE', subscriptionEnd: { lt: new Date() } },
      data: { status: 'PENDING' },
    });
  }

  async getAllTenants() {
    await this.sweepExpiredSubscriptions();
    return this.prisma.tenant.findMany({
      // Section 6.5: a soft-deleted tenant disappears from every normal
      // list, same as the Products/Gift Cards soft-delete pattern.
      where: { deletedAt: null },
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
        // Section 6.6: drives the "Paid" badge (+ 6.7's expiring-soon
        // styling) on the All Businesses list - null for trial tenants and
        // for a tenant that's never been through the grant flow.
        subscriptionEnd: true,
      },
    });
  }

  // Section 6.5: the Super Admin "Demo Businesses" tab - trial tenants
  // (trialEndsAt set) and any tenant that has ever been through the
  // paid-access grant flow (subscriptionStart set), including ones sitting
  // back in PENDING because their period lapsed. A brand-new "Request full
  // access" signup (neither field ever set) does NOT show up here - that
  // one stays on the existing, unchanged All Businesses / approveTenant()
  // flow, per Section 6.1's decision.
  async getDemoTenants() {
    await this.sweepExpiredSubscriptions();
    return this.prisma.tenant.findMany({
      where: {
        deletedAt: null,
        OR: [
          { trialEndsAt: { not: null } },
          { subscriptionStart: { not: null } },
        ],
      },
      orderBy: [{ upgradeRequestedAt: 'desc' }, { createdAt: 'desc' }],
      select: {
        id: true,
        name: true,
        subdomain: true,
        status: true,
        planName: true,
        currency: true,
        trialEndsAt: true,
        subscriptionStart: true,
        subscriptionEnd: true,
        upgradeRequestedAt: true,
        requestedAccessMonths: true,
        createdAt: true,
      },
    });
  }

  async getTenantById(id: string) {
    await this.sweepExpiredSubscriptions();
    const tenant = await this.prisma.tenant.findUnique({
      where: { id },
      include: { branches: { include: { tills: true } } },
    });
    if (!tenant || tenant.deletedAt)
      throw new NotFoundException('Business not found');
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
        await this.getResendClient().emails.send({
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

  async updateTenantCurrency(tenantId: string, currency: string, updatedBy: string) {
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

    const updated = await this.prisma.tenant.update({
      where: { id: tenantId },
      data: { currency: code },
    });

    // Audit-trail expansion (Tier 2/3 #2): changes every money display
    // tenant-wide - worth a trail same as the other tenant-config changes
    // below.
    await this.auditLogService.log({
      tenantId,
      userId: updatedBy,
      action: 'TENANT_CURRENCY_CHANGED',
      tableName: 'tenants',
      recordId: tenantId,
      oldData: { currency: tenant.currency },
      newData: { currency: code },
    });

    return updated;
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

  // Section 6.5: Super Admin grants (or renews) a real access period with
  // full date-picker flexibility, independent of whatever months figure
  // was originally requested. Works identically whether the tenant is
  // currently on a trial (trialEndsAt set, first-ever grant) or sitting
  // back in PENDING after a lapsed period (subscriptionStart already set,
  // this is a renewal) - either way it becomes ACTIVE with a fresh
  // subscriptionStart/subscriptionEnd and drops off the trial track for
  // good (trialEndsAt cleared), since it now has a real granted period
  // instead of the original 30-day trial clock.
  async grantAccess(
    tenantId: string,
    grantedBy: string,
    data: {
      subscriptionStart: string;
      subscriptionEnd: string;
      planName?: string;
    },
  ) {
    const tenant = await this.prisma.tenant.findUnique({
      where: { id: tenantId },
    });
    if (!tenant) throw new NotFoundException('Business not found');

    const start = new Date(data.subscriptionStart);
    const end = new Date(data.subscriptionEnd);
    if (isNaN(start.getTime()) || isNaN(end.getTime())) {
      throw new BadRequestException('Invalid access start/end date');
    }
    if (end <= start) {
      throw new BadRequestException(
        'Access end date must be after the start date',
      );
    }

    const updated = await this.prisma.tenant.update({
      where: { id: tenantId },
      data: {
        status: 'ACTIVE',
        subscriptionStart: start,
        subscriptionEnd: end,
        planName: data.planName?.trim() || tenant.planName,
        trialEndsAt: null,
        upgradeRequestedAt: null,
        requestedAccessMonths: null,
      },
    });

    // Idempotent - a trial tenant's Chart of Accounts was already seeded at
    // signup (see auth.service.ts's register()), and a renewing tenant
    // already has one from its original approval/grant. Only actually does
    // work for the one path that could otherwise be missed: a tenant that
    // reaches here without ever having gone through either.
    await this.accountingService.seedChartOfAccounts(tenantId);

    await this.auditLogService.log({
      tenantId,
      userId: grantedBy,
      action: 'TENANT_ACCESS_GRANTED',
      tableName: 'tenants',
      recordId: tenantId,
      oldData: {
        status: tenant.status,
        subscriptionEnd: tenant.subscriptionEnd,
      },
      newData: {
        status: 'ACTIVE',
        subscriptionStart: start,
        subscriptionEnd: end,
      },
    });

    return updated;
  }

  // Section 6.5: soft-delete only (see the Tenant.deletedAt schema comment
  // for why hard-delete was ruled out). Also flips status to SUSPENDED so
  // the tenant's own users are blocked by the existing, already-tested
  // SUSPENDED login/guard path - no new enforcement code needed on top of
  // the deletedAt marker, which exists purely to hide it from every list.
  async deleteTenant(tenantId: string, deletedBy: string) {
    const tenant = await this.prisma.tenant.findUnique({
      where: { id: tenantId },
    });
    if (!tenant || tenant.deletedAt) {
      throw new NotFoundException('Business not found');
    }

    const updated = await this.prisma.tenant.update({
      where: { id: tenantId },
      data: { deletedAt: new Date(), status: 'SUSPENDED' },
    });

    await this.auditLogService.log({
      tenantId,
      userId: deletedBy,
      action: 'TENANT_DELETED',
      tableName: 'tenants',
      recordId: tenantId,
      oldData: { status: tenant.status },
      newData: { status: 'SUSPENDED', deletedAt: updated.deletedAt },
    });

    return updated;
  }

  async updateLoyaltyRates(
    tenantId: string,
    earnRate: number,
    redeemRate: number,
    updatedBy: string,
  ) {
    const tenant = await this.prisma.tenant.findUnique({
      where: { id: tenantId },
    });
    if (!tenant) throw new NotFoundException('Business not found');

    if (!(earnRate > 0) || !(redeemRate > 0)) {
      throw new BadRequestException('Both rates must be greater than zero');
    }

    const updated = await this.prisma.tenant.update({
      where: { id: tenantId },
      data: { loyaltyEarnRate: earnRate, loyaltyRedeemRate: redeemRate },
    });

    // Audit-trail expansion (Tier 2/3 #2): a financial policy change - what
    // every future sale earns/redeems tenant-wide.
    await this.auditLogService.log({
      tenantId,
      userId: updatedBy,
      action: 'TENANT_LOYALTY_RATES_CHANGED',
      tableName: 'tenants',
      recordId: tenantId,
      oldData: { earnRate: tenant.loyaltyEarnRate, redeemRate: tenant.loyaltyRedeemRate },
      newData: { earnRate, redeemRate },
    });

    return updated;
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
    updatedBy: string,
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

    const updated = await this.prisma.tenant.update({
      where: { id: tenantId },
      data: { enabledFeatures: next },
    });

    // Audit-trail expansion (Tier 2/3 #2): turns whole modules on/off
    // tenant-wide (loyalty, gift cards, cheques, promotions) - worth a
    // trail of who flipped what and when.
    await this.auditLogService.log({
      tenantId,
      userId: updatedBy,
      action: 'TENANT_FEATURES_CHANGED',
      tableName: 'tenants',
      recordId: tenantId,
      oldData: current,
      newData: next,
    });

    return updated;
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
