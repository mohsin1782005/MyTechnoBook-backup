import {
  Injectable,
  UnauthorizedException,
  ConflictException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { PrismaService } from '../prisma/prisma.service';
import { createClient } from '@supabase/supabase-js';

@Injectable()
export class AuthService {
  private supabase = createClient(
    process.env.SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_KEY!,
  );

  constructor(
    private prisma: PrismaService,
    private jwtService: JwtService,
  ) {}

  async login(email: string, password: string) {
    const { data, error } = await this.supabase.auth.signInWithPassword({
      email,
      password,
    });

    if (error || !data.user) {
      throw new UnauthorizedException('Invalid email or password');
    }

    const user = await this.prisma.user.findUnique({
      where: { authId: data.user.id },
      include: { tenant: true },
    });

    if (!user) {
      throw new UnauthorizedException('User not found');
    }

    if (!user.isActive) {
      throw new UnauthorizedException('This account has been deactivated');
    }

    const payload = {
      sub: user.id,
      email: user.email,
      role: user.role,
      tenantId: user.tenantId,
    };

    return {
      accessToken: this.jwtService.sign(payload),
      user: {
        id: user.id,
        email: user.email,
        name: user.name,
        role: user.role,
        tenantId: user.tenantId,
        tenantStatus: user.tenant?.status,
        branchId: user.branchId,
        // Null for SUPER_ADMIN (no tenant of their own); every other role gets their
        // tenant's ISO 4217 code so the frontend can format money without another call.
        currency: user.tenant?.currency ?? null,
        // Drives which optional-feature UI (loyalty, gift cards, cheques, promotions)
        // the frontend even renders - the backend guard is the real enforcement, this
        // just avoids showing a cashier a button that would 403.
        enabledFeatures: user.tenant?.enabledFeatures ?? null,
      },
    };
  }

  // Step-up re-verification for a privileged action already authenticated by the
  // caller's JWT (e.g. voiding an order) - proves the person acting right now still
  // knows the password, rather than trusting a token that could be left open at an
  // unattended till. Backend-enforced: it re-checks with Supabase directly, so a
  // caller can't just skip a frontend prompt and post the void anyway.
  async verifyPassword(email: string, password: string): Promise<boolean> {
    const { error, data } = await this.supabase.auth.signInWithPassword({
      email,
      password,
    });
    return !error && !!data.user;
  }

  async register(
    businessName: string,
    subdomain: string,
    ownerName: string,
    email: string,
    password: string,
    currency?: string,
  ) {
    const existingTenant = await this.prisma.tenant.findUnique({
      where: { subdomain },
    });

    if (existingTenant) {
      throw new ConflictException('Subdomain already taken');
    }

    const { data, error } = await this.supabase.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
    });

    if (error || !data.user) {
      throw new ConflictException('Email already registered');
    }

    const code = currency?.trim().toUpperCase();
    const known = (Intl as any).supportedValuesOf?.('currency') as
      string[] | undefined;
    const validCurrency =
      code && (!known || known.includes(code)) ? code : 'USD';

    const tenant = await this.prisma.tenant.create({
      data: {
        name: businessName,
        subdomain,
        status: 'PENDING',
        currency: validCurrency,
      },
    });

    const user = await this.prisma.user.create({
      data: {
        tenantId: tenant.id,
        email,
        name: ownerName,
        role: 'ADMIN',
        authId: data.user.id,
      },
    });

    return {
      message: 'Registration successful. Your account is pending approval.',
      tenantId: tenant.id,
      userId: user.id,
    };
  }
}
