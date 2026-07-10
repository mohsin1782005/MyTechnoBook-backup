import { Controller, Post, Body } from '@nestjs/common';
import { AuthService } from './auth.service';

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
}

@Controller('auth')
export class AuthController {
  constructor(private authService: AuthService) {}

  @Post('login')
  async login(@Body() dto: LoginDto) {
    return this.authService.login(dto.email, dto.password);
  }

  @Post('register')
  async register(@Body() dto: RegisterDto) {
    return this.authService.register(
      dto.businessName,
      dto.subdomain,
      dto.ownerName,
      dto.email,
      dto.password,
    );
  }
}