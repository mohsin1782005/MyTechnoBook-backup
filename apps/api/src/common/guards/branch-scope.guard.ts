import {
  Injectable,
  CanActivate,
  ExecutionContext,
  ForbiddenException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { PrismaService } from '../../prisma/prisma.service';

/**
 * Restricts MANAGER and CASHIER users to their own assigned branch.
 *
 * Runs globally after JwtAuthGuard/RolesGuard so it can read req.user. ADMIN and
 * SUPER_ADMIN are untouched and can still reach any branch in their tenant.
 *
 * Three things are enforced:
 *  1. Any branch identifier in the route params, query string, or body must be the
 *     user's own branch, otherwise 403.
 *  2. A branch-filterable GET that omits branchId is pinned to their branch. Without
 *     this the guard would be trivially bypassable - `GET /orders` with no filter
 *     returns every branch's orders, so rejecting only explicit mismatches would
 *     leave the wider hole open.
 *  3. Writes that act on an *existing* record carry no branchId in the request - the
 *     branch lives on the stored row (dispatching a transfer, receiving a purchase
 *     order, converting a quotation). Those are looked up and checked too, otherwise
 *     rules 1 and 2 only cover the endpoints that happen to name a branch up front.
 *
 * Cross-branch *reads* stay open on purpose: checking whether another branch has
 * stock is a legitimate everyday question for both roles.
 */
const BRANCH_KEYS = ['branchId', 'fromBranchId', 'toBranchId'] as const;

const SCOPED_ROLES = ['MANAGER', 'CASHIER'];

type FoundBranch = { key: string; value: string };

/**
 * Write routes whose branch is only knowable by loading the record. `fields` is
 * checked with "any match wins", which is what a stock transfer needs: the user may
 * legitimately act on a transfer where their branch is either the source or the
 * destination.
 */
const OWNED_WRITE_ROUTES: {
  pattern: RegExp;
  model: string;
  fields: string[];
  label: string;
}[] = [
  {
    pattern: /^\/stock-transfers\/([^/]+)\/(dispatch|receive|cancel)$/,
    model: 'stockTransfer',
    fields: ['fromBranchId', 'toBranchId'],
    label: 'stock transfer',
  },
  {
    pattern: /^\/product-batches\/([^/]+)(?:\/adjust)?$/,
    model: 'productBatch',
    fields: ['branchId'],
    label: 'product batch',
  },
  {
    pattern: /^\/product-serials\/([^/]+)\/(sell|return|restock|transfer)$/,
    model: 'productSerial',
    fields: ['branchId'],
    label: 'product serial',
  },
  {
    pattern: /^\/returns\/([^/]+)\/(approve|reject|complete)$/,
    model: 'return',
    fields: ['branchId'],
    label: 'return',
  },
  {
    pattern: /^\/purchase-orders\/([^/]+)\/(send|receive|cancel)$/,
    model: 'purchaseOrder',
    fields: ['branchId'],
    label: 'purchase order',
  },
  {
    pattern: /^\/quotations\/([^/]+)\/convert$/,
    model: 'quotation',
    fields: ['branchId'],
    label: 'quotation',
  },
  {
    pattern: /^\/fixed-assets\/([^/]+)\/(depreciate|dispose)$/,
    model: 'fixedAsset',
    fields: ['branchId'],
    label: 'fixed asset',
  },
  {
    pattern: /^\/orders\/([^/]+)\/void$/,
    model: 'order',
    fields: ['branchId'],
    label: 'order',
  },
];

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

// POS branch/till accountability: tillId was never in BRANCH_KEYS, so
// nothing validated that a submitted till actually belongs to the branch
// the request claims - only the POS dropdown's own scoping (till list
// filtered to the selected branch) prevented a mismatch, and a direct API
// call could bypass that entirely. Currently appears in two request
// bodies: POST /orders and POST /quotations/:id/convert - generic by key
// name (same pattern as collectBranchIds), not hardcoded per-route, so any
// future endpoint accepting tillId is covered automatically too.
function collectTillId(source: unknown): string | undefined {
  if (!source || typeof source !== 'object') return undefined;
  const value = (source as Record<string, unknown>).tillId;
  return typeof value === 'string' && value.length > 0 ? value : undefined;
}

@Injectable()
export class BranchScopeGuard implements CanActivate {
  constructor(
    private prisma: PrismaService,
    private reflector: Reflector,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    // Section 2.3: POST /auth/change-password (@AllowBeforeAccountSetup())
    // must stay reachable even for a MANAGER/CASHIER with no branch
    // assigned - without this, a branch-less staff member has no
    // endpoint left that isn't blocked, since there's no "assign a
    // branch after creation" endpoint to fix it any other way either.
    const isAllowed = this.reflector.getAllAndOverride<boolean>(
      'allowBeforeAccountSetup',
      [context.getHandler(), context.getClass()],
    );
    if (isAllowed) return true;

    const request = context.switchToHttp().getRequest();
    const user = request.user;

    if (!user || !SCOPED_ROLES.includes(user.role)) return true;

    // MED-04: a MANAGER/CASHIER with no branch assignment used to be left
    // unrestricted here ("nothing to scope to"), which in practice meant
    // unscoped access to every branch's data - the opposite of what this
    // guard exists to enforce. Reject instead; the fix is assigning a
    // branch on the Staff tab, which was already the documented
    // operational rule (CLAUDE.md: "always assign a branch at invite
    // time") - this just makes the guard actually enforce that rule
    // instead of silently degrading when it isn't followed.
    const assigned: string | undefined | null = user.branchId;
    if (!assigned) {
      throw new ForbiddenException(
        'No branch is assigned to this account yet. Ask an admin to assign one before continuing.',
      );
    }

    const params = collectBranchIds(request.params);
    const query = collectBranchIds(request.query);
    const body = collectBranchIds(request.body);
    const all = [...params, ...query, ...body];

    const hasFrom = all.some((f) => f.key === 'fromBranchId');
    const hasTo = all.some((f) => f.key === 'toBranchId');

    if (hasFrom && hasTo) {
      // A stock transfer names two branches. Moving stock to or from another branch is
      // legitimate, so it's enough to be one of the two parties - what's blocked is
      // brokering a transfer between two branches that aren't yours.
      const parties = all.filter((f) => f.key !== 'branchId');
      if (!parties.some((f) => f.value === assigned)) {
        throw new ForbiddenException(
          'You can only transfer stock to or from your own branch',
        );
      }
      const plain = all.filter((f) => f.key === 'branchId');
      if (plain.some((f) => f.value !== assigned)) {
        throw new ForbiddenException(
          'You can only access data for your own branch',
        );
      }
      return true;
    }

    if (all.some((f) => f.value !== assigned)) {
      throw new ForbiddenException(
        'You can only access data for your own branch',
      );
    }

    // POS branch/till accountability: same "look it up, verify it belongs
    // to your branch" shape as assertOwnsTargetRecord below, but for a
    // tillId named directly in this request rather than an existing
    // record being written to. A missing/other-tenant's till is left
    // alone so the endpoint answers with its own error, same philosophy
    // as everywhere else in this guard.
    const tillId =
      collectTillId(request.params) ??
      collectTillId(request.query) ??
      collectTillId(request.body);
    if (tillId) {
      const till = await this.prisma.till.findFirst({
        where: { id: tillId, tenantId: user.tenantId },
        select: { branchId: true },
      });
      if (till && till.branchId !== assigned) {
        throw new ForbiddenException(
          'You can only use a till belonging to your own branch',
        );
      }
    }

    if (request.method !== 'GET') {
      await this.assertOwnsTargetRecord(request, user, assigned);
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

  /**
   * For writes against an existing record, load it and confirm it belongs to the
   * caller's branch. Missing records are left alone so the endpoint can return its own
   * 404 rather than this guard leaking existence as a 403.
   */
  private async assertOwnsTargetRecord(
    request: any,
    user: { tenantId: string },
    assigned: string,
  ) {
    const path: string = request.path ?? '';

    // Creating a return names an order, not a branch - the branch comes from that order.
    if (request.method === 'POST' && /^\/returns\/?$/.test(path)) {
      const orderId = request.body?.orderId;
      if (typeof orderId === 'string' && orderId.length > 0) {
        const order = await this.prisma.order.findFirst({
          where: { id: orderId, tenantId: user.tenantId },
          select: { branchId: true },
        });
        if (order && order.branchId !== assigned) {
          throw new ForbiddenException(
            'You can only process returns for orders from your own branch',
          );
        }
      }
      return;
    }

    for (const route of OWNED_WRITE_ROUTES) {
      const match = route.pattern.exec(path);
      if (!match) continue;

      const id = match[1];
      const select = Object.fromEntries(route.fields.map((f) => [f, true]));
      const record = await (this.prisma as any)[route.model].findFirst({
        where: { id, tenantId: user.tenantId },
        select,
      });

      // Not found (or another tenant's) - let the endpoint answer with its own 404.
      if (!record) return;

      const belongs = route.fields.some((f) => record[f] === assigned);
      if (!belongs) {
        throw new ForbiddenException(
          `You can only act on a ${route.label} belonging to your own branch`,
        );
      }
      return;
    }
  }
}
