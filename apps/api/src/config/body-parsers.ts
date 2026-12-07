import { INestApplication } from '@nestjs/common';
import { json, raw, Request, Response, NextFunction, urlencoded } from 'express';

export function installBodyParsers(app: INestApplication): void {
  // La firma Chatwoot cubre los bytes exactos, no un JSON parseado y reserializado.
  const webhookParser = raw({ type: 'application/json', limit: '64kb' });
  app.use((req: Request, res: Response, next: NextFunction) => {
    if (req.method !== 'POST' || req.path !== '/api/v1/integrations/chatwoot/webhook') return next();
    webhookParser(req, res, (error?: Error & { type?: string }) => {
      if (!error) return next();
      const status = error.type === 'entity.too.large' ? 413 : 400;
      // No pasar errores del parser a Nest: pueden contener headers/cuerpo.
      res.status(status).json({ statusCode: status, message: 'Evento inválido' });
    });
  });
  app.use(json({ limit: '100kb' }), urlencoded({ extended: false, limit: '100kb' }));
}
