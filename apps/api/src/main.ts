import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { json, urlencoded } from 'express';
import { AppModule } from './app.module';
import { validateEnv } from './config/env';

async function bootstrap(): Promise<void> {
  const config = validateEnv(process.env);
  const app = await NestFactory.create(AppModule, { bodyParser: false });
  app.use(json({ limit: '100kb' }), urlencoded({ extended: false, limit: '100kb' }));
  app.enableCors({ origin: config.appOrigin, credentials: true, methods: ['GET', 'POST'], allowedHeaders: ['Content-Type'] });
  app.setGlobalPrefix('api/v1', { exclude: ['health', 'ready'] });
  if (config.exposeDocs) {
    const document = SwaggerModule.createDocument(app, new DocumentBuilder()
      .setTitle('Ventanilla Virtual FACE · UNT')
      .setDescription('Rutas reales de la base técnica, fase 1')
      .setVersion('1.0')
      .build());
    SwaggerModule.setup('api/docs', app, document);
  }
  app.enableShutdownHooks();
  const port = Number(process.env.PORT || 3000);
  const host = process.env.NODE_ENV === 'production' ? '0.0.0.0' : '127.0.0.1';
  await app.listen(port, host);
}

void bootstrap();
