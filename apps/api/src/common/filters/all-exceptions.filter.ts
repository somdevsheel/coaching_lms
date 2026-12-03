import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { ThrottlerException } from '@nestjs/throttler';
import type { Request, Response } from 'express';
import type { ApiErrorBody } from '@cip/shared-types';

/** Postgres error codes surfaced through Prisma for raw constraint violations. */
const PG_EXCLUSION_VIOLATION = '23P01';
const PG_CHECK_VIOLATION = '23514';

const CONSTRAINT_MESSAGES: Record<string, string> = {
  class_sessions_no_teacher_overlap: 'The teacher already has a class at this time',
  class_sessions_no_classroom_overlap: 'The classroom is already booked at this time',
  class_sessions_no_batch_overlap: 'The batch already has a class at this time',
};

@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger('Exceptions');

  catch(exception: unknown, host: ArgumentsHost): void {
    const ctx = host.switchToHttp();
    const res = ctx.getResponse<Response>();
    const req = ctx.getRequest<Request & { id?: string }>();
    const body = this.toBody(exception);
    body.requestId = req.id;

    if (body.statusCode >= 500) {
      this.logger.error({ err: exception, requestId: req.id, path: req.path }, 'Unhandled error');
    }
    res.status(body.statusCode).json(body);
  }

  private toBody(exception: unknown): ApiErrorBody {
    if (exception instanceof ThrottlerException) {
      return {
        statusCode: 429,
        error: 'Too Many Requests',
        message: 'Too many requests, please try again later',
      };
    }
    if (exception instanceof HttpException) {
      const status = exception.getStatus();
      const resp = exception.getResponse();
      const r = typeof resp === 'string' ? { message: resp } : (resp as Record<string, unknown>);
      return {
        statusCode: status,
        error: HttpStatus[status]?.replace(/_/g, ' ') ?? 'Error',
        message: Array.isArray(r.message)
          ? r.message.join('; ')
          : String(r.message ?? exception.message),
        details: r.details ?? (r.code ? { code: r.code } : undefined),
      };
    }
    if (exception instanceof Prisma.PrismaClientKnownRequestError) {
      if (exception.code === 'P2002') {
        const target = (exception.meta?.target as string[] | string | undefined) ?? 'field';
        return {
          statusCode: 409,
          error: 'Conflict',
          message: `A record with this ${[target].flat().join(', ')} already exists`,
        };
      }
      if (exception.code === 'P2025' || exception.code === 'P2001') {
        return { statusCode: 404, error: 'Not Found', message: 'Record not found' };
      }
      if (exception.code === 'P2003') {
        return {
          statusCode: 409,
          error: 'Conflict',
          message: 'Referenced record does not exist or is still in use',
        };
      }
      const pgMessage = String(exception.meta?.message ?? exception.message);
      const constraint = Object.keys(CONSTRAINT_MESSAGES).find((c) => pgMessage.includes(c));
      if (exception.code === 'P2010' || constraint) {
        if (constraint)
          return { statusCode: 409, error: 'Conflict', message: CONSTRAINT_MESSAGES[constraint] };
      }
    }
    const pgCode = (exception as { meta?: { code?: string } })?.meta?.code;
    const message = (exception as Error)?.message ?? '';
    const constraint = Object.keys(CONSTRAINT_MESSAGES).find((c) => message.includes(c));
    if (constraint || pgCode === PG_EXCLUSION_VIOLATION) {
      return {
        statusCode: 409,
        error: 'Conflict',
        message: constraint ? CONSTRAINT_MESSAGES[constraint] : 'Schedule conflict',
      };
    }
    if (pgCode === PG_CHECK_VIOLATION) {
      return { statusCode: 400, error: 'Bad Request', message: 'Data violates a validation rule' };
    }
    return {
      statusCode: 500,
      error: 'Internal Server Error',
      message: 'An unexpected error occurred',
    };
  }
}
