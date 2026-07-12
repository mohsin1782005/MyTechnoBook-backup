import { NestFactory, Reflector } from '@nestjs/core';
import { AppModule } from './app.module';
import { JwtAuthGuard } from './common/guards/jwt-auth.guard';
import { TenantStatusGuard } from './common/guards/tenant-status.guard';
import { RolesGuard } from './common/guards/roles.guard';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  
  const reflector = app.get(Reflector);
  
  app.useGlobalGuards(
    new JwtAuthGuard(reflector),
    new TenantStatusGuard(reflector),
    new RolesGuard(reflector),
  );

  await app.listen(process.env.PORT ?? 3000);
}
bootstrap();