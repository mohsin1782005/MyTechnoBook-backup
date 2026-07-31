import { Injectable, CanActivate, ExecutionContext, ForbiddenException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { PrismaService } from '../../prisma/prisma.service';
import { REQUIRES_FEATURE_KEY, FeatureKey } from '../decorators/requires-feature.decorator';

/**
 * Blocks a route entirely when the tenant has turned that feature off. Off means fully
 * dormant - this covers both creating new activity (issuing a gift card) and using
 * existing balances (redeeming one), since every gated route here is a write. Reads
 * are deliberately never decorated, so existing data stays visible/manageable even
 * with the feature off, per the product decision.
 */
@Injectable()
export class FeatureGuard implements CanActivate {
  constructor(
    private reflector: Reflector,
    private prisma: PrismaService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const feature = this.reflector.getAllAndOverride<FeatureKey | undefined>(
      REQUIRES_FEATURE_KEY,
      [context.getHandler(), context.getClass()],
    );
    if (!feature) return true;

    const request = context.switchToHttp().getRequest();
    const user = request.user;
    // SUPER_ADMIN has no tenant of their own; other guards already gate what they can
    // reach, so there's nothing to check a feature flag against here.
    if (!user?.tenantId) return true;

    const tenant = await this.prisma.tenant.findUnique({
      where: { id: user.tenantId },
      select: { enabledFeatures: true },
    });
    const enabled = (tenant?.enabledFeatures as Record<string, boolean> | null)?.[feature];

    if (enabled === false) {
      throw new ForbiddenException(`The ${feature} feature is turned off for this business`);
    }
    return true;
  }
}
