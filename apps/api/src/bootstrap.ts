import { INestApplication, VersioningType } from '@nestjs/common';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import type { NestExpressApplication } from '@nestjs/platform-express';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';
import { Logger } from 'nestjs-pino';
import { AppConfig } from './config/app-config.service';
import { metricsMiddleware } from './metrics/metrics';

/** Shared HTTP setup for the real server and the e2e test harness. */
export function configureApp(app: NestExpressApplication): INestApplication {
  const config = app.get(AppConfig);
  app.useLogger(app.get(Logger));
  app.set('trust proxy', config.get('TRUST_PROXY') ? 1 : false);
  app.disable('x-powered-by');
  app.use(metricsMiddleware);
  app.use(helmet());
  app.use(cookieParser(config.get('COOKIE_SECRET')));
  // LiveKit posts webhooks as application/webhook+json; parse it so the raw body is kept for signatures.
  app.useBodyParser('json', {
    limit: '3mb',
    type: ['application/json', 'application/webhook+json'],
  });
  app.enableCors({
    origin: config.webOrigins,
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'],
    allowedHeaders: ['Content-Type', 'Authorization', 'X-Request-Id', 'X-Client-Platform'],
    exposedHeaders: ['X-Request-Id'],
  });
  app.setGlobalPrefix('api');
  app.enableVersioning({ type: VersioningType.URI, defaultVersion: '1' });
  app.enableShutdownHooks();

  const swaggerEnabled = config.get('SWAGGER_ENABLED') ?? !config.isProduction;
  if (swaggerEnabled) {
    const doc = SwaggerModule.createDocument(
      app,
      new DocumentBuilder()
        .setTitle('Coaching Institute Platform API')
        .setDescription('REST API for the institute management system and LMS.')
        .setVersion('1.0')
        .addBearerAuth()
        .build(),
    );
    SwaggerModule.setup('api/docs', app, doc, { jsonDocumentUrl: 'api/docs-json' });
  }
  return app;
}
