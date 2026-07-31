import { Controller, Post, Body } from '@nestjs/common';
import { AuthService } from './auth.service';
import { Public } from '../common/decorators/public.decorator';

class LoginDto {
  email!: string;
  password!: string;
}

class RegisterDto {
  businessName!: string;
  subdomain!: string;
  ownerName!: string;
  email!: string;
  password!: string;
  currency?: string;
}

@Controller('auth')
export class AuthController {
  constructor(private authService: AuthService) {}

  @Public()
  @Post('login')
  async login(@Body() dto: LoginDto) {
    return this.authService.login(dto.email, dto.password);
  }

  @Public()
  @Post('register')
  async register(@Body() dto: RegisterDto) {
    return this.authService.register(
      dto.businessName,
      dto.subdomain,
      dto.ownerName,
      dto.email,
      dto.password,
      dto.currency,
    );
  }
}