import { CanActivate, ExecutionContext, ForbiddenException, Injectable } from '@nestjs/common';
import { Request } from 'express';

@Injectable()
export class OriginGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<Request>();
    const expected = process.env.APP_ORIGIN;
    if (!expected || request.headers.origin !== expected) {
      throw new ForbiddenException('Origen no permitido');
    }
    return true;
  }
}
