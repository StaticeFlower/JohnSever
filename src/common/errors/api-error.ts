import { HttpException, HttpStatus } from '@nestjs/common';

export interface ApiErrorPayload {
  code: string;
  message: string;
  details?: Record<string, unknown>;
}

export interface ApiErrorBody {
  error: ApiErrorPayload;
}

export class ApiError extends HttpException {
  readonly code: string;
  readonly details?: Record<string, unknown>;

  constructor(
    status: HttpStatus,
    code: string,
    message: string,
    details?: Record<string, unknown>,
  ) {
    const body: ApiErrorBody = {
      error: {
        code,
        message,
        ...(details !== undefined ? { details } : {}),
      },
    };
    super(body, status);
    this.code = code;
    this.details = details;
  }
}
