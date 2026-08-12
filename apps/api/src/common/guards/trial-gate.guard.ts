import {
  Injectable,
  CanActivate,
  ExecutionContext,
  ForbiddenException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { PrismaService } from '../../prisma/prisma.service';
import { BLOCKED_DURING_TRIAL_KEY } from '../decorators/blocked-during-trial.decorator';

/**
 * Section 6.2: real backend enforcement for the Accounting/CSV-import
 * demo-tier gate - Section 6.1 only built the frontend popup, which a
 * trial tenant could trivially bypass by calling the API directly. Same
 * structure as FeatureGuard (registered globally, no-ops unless a route is
 * decorated) so this covers a whole controller in one place instead of a
 * check duplicated per-endpoint - and, applied at the class level,
 * automatically covers any future endpoint added to that controller too,
 * with no risk of forgetting to add the check to it.
 *
 * trialEndsAt != null is the same "signed up via trial" signal the
 * frontend's lib/trial.ts uses - not a live expiry comparison, since no
 * expiry enforcement exists yet (see Section 6.1's own note on this).
 */
@Injectable()
export class TrialGateGuard implements CanActivate {
  constructor(
    private reflector: Reflector,
    private prisma: PrismaService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const featureName = this.reflector.getAllAndOverride<string | undefined>(
      BLOCKED_DURING_TRIAL_KEY,
      [context.getHandler(), context.getClass()],
    );
    if (!featureName) return true;

    const request = context.switchToHttp().getRequest();
    const user = request.user;
    // SUPER_ADMIN has no tenant of their own - nothing to check a trial
    // flag against.
    if (!user?.tenantId) return true;

    const tenant = await this.prisma.tenant.findUnique({
      where: { id: user.tenantId },
      select: { trialEndsAt: true },
    });

    if (tenant?.trialEndsAt) {
      throw new ForbiddenException(
        `${featureName} requires full access - your business is on a 30-day trial. Request an upgrade to unlock it.`,
      );
    }
    return true;
  }
}
