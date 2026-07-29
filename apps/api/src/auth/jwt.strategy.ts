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
      secretOrKey: process.env.JWT_SECRET || 'fallback-secret',
    });
  }

  async validate(payload: any) {
    // Only a genuine DB-connectivity failure should fall back to trusting the token -
    // the !user / !user.isActive checks below must be able to actually reject the
    // request, so they live outside this try block rather than being swallowed by it.
    let user;
    try {
      user = await this.prisma.user.findUnique({
        where: { id: payload.sub },
        include: { tenant: true },
      });
    } catch (error) {
      // If database is unreachable, use payload data from token
      return {
        id: payload.sub,
        email: payload.email,
        role: payload.role,
        tenantId: payload.tenantId,
        tenantStatus: 'ACTIVE',
      };
    }

    if (!user) {
      throw new UnauthorizedException();
    }

    if (!user.isActive) {
      throw new UnauthorizedException('This account has been deactivated');
    }

    return {
      id: user.id,
      email: user.email,
      role: user.role,
      tenantId: user.tenantId,
      tenantStatus: user.tenant?.status,
      branchId: user.branchId,
    };
  }
}