import { NestFactory, Reflector } from '@nestjs/core';
import { ValidationPipe } from '@nestjs/common';
import helmet from 'helmet';
import { AppModule } from './app.module';
import { JwtAuthGuard } from './common/guards/jwt-auth.guard';
import { TenantStatusGuard } from './common/guards/tenant-status.guard';
import { MustChangePasswordGuard } from './common/guards/must-change-password.guard';
import { RolesGuard } from './common/guards/roles.guard';
import { BranchScopeGuard } from './common/guards/branch-scope.guard';
import { FeatureGuard } from './common/guards/feature.guard';
import { TrialGateGuard } from './common/guards/trial-gate.guard';
import { PrismaService } from './prisma/prisma.service';
import { createCsvImportWorker } from './products/csv-import.worker';

async function bootstrap() {
  // HIGH-05: in production, silently falling back to localhost:3001 means a
  // misconfigured/missing FRONTEND_URL breaks CORS in a way that's easy to
  // miss until a customer reports it. Fail loudly at boot instead. Local dev
  // keeps the localhost fallback so `.env` isn't mandatory there.
  const isProduction = process.env.NODE_ENV === 'production';
  if (isProduction && !process.env.FRONTEND_URL) {
    throw new Error(
      'FRONTEND_URL environment variable is required in production (CORS origin). ' +
        'Set it to the deployed frontend URL, e.g. https://pos-system-mohsin17.vercel.app',
    );
  }

  const app = await NestFactory.create(AppModule);

  // MED-05: standard HTTP security headers (X-Frame-Options,
  // X-Content-Type-Options, HSTS, etc). crossOriginResourcePolicy is
  // relaxed to 'cross-origin' because the frontend (Vercel) and this API
  // (Render) are different origins by design - the default 'same-origin'
  // value would have browsers block the frontend's own fetches.
  app.use(
    helmet({
      crossOriginResourcePolicy: { policy: 'cross-origin' },
    }),
  );

  app.enableCors({
    origin: process.env.FRONTEND_URL ?? 'http://localhost:3001',
    credentials: true,
  });

  // MED-01: global DTO validation. Only classes carrying class-validator
  // decorators are actually checked (currently LoginDto/RegisterDto,
  // extended incrementally) - DTOs without decorators pass through
  // unchanged, so this doesn't affect any existing endpoint's behaviour.
  // whitelist/forbidNonWhitelisted are deliberately left off: most existing
  // DTOs across the app have no decorators yet, and whitelist mode would
  // silently strip every field off them.
  app.useGlobalPipes(new ValidationPipe({ transform: true }));

  const reflector = app.get(Reflector);
  const prisma = app.get(PrismaService);

  app.useGlobalGuards(
    new JwtAuthGuard(reflector),
    new TenantStatusGuard(reflector),
    // Section 2.3: same account-state-gate tier as TenantStatusGuard just
    // above, so it runs right after it and before role/branch/feature
    // checks below.
    new MustChangePasswordGuard(reflector),
    new RolesGuard(reflector),
    // Must run after JwtAuthGuard so req.user (and its branchId) is populated.
    // Takes Prisma so it can check the branch on records that writes target by id.
    // Section 2.3: also takes reflector now, so it can respect the same
    // @AllowBeforeAccountSetup() exemption as MustChangePasswordGuard.
    new BranchScopeGuard(prisma, reflector),
    // Also needs req.user (tenantId) - order relative to BranchScopeGuard doesn't
    // matter, the two guards check unrelated things.
    new FeatureGuard(reflector, prisma),
    // Section 6.2: same tier/dependencies as FeatureGuard just above - order
    // between the two doesn't matter, they check unrelated things.
    new TrialGateGuard(reflector, prisma),
  );

  // Start the CSV import background worker - reuses the same PrismaService
  // instance as the rest of the app (see csv-import.worker.ts) rather than
  // opening a second connection pool.
  createCsvImportWorker(process.env.REDIS_URL!, prisma);

  await app.listen(process.env.PORT ?? 3000);

  // Bug fix: a BullMQ/ioredis-internal command promise (not one this
  // codebase awaits directly) rejecting with no .catch() anywhere in the
  // chain - e.g. "Connection is closed" when Upstash drops the connection
  // mid-command - crashed the entire process via Node's default
  // unhandled-rejection behavior, taking down login/POS/everything for one
  // optional feature's (CSV import) dependency being unavailable. The
  // queue- and worker-level 'error' listeners in
  // products.service.ts/csv-import.worker.ts close the specific gaps
  // found; this is the process-wide backstop for anything else leaking the
  // same way from third-party internals this codebase can't directly wrap
  // in a try/catch. Deliberately registered only *after* listen() succeeds,
  // not at module load - a genuine fatal boot failure (bad config, the port
  // already in use, Prisma unreachable at startup) should still crash and
  // let the host platform's restart-on-crash recover it; this backstop is
  // only for a dependency failing *after* the app is already up and
  // serving traffic, matching the CSV-import/Redis scenario it exists for.
  // Logs loudly (this should never be silent) but never exits.
  process.on('unhandledRejection', (reason) => {
    console.error('[unhandled rejection - process kept alive]', reason);
  });
}
bootstrap();
