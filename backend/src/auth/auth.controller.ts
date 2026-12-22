import { Body, Controller, HttpCode, Post, UnauthorizedException, UseGuards } from '@nestjs/common';
import { ThrottlerGuard } from '@nestjs/throttler';
import { Public, TokenService } from '@nestjs/authentication';
import { CredentialsService } from './credentials.service.js';

interface LoginBody {
  email?: unknown;
  password?: unknown;
}

@Public()
@Controller('auth')
export class AuthController {
  constructor(
    private readonly credentials: CredentialsService,
    private readonly tokens: TokenService,
  ) {}

  @Post('login')
  @UseGuards(ThrottlerGuard)
  @HttpCode(200)
  async login(@Body() body: LoginBody) {
    const { email, password } = body ?? {};
    if (typeof email !== 'string' || typeof password !== 'string') {
      throw new UnauthorizedException('Invalid email or password');
    }

    const user = await this.credentials.verify(email, password);
    if (!user) throw new UnauthorizedException('Invalid email or password');

    const issued = await this.tokens.issue(user.id, { method: 'password' });
    return { ...issued, user };
  }

}
