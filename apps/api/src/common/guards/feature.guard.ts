import { Injectable, CanActivate, ExecutionContext, ForbiddenException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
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
  constructor(private reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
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

    // Perf (Section B1): read the same enabledFeatures JwtStrategy already loaded for
    // this request instead of re-querying the tenant here - see jwt.strategy.ts.
    const enabled = (user.tenantEnabledFeatures as Record<string, boolean> | null)?.[feature];

    if (enabled === false) {
      throw new ForbiddenException(`The ${feature} feature is turned off for this business`);
    }
    return true;
  }
}
