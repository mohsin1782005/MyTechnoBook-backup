import {
  Injectable,
  CanActivate,
  ExecutionContext,
  ForbiddenException,
} from '@nestjs/common';

/**
 * Restricts MANAGER users to their own assigned branch.
 *
 * Runs globally after JwtAuthGuard/RolesGuard so it can read req.user. ADMIN and
 * SUPER_ADMIN are untouched and can still query any branch in their tenant.
 *
 * Two things are enforced:
 *  1. Any branch identifier in the route params, query string, or body must be the
 *     manager's own branch, otherwise 403.
 *  2. A branch-filterable GET that omits branchId is pinned to their branch. Without
 *     this the guard would be trivially bypassable - `GET /orders` with no filter
 *     returns every branch's orders, so rejecting only explicit mismatches would
 *     leave the wider hole open.
 */
const BRANCH_KEYS = ['branchId', 'fromBranchId', 'toBranchId'] as const;

type FoundBranch = { key: string; value: string };

function collectBranchIds(source: unknown): FoundBranch[] {
  if (!source || typeof source !== 'object') return [];
  const record = source as Record<string, unknown>;
  const found: FoundBranch[] = [];
  for (const key of BRANCH_KEYS) {
    const value = record[key];
    if (typeof value === 'string' && value.length > 0) {
      found.push({ key, value });
    }
  }
  return found;
}

@Injectable()
export class BranchScopeGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest();
    const user = request.user;

    if (!user || user.role !== 'MANAGER') return true;

    // A manager with no branch assignment has nothing to scope to. Left unrestricted
    // deliberately so existing unassigned manager accounts keep working - assign a
    // branch on the Staff tab to bring someone under this guard.
    const assigned: string | undefined | null = user.branchId;
    if (!assigned) return true;

    const params = collectBranchIds(request.params);
    const query = collectBranchIds(request.query);
    const body = collectBranchIds(request.body);
    const all = [...params, ...query, ...body];

    const hasFrom = all.some((f) => f.key === 'fromBranchId');
    const hasTo = all.some((f) => f.key === 'toBranchId');

    if (hasFrom && hasTo) {
      // A stock transfer names two branches. A manager legitimately moves stock to or
      // from another branch, so it's enough that their own branch is one of the two
      // parties - they just can't broker a transfer between two other branches.
      const parties = all.filter((f) => f.key !== 'branchId');
      if (!parties.some((f) => f.value === assigned)) {
        throw new ForbiddenException(
          'Managers can only transfer stock to or from their own branch',
        );
      }
      const plain = all.filter((f) => f.key === 'branchId');
      if (plain.some((f) => f.value !== assigned)) {
        throw new ForbiddenException('Managers can only access data for their own branch');
      }
      return true;
    }

    if (all.some((f) => f.value !== assigned)) {
      throw new ForbiddenException('Managers can only access data for their own branch');
    }

    if (request.method === 'GET' && all.length === 0) {
      // Express 5 exposes req.query through a getter, so plain assignment silently does
      // nothing - it has to be redefined for the pinned filter to actually reach the
      // controller.
      Object.defineProperty(request, 'query', {
        value: { ...request.query, branchId: assigned },
        configurable: true,
        writable: true,
      });
    }

    return true;
  }
}
