import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import type { Response } from 'express';
import type { ApiErrorBody, ApiErrorPayload } from '../errors/api-error.js';

function defaultCodeForStatus(status: number): string {
  switch (status) {
    case HttpStatus.BAD_REQUEST:
      return 'BAD_REQUEST';
    case HttpStatus.UNAUTHORIZED:
      return 'UNAUTHENTICATED';
    case HttpStatus.FORBIDDEN:
      return 'FORBIDDEN';
    case HttpStatus.NOT_FOUND:
      return 'NOT_FOUND';
    case HttpStatus.CONFLICT:
      return 'CONFLICT';
    case HttpStatus.GONE:
      return 'GONE';
    case HttpStatus.UNPROCESSABLE_ENTITY:
      return 'VALIDATION_ERROR';
    case HttpStatus.TOO_MANY_REQUESTS:
      return 'RATE_LIMITED';
    default:
      return status >= 500 ? 'INTERNAL_SERVER_ERROR' : 'HTTP_ERROR';
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function extractApiErrorPayload(
  exception: HttpException,
  status: number,
): ApiErrorPayload {
  const response = exception.getResponse();

  if (isRecord(response) && isRecord(response.error)) {
    const err = response.error;
    if (typeof err.code === 'string' && typeof err.message === 'string') {
      return {
        code: err.code,
        message: err.message,
        ...(isRecord(err.details) ? { details: err.details } : {}),
      };
    }
  }

  if (
    isRecord(response) &&
    typeof response.code === 'string' &&
    typeof response.message === 'string'
  ) {
    return {
      code: response.code,
      message: response.message,
      ...(isRecord(response.details) ? { details: response.details } : {}),
    };
  }

  if (typeof response === 'string') {
    return {
      code: defaultCodeForStatus(status),
      message: response,
    };
  }

  if (isRecord(response)) {
    const rawMessage = response.message;
    if (Array.isArray(rawMessage)) {
      const messages = rawMessage.map((item) => String(item));
      return {
        code: defaultCodeForStatus(status),
        message: messages[0] ?? exception.message,
        details: { issues: messages },
      };
    }
    if (typeof rawMessage === 'string') {
      return {
        code: defaultCodeForStatus(status),
        message: rawMessage,
        ...(isRecord(response.details) ? { details: response.details } : {}),
      };
    }
  }

  return {
    code: defaultCodeForStatus(status),
    message: exception.message || 'เกิดข้อผิดพลาด กรุณาลองใหม่อีกครั้ง',
  };
}

@Catch()
export class ApiExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger(ApiExceptionFilter.name);

  catch(exception: unknown, host: ArgumentsHost): void {
    const res = host.switchToHttp().getResponse<Response>();

    if (res.headersSent) {
      return;
    }

    if (exception instanceof HttpException) {
      const status = exception.getStatus();
      const body: ApiErrorBody = {
        error: extractApiErrorPayload(exception, status),
      };
      res.status(status).json(body);
      return;
    }

    this.logger.error(
      exception instanceof Error ? exception.message : String(exception),
      exception instanceof Error ? exception.stack : undefined,
    );

    const fallbackBody: ApiErrorBody = {
      error: {
        code: 'INTERNAL_SERVER_ERROR',
        message: 'เกิดข้อผิดพลาดภายในระบบ กรุณาลองใหม่อีกครั้ง',
      },
    };
    res.status(HttpStatus.INTERNAL_SERVER_ERROR).json(fallbackBody);
  }
}
