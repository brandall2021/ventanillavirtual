import { CanActivate, ExecutionContext, Inject, Injectable, UnauthorizedException } from '@nestjs/common';
import { Request } from 'express';
import { AuthService, SessionUser } from './auth.service';

export type AuthenticatedRequest = Request & { sessionUser?: SessionUser; sessionToken?: string };

@Injectable()
export class SessionGuard implements CanActivate {
  constructor(@Inject(AuthService) private readonly auth: AuthService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const cookie = request.headers.cookie?.split(';').map((part) => part.trim()).find((part) => part.startsWith('vv_session='));
    const token = cookie?.slice('vv_session='.length);
    if (!token || !/^[A-Za-z0-9_-]{43}$/.test(token)) throw new UnauthorizedException();
    request.sessionUser = await this.auth.userForToken(token);
    request.sessionToken = token;
    return true;
  }
}
