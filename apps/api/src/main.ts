import { NestFactory, Reflector } from '@nestjs/core';
import { AppModule } from './app.module';
import { JwtAuthGuard } from './common/guards/jwt-auth.guard';
import { TenantStatusGuard } from './common/guards/tenant-status.guard';
import { RolesGuard } from './common/guards/roles.guard';
import { BranchScopeGuard } from './common/guards/branch-scope.guard';
import { FeatureGuard } from './common/guards/feature.guard';
import { PrismaService } from './prisma/prisma.service';
import { createCsvImportWorker } from './products/csv-import.worker';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);

  app.enableCors({
    origin: process.env.FRONTEND_URL ?? 'http://localhost:3001',
    credentials: true,
  });

  const reflector = app.get(Reflector);
  const prisma = app.get(PrismaService);

  app.useGlobalGuards(
    new JwtAuthGuard(reflector),
    new TenantStatusGuard(reflector),
    new RolesGuard(reflector),
    // Must run after JwtAuthGuard so req.user (and its branchId) is populated.
    // Takes Prisma so it can check the branch on records that writes target by id.
    new BranchScopeGuard(prisma),
    // Also needs req.user (tenantId) - order relative to BranchScopeGuard doesn't
    // matter, the two guards check unrelated things.
    new FeatureGuard(reflector, prisma),
  );

  // Start the CSV import background worker
  createCsvImportWorker(process.env.REDIS_URL!);

  await app.listen(process.env.PORT ?? 3000);
}
bootstrap();