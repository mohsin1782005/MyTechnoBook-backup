import { Controller, Post, Body } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import {
  IsEmail,
  IsString,
  MinLength,
  MaxLength,
  Matches,
  IsOptional,
} from 'class-validator';
import { AuthService } from './auth.service';
import { Public } from '../common/decorators/public.decorator';

// MED-01: these two endpoints are the highest-risk inputs in the app (public,
// unauthenticated, directly touch Supabase Auth) so they get real DTO
// validation first. Malformed payloads are now rejected by the global
// ValidationPipe (see main.ts) before reaching AuthService at all.
class LoginDto {
  @IsEmail()
  email!: string;

  @IsString()
  @MinLength(1)
  password!: string;
}

class RegisterDto {
  @IsString()
  @MinLength(1)
  @MaxLength(200)
  businessName!: string;

  @IsString()
  @Matches(/^[a-z0-9-]+$/, {
    message: 'subdomain may only contain lowercase letters, numbers, and hyphens',
  })
  @MaxLength(40)
  subdomain!: string;

  @IsString()
  @MinLength(1)
  @MaxLength(200)
  ownerName!: string;

  @IsEmail()
  email!: string;

  @IsString()
  @MinLength(8)
  password!: string;

  @IsOptional()
  @IsString()
  currency?: string;

  // MED-06: optional at the DTO/shape level - AuthService.register() is what
  // actually enforces presence (required in production, best-effort in dev).
  @IsOptional()
  @IsString()
  captchaToken?: string;
}

@Controller('auth')
export class AuthController {
  constructor(private authService: AuthService) {}

  // HIGH-01: 5 requests per 60s per IP, tighter than the 100/min app default.
  @Public()
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @Post('login')
  async login(@Body() dto: LoginDto) {
    return this.authService.login(dto.email, dto.password);
  }

  @Public()
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @Post('register')
  async register(@Body() dto: RegisterDto) {
    return this.authService.register(
      dto.businessName,
      dto.subdomain,
      dto.ownerName,
      dto.email,
      dto.password,
      dto.currency,
      dto.captchaToken,
    );
  }
}