import { Injectable, BadRequestException, NotFoundException, ConflictException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { AuditLogService } from '../audit-log/audit-log.service';
import { randomBytes } from 'crypto';
import { Resend } from 'resend';

const INVITABLE_ROLES = ['ADMIN', 'MANAGER', 'CASHIER'];

function generateTempPassword() {
  // 12 random bytes -> 16-char base64url string, safe to use directly as a password.
  return randomBytes(12).toString('base64url');
}

// Section 2.2: staff without a real email address still need a unique
// `User.email` (schema-required, @unique, and the same field POST
// /auth/login's LoginDto checks with @IsEmail()) - rather than touching
// either of those working, tested paths, this generates an email-shaped
// placeholder identifier that satisfies both untouched. It's not
// deliverable, and isn't meant to be - it's what the staff member types
// into the login form's "email" field instead of a real address, exactly
// as displayed to the admin below.
function generateStaffId() {
  const digits = Math.floor(100000 + Math.random() * 900000);
  return `staff${digits}@staff.yourpos.internal`;
}

@Injectable()
export class StaffService {
  // Bug fix (found via a real boot failure with RESEND_API_KEY unset): this
  // used to be `private resend = new Resend(process.env.RESEND_API_KEY)`, a
  // class field initializer that runs eagerly at DI instantiation time - the
  // Resend constructor itself throws synchronously on a missing/empty key,
  // which crashed the entire API at boot over one optional credential, long
  // before the try/catch around the actual .emails.send() call below ever
  // got a chance to run. Lazily constructed instead, only right when an
  // email is actually about to be sent, inside that same try/catch - a
  // missing key now surfaces as the same "email delivery failed, non-fatal"
  // path as a real Resend-side failure, not a boot-time crash. Same fix
  // applied to admin.service.ts, which had the identical pattern.
  private getResendClient(): Resend {
    if (!process.env.RESEND_API_KEY) {
      throw new Error('RESEND_API_KEY is not set - email delivery skipped');
    }
    return new Resend(process.env.RESEND_API_KEY);
  }

  constructor(
    private prisma: PrismaService,
    private auditLogService: AuditLogService,
  ) {}

  async getStaff(tenantId: string) {
    // Section 2 (Ex-Staff): deleted staff move out of this list entirely -
    // see getExStaff() below for where they actually go. Deactivated
    // (isActive: false) staff still show here exactly as before.
    return this.prisma.user.findMany({
      where: { tenantId, deletedAt: null },
      include: { branch: true },
      orderBy: { name: 'asc' },
    });
  }

  async getExStaff(tenantId: string) {
    return this.prisma.user.findMany({
      where: { tenantId, deletedAt: { not: null } },
      include: { branch: true },
      orderBy: { deletedAt: 'desc' },
    });
  }

  async inviteStaff(
    tenantId: string,
    name: string,
    // Section 2.2: optional now - two paths below, split on whether this
    // was actually given.
    email: string | undefined,
    role: string,
    branchId: string | undefined,
    supabase: any,
    // Audit-trail expansion (Tier 2/3 #2): the admin doing the inviting -
    // parity with deactivateStaff/deleteStaff below, which already log.
    // Creating a new privileged account is exactly as audit-worthy as
    // removing one.
    invitedBy: string,
  ) {
    if (!INVITABLE_ROLES.includes(role)) {
      throw new BadRequestException(`Role must be one of: ${INVITABLE_ROLES.join(', ')}`);
    }

    // Fix at the source: a Cashier/Manager with no branch assigned breaks
    // POS ("Could not load branches") and is independently blocked from
    // almost everything by BranchScopeGuard - enforced here, not just in
    // the Add Staff form, since a direct API call could otherwise still
    // create one. Applies regardless of which credential path (real
    // email or generated Staff ID) is used below - the same rule either
    // way, per the confirmed scope. ADMIN is untouched, same as today.
    if ((role === 'CASHIER' || role === 'MANAGER') && !branchId) {
      throw new BadRequestException(
        'A branch is required for Cashier and Manager roles.',
      );
    }

    if (branchId) {
      const branch = await this.prisma.branch.findFirst({ where: { id: branchId, tenantId } });
      if (!branch) {
        throw new NotFoundException('Branch not found for this tenant');
      }
    }

    // Section 2.2: (a) a real email was given - unchanged, existing path,
    // checked for a collision the same way as before. (b) no email - no
    // duplicate check needed on a value that doesn't exist yet; a unique
    // generated Staff ID is resolved below instead, with its own
    // collision retry (astronomically unlikely to ever loop, but a
    // generated identifier colliding should retry, not fail the request).
    //
    // Section 2 (Ex-Staff): `email` is no longer @unique in the schema -
    // uniqueness is enforced at the DB level only among non-deleted rows
    // (a partial index, see scripts/migrate-ex-staff.ts), specifically so
    // a genuinely new hire can reuse a permanently-deleted Ex-Staff
    // member's email as a completely separate account. findFirst()
    // (with the same deletedAt: null scope) replaces the old findUnique()
    // to match - a deleted row sharing this email is not a collision.
    const usedRealEmail = Boolean(email);
    let resolvedEmail = email;

    if (usedRealEmail) {
      const existing = await this.prisma.user.findFirst({ where: { email, deletedAt: null } });
      if (existing) {
        throw new ConflictException('A user with this email already exists');
      }
    } else {
      for (let attempt = 0; attempt < 5; attempt++) {
        const candidate = generateStaffId();
        const clash = await this.prisma.user.findFirst({
          where: { email: candidate, deletedAt: null },
        });
        if (!clash) {
          resolvedEmail = candidate;
          break;
        }
      }
      if (!resolvedEmail) {
        throw new ConflictException('Could not generate a unique Staff ID - please try again.');
      }
    }

    const tempPassword = generateTempPassword();

    const { data, error } = await supabase.auth.admin.createUser({
      email: resolvedEmail,
      password: tempPassword,
      email_confirm: true,
    });
    if (error || !data.user) {
      throw new ConflictException(error?.message || 'Could not create the staff account');
    }

    const user = await this.prisma.user.create({
      data: {
        tenantId,
        // Non-null: by this point resolvedEmail is guaranteed set - either
        // the original truthy email, or successfully generated above (the
        // only other path throws before reaching here).
        email: resolvedEmail!,
        name,
        role: role as any,
        authId: data.user.id,
        branchId: branchId || undefined,
        isActive: true,
        // Section 2.3: manual-credential path only, per the confirmed
        // scope - the admin hands over a temp password directly (no email
        // confirming it was really them), so it must be rotated before
        // anything else in the app is reachable. The real-email path is
        // untouched (defaults to false).
        mustChangePassword: !usedRealEmail,
      },
      include: { branch: true },
    });

    // Section 2.2: no email attempt at all on the generated-Staff-ID path -
    // there's nothing real to send to, and Resend would just fail or
    // (worse) silently succeed against a fake address.
    if (usedRealEmail) {
      try {
        await this.getResendClient().emails.send({
          from: 'YourPOS <onboarding@resend.dev>',
          to: resolvedEmail!,
          subject: 'You have been invited to YourPOS',
          html: `
            <h2>Welcome to YourPOS, ${name}!</h2>
            <p>You've been added as a <strong>${role}</strong>.</p>
            <p>Log in with:</p>
            <p>Email: ${resolvedEmail}<br/>Temporary password: <strong>${tempPassword}</strong></p>
            <p>Please change your password after logging in.</p>
          `,
        });
      } catch (emailError) {
        // Don't fail the invite if email delivery fails - the account still works.
        console.error('Failed to send staff invite email:', emailError);
      }
    }

    await this.auditLogService.log({
      tenantId,
      userId: invitedBy,
      action: 'STAFF_INVITED',
      tableName: 'users',
      recordId: user.id,
      newData: { name, role, branchId: branchId ?? null, usedGeneratedId: !usedRealEmail },
    });

    // tempPassword is returned once, here, since Resend is sandbox-only right now and
    // won't actually deliver to a real staff inbox - the admin can share it manually.
    // On the generated-Staff-ID path, `email` here IS the Staff ID/login the admin
    // needs to hand over - same field, the frontend just labels it differently.
    return { ...user, tempPassword, usedGeneratedId: !usedRealEmail };
  }

  async deactivateStaff(tenantId: string, id: string, requestingUserId: string) {
    const user = await this.getUserOrThrow(tenantId, id);

    if (id === requestingUserId) {
      throw new BadRequestException('You cannot deactivate your own account');
    }

    if (user.role === 'ADMIN') {
      const activeAdminCount = await this.prisma.user.count({
        where: { tenantId, role: 'ADMIN', isActive: true },
      });
      if (activeAdminCount <= 1) {
        throw new BadRequestException('Cannot deactivate the last active admin for this business');
      }
    }

    const updated = await this.prisma.user.update({
      where: { id },
      data: { isActive: false },
      include: { branch: true },
    });

    await this.auditLogService.log({
      tenantId,
      userId: requestingUserId,
      action: 'STAFF_DEACTIVATED',
      tableName: 'users',
      recordId: id,
      oldData: { isActive: true },
      newData: { isActive: false },
    });

    return updated;
  }

  // Section 2 (Ex-Staff): distinct from deactivate/reactivate above, which
  // are completely untouched by this. Sets deletedAt instead of touching
  // isActive - moves the record out of getStaff() and into getExStaff(),
  // blocks login (auth.service.ts / jwt.strategy.ts), and frees the email
  // for reuse by a genuinely new hire, all while every FK reference to
  // this user (orders, audit logs, journal entries, etc.) stays exactly
  // as it was - nothing is hard-deleted, this is a status change only.
  async deleteStaff(tenantId: string, id: string, requestingUserId: string, supabase: any) {
    const user = await this.getUserOrThrow(tenantId, id);

    if (user.deletedAt) {
      throw new BadRequestException('This staff member has already been deleted');
    }

    if (id === requestingUserId) {
      throw new BadRequestException('You cannot delete your own account');
    }

    if (user.role === 'ADMIN') {
      const activeAdminCount = await this.prisma.user.count({
        where: { tenantId, role: 'ADMIN', isActive: true, deletedAt: null },
      });
      if (activeAdminCount <= 1) {
        throw new BadRequestException('Cannot delete the last active admin for this business');
      }
    }

    const deletedAt = new Date();
    const updated = await this.prisma.user.update({
      where: { id },
      data: { deletedAt },
      include: { branch: true },
    });

    // Found by the e2e self-test, not assumed: Postgres's partial unique
    // index only frees this email at OUR level - Supabase Auth has its
    // own, completely separate global email uniqueness check
    // (auth.users), with no concept of our deletedAt at all. A new hire
    // reusing this email would pass our check but still get rejected by
    // supabase.auth.admin.createUser() with "already been registered"
    // unless the underlying auth account is actually removed too. This is
    // the one part of "delete" that's a real, irreversible removal - the
    // Prisma User row (business history) is deliberately kept; only the
    // bare login credential is gone, same as revoking a departed
    // employee's badge while their timesheets stay on file. Best-effort:
    // if this fails, the Prisma-level deletedAt/login-block above already
    // did the security-relevant part, so the request still succeeds -
    // reusing the email would just need a manual follow-up.
    try {
      await supabase.auth.admin.deleteUser(user.authId);
    } catch (authError) {
      console.error(`Failed to remove Supabase auth user for deleted staff ${id}:`, authError);
    }

    await this.auditLogService.log({
      tenantId,
      userId: requestingUserId,
      action: 'STAFF_DELETED',
      tableName: 'users',
      recordId: id,
      oldData: { deletedAt: null },
      newData: { deletedAt },
    });

    return updated;
  }

  async reactivateStaff(tenantId: string, id: string, requestingUserId: string) {
    await this.getUserOrThrow(tenantId, id);

    const updated = await this.prisma.user.update({
      where: { id },
      data: { isActive: true },
      include: { branch: true },
    });

    // Audit-trail expansion (Tier 2/3 #2): parity with STAFF_DEACTIVATED -
    // reversing a deactivation is just as worth a trail as the deactivation
    // itself.
    await this.auditLogService.log({
      tenantId,
      userId: requestingUserId,
      action: 'STAFF_REACTIVATED',
      tableName: 'users',
      recordId: id,
      oldData: { isActive: false },
      newData: { isActive: true },
    });

    return updated;
  }

  private async getUserOrThrow(tenantId: string, id: string) {
    const user = await this.prisma.user.findFirst({ where: { id, tenantId } });
    if (!user) {
      throw new NotFoundException('Staff member not found');
    }
    return user;
  }
}
