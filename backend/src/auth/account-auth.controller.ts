import { Body, Controller, HttpCode, Post, UnauthorizedException } from '@nestjs/common';
import { CurrentUser } from '@nestjs/authentication';
import { CredentialsService, type AuthUser } from './credentials.service.js';

@Controller('auth')
export class AccountAuthController {
  constructor(private readonly credentials: CredentialsService) {}

  @Post('change-password')
  @HttpCode(204)
  async changePassword(@Body() body: { currentPassword?: unknown; newPassword?: unknown }, @CurrentUser() user: AuthUser) {
    if (typeof body?.currentPassword !== 'string' || typeof body?.newPassword !== 'string' || body.newPassword.length < 8) {
      throw new UnauthorizedException('Use a new password with at least 8 characters.');
    }
    if (!(await this.credentials.changePassword(user.id, body.currentPassword, body.newPassword))) {
      throw new UnauthorizedException('Current password is incorrect.');
    }
  }
}
