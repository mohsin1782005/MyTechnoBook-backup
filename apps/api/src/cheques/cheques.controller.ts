import {
  Controller,
  Post,
  Get,
  Body,
  Param,
  Query,
  Request,
} from '@nestjs/common';
import { ChequesService } from './cheques.service';
import { AuthService } from '../auth/auth.service';
import { Roles } from '../common/decorators/roles.decorator';
import { RequiresFeature } from '../common/decorators/requires-feature.decorator';

@Controller('cheques')
export class ChequesController {
  constructor(
    private chequesService: ChequesService,
    private authService: AuthService,
  ) {}

  @Post()
  @Roles('ADMIN', 'MANAGER')
  @RequiresFeature('cheques')
  async createCheque(
    @Request() req: any,
    @Body()
    body: {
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
    return this.chequesService.getCheques(
      req.user.tenantId,
      status,
      relatedType,
    );
  }

  @Get(':id')
  @Roles('ADMIN', 'MANAGER')
  async getChequeById(@Request() req: any, @Param('id') id: string) {
    return this.chequesService.getChequeById(req.user.tenantId, id);
  }

  // Section 5.2: clearing posts a real payment (customer or supplier ledger
  // + journal entry, same as recordPayment) on a Manager's word alone - now
  // needs Admin approval instead. Bouncing (below) posts nothing, so it's
  // deliberately left ungated.
  @Post(':id/clear')
  @Roles('ADMIN', 'MANAGER')
  @RequiresFeature('cheques')
  async clearCheque(
    @Request() req: any,
    @Param('id') id: string,
    @Body() body?: { adminStepUp?: { email?: string; password?: string } },
  ) {
    await this.authService.requireStepUpForManager(
      req.user.role,
      req.user.tenantId,
      body?.adminStepUp,
    );
    return this.chequesService.clearCheque(req.user.tenantId, id, req.user.id);
  }

  @Post(':id/bounce')
  @Roles('ADMIN', 'MANAGER')
  @RequiresFeature('cheques')
  async bounceCheque(@Request() req: any, @Param('id') id: string) {
    return this.chequesService.bounceCheque(req.user.tenantId, id, req.user.id);
  }
}
