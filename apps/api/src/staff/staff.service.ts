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

@Injectable()
export class StaffService {
  private resend = new Resend(process.env.RESEND_API_KEY);

  constructor(
    private prisma: PrismaService,
    private auditLogService: AuditLogService,
  ) {}

  async getStaff(tenantId: string) {
    return this.prisma.user.findMany({
      where: { tenantId },
      include: { branch: true },
      orderBy: { name: 'asc' },
    });
  }

  async inviteStaff(
    tenantId: string,
    name: string,
    email: string,
    role: string,
    branchId: string | undefined,
    supabase: any,
  ) {
    if (!INVITABLE_ROLES.includes(role)) {
      throw new BadRequestException(`Role must be one of: ${INVITABLE_ROLES.join(', ')}`);
    }

    if (branchId) {
      const branch = await this.prisma.branch.findFirst({ where: { id: branchId, tenantId } });
      if (!branch) {
        throw new NotFoundException('Branch not found for this tenant');
      }
    }

    const existing = await this.prisma.user.findUnique({ where: { email } });
    if (existing) {
      throw new ConflictException('A user with this email already exists');
    }

    const tempPassword = generateTempPassword();

    const { data, error } = await supabase.auth.admin.createUser({
      email,
      password: tempPassword,
      email_confirm: true,
    });
    if (error || !data.user) {
      throw new ConflictException(error?.message || 'Could not create the staff account');
    }

    const user = await this.prisma.user.create({
      data: {
        tenantId,
        email,
        name,
        role: role as any,
        authId: data.user.id,
        branchId: branchId || undefined,
        isActive: true,
      },
      include: { branch: true },
    });

    try {
      await this.resend.emails.send({
        from: 'YourPOS <onboarding@resend.dev>',
        to: email,
        subject: 'You have been invited to YourPOS',
        html: `
          <h2>Welcome to YourPOS, ${name}!</h2>
          <p>You've been added as a <strong>${role}</strong>.</p>
          <p>Log in with:</p>
          <p>Email: ${email}<br/>Temporary password: <strong>${tempPassword}</strong></p>
          <p>Please change your password after logging in.</p>
        `,
      });
    } catch (emailError) {
      // Don't fail the invite if email delivery fails - the account still works.
      console.error('Failed to send staff invite email:', emailError);
    }

    // tempPassword is returned once, here, since Resend is sandbox-only right now and
    // won't actually deliver to a real staff inbox - the admin can share it manually.
    return { ...user, tempPassword };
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

  async reactivateStaff(tenantId: string, id: string) {
    await this.getUserOrThrow(tenantId, id);

    return this.prisma.user.update({
      where: { id },
      data: { isActive: true },
      include: { branch: true },
    });
  }

  private async getUserOrThrow(tenantId: string, id: string) {
    const user = await this.prisma.user.findFirst({ where: { id, tenantId } });
    if (!user) {
      throw new NotFoundException('Staff member not found');
    }
    return user;
  }
}
