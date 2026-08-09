import { Controller, Get, Query, Request } from '@nestjs/common';
import { AuditLogService } from './audit-log.service';
import { Roles } from '../common/decorators/roles.decorator';

@Controller('audit-log')
@Roles('ADMIN', 'SUPER_ADMIN')
export class AuditLogController {
  constructor(private auditLogService: AuditLogService) {}

  @Get()
  async getAuditLogs(
    @Request() req: any,
    @Query('tenantId') tenantId: string | undefined,
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
  ) {
    // ADMIN is always scoped to their own tenant, regardless of what (if
    // anything) they pass - same "acts on own tenant" pattern already used
    // for currency/features/loyalty-rate updates elsewhere in this app.
    // SUPER_ADMIN may filter by tenantId or omit it for every tenant.
    const scopedTenantId = req.user.role === 'SUPER_ADMIN' ? (tenantId ?? null) : req.user.tenantId;
    return this.auditLogService.getAuditLogs(
      scopedTenantId,
      page ? Number(page) : undefined,
      pageSize ? Number(pageSize) : undefined,
    );
  }
}
