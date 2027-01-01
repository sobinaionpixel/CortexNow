import { Body, Controller, HttpCode, Post, UnauthorizedException, UseGuards, BadRequestException } from '@nestjs/common';
import { ThrottlerGuard } from '@nestjs/throttler';
import { CurrentUser, Public, TokenService } from '@nestjs/authentication';
import { CredentialsService, type AuthUser } from './credentials.service.js';

interface LoginBody {
  email?: unknown;
  password?: unknown;
}

@Controller('auth')
export class AuthController {
  constructor(
    private readonly credentials: CredentialsService,
    private readonly tokens: TokenService,
  ) {}

  @Post('login')
  @Public()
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

  @Post('session')
  async session(@CurrentUser() user: AuthUser) {
    const refreshed = await this.credentials.findById(user.id);
    if (!refreshed) throw new UnauthorizedException('Session user is no longer active.');
    return refreshed;
  }

  @Post('forgot-password')
  @Public()
  @UseGuards(ThrottlerGuard)
  @HttpCode(204)
  async forgotPassword(@Body() body: { email?: unknown }) {
    if (typeof body?.email !== 'string') throw new BadRequestException('Enter a valid email address.');
    await this.credentials.requestPasswordReset(body.email.trim().toLowerCase());
  }

  @Post('reset-password')
  @Public()
  @UseGuards(ThrottlerGuard)
  @HttpCode(204)
  async resetPassword(@Body() body: { token?: unknown; newPassword?: unknown }) {
    if (typeof body?.token !== 'string' || typeof body?.newPassword !== 'string' || body.newPassword.length < 8) throw new BadRequestException('Invalid or too-short password reset request.');
    if (!(await this.credentials.resetPassword(body.token, body.newPassword))) throw new BadRequestException('This reset link is invalid or expired.');
  }

}
