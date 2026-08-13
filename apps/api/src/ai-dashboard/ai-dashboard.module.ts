import { Module } from '@nestjs/common';
import { AiDashboardController } from './ai-dashboard.controller';
import { AiDashboardService } from './ai-dashboard.service';
import { InsightsService } from './insights.service';
import { ChartSummariesService } from './chart-summaries.service';
import { GeminiClientService } from './gemini-client.service';
import { RedisCacheService } from '../common/redis-cache.service';
import { OrdersModule } from '../orders/orders.module';
import { BranchesModule } from '../branches/branches.module';

@Module({
  imports: [OrdersModule, BranchesModule],
  controllers: [AiDashboardController],
  providers: [AiDashboardService, InsightsService, ChartSummariesService, GeminiClientService, RedisCacheService],
})
export class AiDashboardModule {}
