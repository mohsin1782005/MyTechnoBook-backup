import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';

// LOW-01: the audit_logs table has existed in the schema since the original
// 10-table core, but nothing ever wrote to it or read from it until now.
@Injectable()
export class AuditLogService {
  constructor(private prisma: PrismaService) {}

  // Best-effort, fire-and-forget in spirit: a logging failure must never
  // block or roll back the privileged action it's recording. Same principle
  // already used for the approval email in admin.service.ts ("don't fail
  // the approval if email fails - just log it"). Callers still `await` this
  // (so log ordering is deterministic for tests), but a thrown error here
  // is caught and swallowed rather than propagated.
  async log(entry: {
    tenantId: string | null;
    userId: string;
    action: string;
    tableName: string;
    recordId: string;
    oldData?: unknown;
    newData?: unknown;
  }) {
    try {
      await this.prisma.auditLog.create({
        data: {
          tenantId: entry.tenantId,
          userId: entry.userId,
          action: entry.action,
          tableName: entry.tableName,
          recordId: entry.recordId,
          oldData: entry.oldData === undefined ? undefined : (entry.oldData as any),
          newData: entry.newData === undefined ? undefined : (entry.newData as any),
        },
      });
    } catch (error) {
      console.error('Audit log write failed (non-fatal):', error);
    }
  }

  // ADMIN is always pinned to their own tenant by the controller (never
  // trusts a client-supplied tenantId for that role). SUPER_ADMIN has no
  // tenant of their own and may pass one to filter, or omit it to see
  // every tenant's privileged actions - the platform-wide view the role
  // implies everywhere else in this app (e.g. GET /admin/tenants).
  async getAuditLogs(tenantId: string | null, page = 1, pageSize = 50) {
    const safePageSize = Math.min(Math.max(pageSize, 1), 100);
    const safePage = Math.max(page, 1);
    const where = tenantId ? { tenantId } : {};

    const [data, total] = await Promise.all([
      this.prisma.auditLog.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: (safePage - 1) * safePageSize,
        take: safePageSize,
      }),
      this.prisma.auditLog.count({ where }),
    ]);

    // Actor name resolution is a separate query rather than a relation
    // (AuditLog.userId has no FK to User in the schema - it's not defined
    // as a relation there, just a plain string column, so `include` isn't
    // an option without a schema change this pass doesn't otherwise need).
    const userIds = [...new Set(data.map((d) => d.userId))];
    const users = await this.prisma.user.findMany({
      where: { id: { in: userIds } },
      select: { id: true, name: true, email: true },
    });
    const userById = new Map(users.map((u) => [u.id, u]));

    return {
      data: data.map((entry) => ({
        ...entry,
        actor: userById.get(entry.userId) ?? null,
      })),
      total,
      page: safePage,
      pageSize: safePageSize,
    };
  }
}
