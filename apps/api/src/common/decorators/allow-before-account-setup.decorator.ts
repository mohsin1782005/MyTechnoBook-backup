import { SetMetadata } from '@nestjs/common';

// Section 2.3: applied to POST /auth/change-password only - the one
// endpoint that must stay reachable regardless of account-state gates
// that would otherwise block it, since it's how those states get
// resolved in the first place. Covers both MustChangePasswordGuard (the
// flag this exists for) and BranchScopeGuard (a pre-existing guard that
// blocks a MANAGER/CASHIER with no branch assigned from *every* endpoint
// with no exemption mechanism at all - without this, a branch-less staff
// member created via the no-email path would be permanently locked out,
// unable to even reach the one screen that could get them unstuck). Same
// SetMetadata + Reflector pattern as @Public().
export const AllowBeforeAccountSetup = () =>
  SetMetadata('allowBeforeAccountSetup', true);
