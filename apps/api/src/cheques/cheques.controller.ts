import { Controller, Post, Get, Body, Param, Query, Request } from '@nestjs/common';
import { ChequesService } from './cheques.service';
import { Roles } from '../common/decorators/roles.decorator';

@Controller('cheques')
export class ChequesController {
  constructor(private chequesService: ChequesService) {}

  @Post()
  @Roles('ADMIN', 'MANAGER')
  async createCheque(
    @Request() req: any,
    @Body() body: {
      chequeNumber: string;
      bankName: string;
      amount: number;
      relatedType: string;
      issuedDate: string;
      customerId?: string;
      supplierId?: string;
    },
  ) {
    return this.chequesService.createCheque(
      req.user.tenantId,
      body.chequeNumber,
      body.bankName,
      body.amount,
      body.relatedType,
      body.issuedDate,
      req.user.id,
      body.customerId,
      body.supplierId,
    );
  }

  @Get()
  @Roles('ADMIN', 'MANAGER')
  async getCheques(
    @Request() req: any,
    @Query('status') status?: string,
    @Query('relatedType') relatedType?: string,
  ) {
    return this.chequesService.getCheques(req.user.tenantId, status, relatedType);
  }

  @Get(':id')
  @Roles('ADMIN', 'MANAGER')
  async getChequeById(@Request() req: any, @Param('id') id: string) {
    return this.chequesService.getChequeById(req.user.tenantId, id);
  }

  @Post(':id/clear')
  @Roles('ADMIN', 'MANAGER')
  async clearCheque(@Request() req: any, @Param('id') id: string) {
    return this.chequesService.clearCheque(req.user.tenantId, id, req.user.id);
  }

  @Post(':id/bounce')
  @Roles('ADMIN', 'MANAGER')
  async bounceCheque(@Request() req: any, @Param('id') id: string) {
    return this.chequesService.bounceCheque(req.user.tenantId, id);
  }
}
