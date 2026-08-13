import { Body, Controller, Get, HttpCode, HttpStatus, Post, Request } from '@nestjs/common';
import { AiDashboardService } from './ai-dashboard.service';
import { InsightsService } from './insights.service';
import { ChartSummariesService } from './chart-summaries.service';
import { Roles } from '../common/decorators/roles.decorator';
import { BlockedDuringTrial } from '../common/decorators/blocked-during-trial.decorator';

// Milestone 5: gated behind the exact same TrialGateGuard mechanism as
// Accounting/CSV import - a trial tenant gets a 403 with a clear upgrade
// message, not silent failure. ADMIN-only, matching "AI Dashboard for
// Admin/business owner."
@Controller('ai-dashboard')
@BlockedDuringTrial('AI Dashboard')
@Roles('ADMIN')
export class AiDashboardController {
  constructor(
    private aiDashboardService: AiDashboardService,
    private insightsService: InsightsService,
    private chartSummariesService: ChartSummariesService,
  ) {}

  // A question/answer exchange, not a resource creation - 200, not Nest's default 201 for POST.
  @Post('ask')
  @HttpCode(HttpStatus.OK)
  async ask(@Request() req: any, @Body() body: { question: string }) {
    return this.aiDashboardService.ask(req.user.tenantId, body.question);
  }

  // Deterministic detection, computed/cached once per tenant per day - see
  // insights.service.ts. Cheap to call repeatedly; the cache hit is what
  // makes that true, not any per-request throttling here.
  @Get('insights')
  async getInsights(@Request() req: any) {
    return this.insightsService.getInsights(req.user.tenantId);
  }

  // Same once-per-day cache pattern as insights, one paragraph per existing
  // dashboard chart - see chart-summaries.service.ts.
  @Get('chart-summaries')
  async getChartSummaries(@Request() req: any) {
    return this.chartSummariesService.getChartSummaries(req.user.tenantId);
  }
}
