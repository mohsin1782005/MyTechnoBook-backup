import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';

@Injectable()
export class AdminService {
  constructor(private prisma: PrismaService) {}

  async getAllTenants() {
    return this.prisma.tenant.findMany({
      orderBy: { createdAt: 'desc' },
      select: {
        id: true,
        name: true,
        subdomain: true,
        status: true,
        planName: true,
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

    return this.prisma.tenant.update({
      where: { id },
      data: {
        status: 'ACTIVE',
        approvedAt: new Date(),
        approvedBy,
      },
    });
  }

  async suspendTenant(id: string) {
    const tenant = await this.prisma.tenant.findUnique({ where: { id } });
    if (!tenant) throw new NotFoundException('Business not found');

    return this.prisma.tenant.update({
      where: { id },
      data: { status: 'SUSPENDED' },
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

  async createTill(branchId: string, label: string, tenantId: string) {
    const branch = await this.prisma.branch.findUnique({
      where: { id: branchId },
    });
    if (!branch) throw new NotFoundException('Branch not found');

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