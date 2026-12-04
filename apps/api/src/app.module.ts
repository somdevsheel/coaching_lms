import { Global, MiddlewareConsumer, Module, NestModule } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { APP_FILTER, APP_GUARD } from '@nestjs/core';
import { JwtModule } from '@nestjs/jwt';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { LoggerModule } from 'nestjs-pino';
import { validateEnv } from './config/env';
import { AppConfig } from './config/app-config.service';
import { PrismaModule } from './common/prisma/prisma.service';
import { REDIS, RedisModule } from './common/redis/redis.module';
import type Redis from 'ioredis';
import { requestContextMiddleware } from './common/context/request-context';
import { AllExceptionsFilter } from './common/filters/all-exceptions.filter';
import { AuthGuard } from './common/auth/guards';
import { AccessResolver } from './common/auth/access-resolver.service';
import { ScopeService } from './common/auth/scope.service';
import { RedisThrottlerStorage } from './common/auth/redis-throttler.storage';
import { AuditModule } from './audit/audit.service';
import { NotificationsModule } from './notifications/notifications.module';
import { AuthController } from './auth/auth.controller';
import { AuthService } from './auth/auth.service';
import { TokenService } from './auth/token.service';
import { MfaService } from './auth/mfa.service';
import { AccountsService } from './users/accounts.service';
import { UsersService } from './users/users.service';
import { RolesController, StaffController, UsersController } from './users/users.controller';
import { InstituteController, InstituteService } from './institute/institute';
import { CoursesController, CoursesService } from './academics/courses';
import {
  AcademicSessionsController,
  CatalogService,
  ClassroomsController,
  SubjectsController,
} from './academics/catalog';
import { BatchesController, BatchesService } from './academics/batches';
import { StudentsController } from './students/students.controller';
import { StudentsService } from './students/students.service';
import { TeachersController, TeachersService } from './teachers/teachers';
import { TimetableController, TimetableService } from './timetable/timetable';
import { HealthController } from './health/health.controller';
import { AttendanceController, AttendanceService } from './learning/attendance';
import { AssignmentsController, AssignmentsService } from './learning/assignments';
import { ExamsController, ExamsService } from './learning/exams';
import { FeesController, InvoicesController, PaymentsController } from './fees/fees.controller';
import { FeesService } from './fees/fees.service';
import { RazorpayGateway } from './fees/razorpay.gateway';
import { StorageService, UrlSigner } from './media/storage';
import { MediaService } from './media/media.service';
import { CanUploadMedia, FilesController, MediaController } from './media/media.controller';
import { ContentController, ContentService } from './media/content';
import { StudentDocumentsController, StudentDocumentsService } from './students/documents';
import { MaintenanceScheduler } from './jobs/scheduler';
import { Inbox, NotificationsController, NotificationsGateway } from './notifications/inbox';
import { LiveClassesService, LiveController, LiveKitService } from './live/live';
import { RecordingsController, RecordingsService } from './live/recordings';
import { AiController, AiService } from './ai/ai';
import { AnalyticsController, AnalyticsService } from './analytics/analytics';
import { MetricsController } from './metrics/metrics';
import { AiIndexer } from './ai/indexer';
import { AnthropicProvider, LlmProvider } from './ai/llm';

@Global()
@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      validate: validateEnv,
      cache: true,
      // Tests configure everything in test/setup/env.ts; a developer's .env (real LiveKit,
      // Anthropic or Razorpay keys) must not leak into them.
      ignoreEnvFile: process.env.NODE_ENV === 'test',
    }),
  ],
  providers: [AppConfig],
  exports: [AppConfig],
})
class AppConfigModule {}

/** Never log these request fields. */
const REDACT_PATHS = [
  'req.headers.authorization',
  'req.headers.cookie',
  'res.headers["set-cookie"]',
  'req.body.password',
  'req.body.currentPassword',
  'req.body.newPassword',
  'req.body.refreshToken',
  'req.body.token',
  'req.body.code',
];

@Module({
  imports: [
    AppConfigModule,
    LoggerModule.forRootAsync({
      inject: [AppConfig],
      useFactory: (config: AppConfig) => ({
        pinoHttp: {
          level: config.get('NODE_ENV') === 'test' ? 'silent' : config.get('LOG_LEVEL'),
          redact: { paths: REDACT_PATHS, censor: '[REDACTED]' },
          genReqId: (req) => (req as unknown as { id: string }).id,
          customProps: (req) => ({
            userId: (req as unknown as { user?: { id: string } }).user?.id,
          }),
          autoLogging: { ignore: (req) => req.url?.startsWith('/api/v1/health') ?? false },
          transport:
            config.get('NODE_ENV') === 'development'
              ? { target: 'pino-pretty', options: { singleLine: true } }
              : undefined,
        },
      }),
    }),
    PrismaModule,
    RedisModule,
    AuditModule,
    NotificationsModule,
    JwtModule.registerAsync({
      global: true,
      inject: [AppConfig],
      useFactory: (config: AppConfig) => ({ secret: config.get('JWT_ACCESS_SECRET') }),
    }),
    ThrottlerModule.forRootAsync({
      inject: [AppConfig, REDIS],
      useFactory: (config: AppConfig, redis: Redis) => ({
        throttlers: [{ name: 'default', ttl: 60_000, limit: 300 }],
        storage: new RedisThrottlerStorage(redis),
        skipIf: () => config.get('NODE_ENV') === 'test' && config.get('THROTTLE_DISABLED'),
      }),
    }),
  ],
  controllers: [
    HealthController,
    AuthController,
    UsersController,
    RolesController,
    StaffController,
    InstituteController,
    CoursesController,
    SubjectsController,
    ClassroomsController,
    AcademicSessionsController,
    BatchesController,
    StudentsController,
    TeachersController,
    TimetableController,
    AttendanceController,
    AssignmentsController,
    ExamsController,
    FeesController,
    InvoicesController,
    PaymentsController,
    MediaController,
    FilesController,
    ContentController,
    StudentDocumentsController,
    NotificationsController,
    LiveController,
    RecordingsController,
    AiController,
    AnalyticsController,
    MetricsController,
  ],
  providers: [
    AccessResolver,
    ScopeService,
    TokenService,
    MfaService,
    AttendanceService,
    AssignmentsService,
    ExamsService,
    FeesService,
    RazorpayGateway,
    UrlSigner,
    StorageService,
    MediaService,
    CanUploadMedia,
    ContentService,
    StudentDocumentsService,
    MaintenanceScheduler,
    Inbox,
    NotificationsGateway,
    LiveKitService,
    LiveClassesService,
    RecordingsService,
    AiIndexer,
    { provide: LlmProvider, useClass: AnthropicProvider },
    AiService,
    AnalyticsService,
    AuthService,
    AccountsService,
    UsersService,
    InstituteService,
    CoursesService,
    CatalogService,
    BatchesService,
    StudentsService,
    TeachersService,
    TimetableService,
    { provide: APP_GUARD, useClass: ThrottlerGuard },
    { provide: APP_GUARD, useClass: AuthGuard },
    { provide: APP_FILTER, useClass: AllExceptionsFilter },
  ],
})
export class AppModule implements NestModule {
  configure(consumer: MiddlewareConsumer): void {
    consumer.apply(requestContextMiddleware).forRoutes('*path');
  }
}
