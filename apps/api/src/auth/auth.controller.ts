import { Body, Controller, Get, Inject, Post, Req, Res, UseGuards, ValidationPipe } from '@nestjs/common';
import { Response } from 'express';
import { AuthService, SessionUser, SessionWithRoles } from './auth.service';
import { LoginDto } from './login.dto';
import { OriginGuard } from './origin.guard';
import { AuthenticatedRequest, SessionGuard } from './session.guard';

@Controller('auth')
export class AuthController {
  constructor(@Inject(AuthService) private readonly auth: AuthService) {}

  @Post('login')
  @UseGuards(OriginGuard)
  async login(@Body(new ValidationPipe({ expectedType: LoginDto, whitelist: true, forbidNonWhitelisted: true })) body: LoginDto, @Req() request: AuthenticatedRequest, @Res({ passthrough: true }) response: Response): Promise<SessionUser> {
    const { user, token } = await this.auth.login(body.email, body.password, request.ip ?? 'unknown');
    response.cookie('vv_session', token, {
      httpOnly: true,
      sameSite: 'lax',
      secure: process.env.NODE_ENV === 'production',
      maxAge: 8 * 60 * 60 * 1000,
      path: '/api/v1',
    });
    return user;
  }

  @Get('me')
  @UseGuards(SessionGuard)
  async me(@Req() request: AuthenticatedRequest): Promise<SessionWithRoles> {
    return { ...request.sessionUser!, roles: await this.auth.rolesForUser(request.sessionUser!.id) };
  }

  @Post('logout')
  @UseGuards(OriginGuard, SessionGuard)
  async logout(@Req() request: AuthenticatedRequest, @Res({ passthrough: true }) response: Response): Promise<{ status: 'ok' }> {
    await this.auth.logout(request.sessionUser!.id, request.sessionToken!);
    response.clearCookie('vv_session', {
      httpOnly: true,
      sameSite: 'lax',
      secure: process.env.NODE_ENV === 'production',
      path: '/api/v1',
    });
    return { status: 'ok' };
  }
}
