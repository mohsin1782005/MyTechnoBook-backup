import { Injectable, UnauthorizedException } from '@nestjs/common';
import { PassportStrategy } from '@nestjs/passport';
import { ExtractJwt, Strategy } from 'passport-jwt';
import { PrismaService } from '../prisma/prisma.service';

@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy) {
  constructor(private prisma: PrismaService) {
    super({
      jwtFromRequest: ExtractJwt.fromAuthHeaderAsBearerToken(),
      ignoreExpiration: false,
      secretOrKey: JwtStrategy.requireJwtSecret(),
    });
  }

  // CRIT-02: fails fast at boot instead of silently signing/verifying tokens
  // with the guessable literal 'fallback-secret'. Static because super() runs
  // before `this` exists, so it can't be an instance method.
  private static requireJwtSecret(): string {
    const secret = process.env.JWT_SECRET;
    if (!secret) {
      throw new Error(
        'JWT_SECRET environment variable is required and must not be empty.',
      );
    }
    return secret;
  }

  async validate(payload: any) {
    // CRIT-03: fail closed on a DB error instead of trusting the raw JWT
    // payload. The previous behaviour hardcoded tenantStatus: 'ACTIVE',
    // which silently let suspended tenants and deactivated/deleted users
    // back in for as long as the DB stayed unreachable. The !user /
    // !user.isActive checks below still live outside this try block so a
    // genuine "not found" / "deactivated" result isn't swallowed by it.
    let user;
    try {
      user = await this.prisma.user.findUnique({
        where: { id: payload.sub },
        include: { tenant: true },
      });
    } catch (error) {
      throw new UnauthorizedException('Service temporarily unavailable');
    }

    if (!user) {
      throw new UnauthorizedException();
    }

    if (!user.isActive) {
      throw new UnauthorizedException('This account has been deactivated');
    }

    // Section 2 (Ex-Staff): rejects a still-valid JWT issued before the
    // account was deleted, on the very next request - same defense this
    // guard already provides for deactivation.
    if (user.deletedAt) {
      throw new UnauthorizedException('This account no longer exists');
    }

    return {
      id: user.id,
      email: user.email,
      role: user.role,
      tenantId: user.tenantId,
      tenantStatus: user.tenant?.status,
      branchId: user.branchId,
      // Section 2.3: read by MustChangePasswordGuard on every request, not
      // just at login - so a stale-but-still-valid JWT can't route around
      // the requirement by simply not hitting /auth/login again.
      mustChangePassword: user.mustChangePassword,
      // Perf (Section B1): FeatureGuard/TrialGateGuard used to each run their own
      // separate tenant.findUnique() later in the same request purely to read these
      // two fields, even though the tenant row was already loaded right here via
      // `include: { tenant: true }`. Attaching them to req.user lets both guards read
      // from memory instead of re-querying - same data, same request, no second
      // round-trip. `?? null` matches the same normalization auth.service.ts's
      // login() already uses for these exact two fields.
      tenantEnabledFeatures: user.tenant?.enabledFeatures ?? null,
      tenantTrialEndsAt: user.tenant?.trialEndsAt ?? null,
    };
  }
}