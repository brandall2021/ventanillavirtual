import { randomUUID } from 'node:crypto';
import { Injectable, NestMiddleware } from '@nestjs/common';
import { Request, Response, NextFunction } from 'express';

@Injectable()
export class RequestIdMiddleware implements NestMiddleware {
  use(_request: Request, response: Response, next: NextFunction): void {
    const requestId = randomUUID();
    const start = performance.now();
    response.setHeader('X-Request-ID', requestId);
    response.once('finish', () => {
      // Nunca loguear URL, cuerpo, cookies, correo ni dirección IP.
      console.info(JSON.stringify({
        request_id: requestId,
        status: response.statusCode,
        duration_ms: Math.round(performance.now() - start),
      }));
    });
    next();
  }
}
