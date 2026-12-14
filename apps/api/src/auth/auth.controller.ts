import { Body, Controller, Get, Inject, Logger, Post, Query, Req, Res, UnauthorizedException, UseGuards, ValidationPipe } from '@nestjs/common';
import { Request, Response } from 'express';
import { clearSessionCookie, setSessionCookie } from './auth-cookie';
import { AuthService, SessionUser, SessionWithRoles } from './auth.service';
import { LoginDto } from './login.dto';
import { OAuthService } from './oauth.service';
import { OriginGuard } from './origin.guard';
import { AuthenticatedRequest, SessionGuard } from './session.guard';

@Controller('auth')
export class AuthController {
  private readonly logger = new Logger(AuthController.name);

  constructor(
    @Inject(AuthService) private readonly auth: AuthService,
    @Inject(OAuthService) private readonly oauth: OAuthService,
  ) {}

  @Post('login')
  @UseGuards(OriginGuard)
  async login(@Body(new ValidationPipe({ expectedType: LoginDto, whitelist: true, forbidNonWhitelisted: true })) body: LoginDto, @Req() request: AuthenticatedRequest, @Res({ passthrough: true }) response: Response): Promise<SessionUser> {
    const { user, token } = await this.auth.login(body.email, body.password, request.ip ?? 'unknown');
    setSessionCookie(response, token);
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
    clearSessionCookie(response);
    return { status: 'ok' };
  }

  @Get('providers')
  providers(): { google: boolean } {
    return { google: this.oauth.enabled() };
  }

  @Get('google/start')
  async googleStart(
    @Query('returnTo') returnTo: string | undefined,
    @Req() request: Request,
    @Res() response: Response,
  ): Promise<void> {
    const { state, codeChallenge } = await this.oauth.begin(returnTo, request.ip ?? 'unknown');
    response.redirect(302, this.oauth.authorizationUrl(state, codeChallenge));
  }

  @Get('google/callback')
  async googleCallback(
    @Query('code') code: string | undefined,
    @Query('state') state: string | undefined,
    @Query('error') error: string | undefined,
    @Req() request: Request,
    @Res() response: Response,
  ): Promise<void> {
    if (error || !code || !state) {
      response.redirect(302, '/login?error=oauth');
      return;
    }
    try {
      const { token, returnTo } = await this.oauth.complete({
        code, state, clientIp: request.ip ?? 'unknown',
      });
      setSessionCookie(response, token);
      response.redirect(302, returnTo);
    } catch (error) {
      if (!(error instanceof UnauthorizedException)) {
        this.logger.error('Falló el callback de Google', error instanceof Error ? error.stack : String(error));
      }
      response.redirect(302, '/login?error=oauth');
    }
  }
}
