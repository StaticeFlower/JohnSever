import {
  ArgumentsHost,
  BadRequestException,
  HttpStatus,
  NotFoundException,
} from '@nestjs/common';
import { ApiError } from '../errors/api-error.js';
import { ApiExceptionFilter } from './api-exception.filter.js';

function createMockHost() {
  const json = vi.fn();
  const status = vi.fn().mockReturnValue({ json });
  const response = {
    headersSent: false,
    status,
  };
  const host = {
    switchToHttp: () => ({
      getResponse: () => response,
    }),
  } as unknown as ArgumentsHost;

  return { host, status, json, response };
}

describe('ApiExceptionFilter', () => {
  const filter = new ApiExceptionFilter();

  it('preserves ApiError payloads verbatim', () => {
    const { host, status, json } = createMockHost();
    filter.catch(
      new ApiError(
        HttpStatus.TOO_MANY_REQUESTS,
        'OTP_RATE_LIMITED',
        'กรุณารอสักครู่',
        { retryAfterSeconds: 45 },
      ),
      host,
    );

    expect(status).toHaveBeenCalledWith(429);
    expect(json).toHaveBeenCalledWith({
      error: {
        code: 'OTP_RATE_LIMITED',
        message: 'กรุณารอสักครู่',
        details: { retryAfterSeconds: 45 },
      },
    });
  });

  it('wraps custom { code, message } HttpExceptions into unified error envelope', () => {
    const { host, status, json } = createMockHost();
    filter.catch(
      new NotFoundException({
        code: 'LOT_NOT_FOUND',
        message: 'ไม่พบลานจอดรถที่ระบุ',
      }),
      host,
    );

    expect(status).toHaveBeenCalledWith(404);
    expect(json).toHaveBeenCalledWith({
      error: {
        code: 'LOT_NOT_FOUND',
        message: 'ไม่พบลานจอดรถที่ระบุ',
      },
    });
  });

  it('normalizes standard Nest HttpException and array messages', () => {
    const { host, status, json } = createMockHost();
    filter.catch(new BadRequestException(['field is required']), host);

    expect(status).toHaveBeenCalledWith(400);
    expect(json).toHaveBeenCalledWith({
      error: {
        code: 'BAD_REQUEST',
        message: 'field is required',
        details: { issues: ['field is required'] },
      },
    });
  });

  it('handles unexpected errors with 500 INTERNAL_SERVER_ERROR', () => {
    const { host, status, json } = createMockHost();
    filter.catch(new Error('unexpected failure'), host);

    expect(status).toHaveBeenCalledWith(500);
    expect(json).toHaveBeenCalledWith({
      error: {
        code: 'INTERNAL_SERVER_ERROR',
        message: 'เกิดข้อผิดพลาดภายในระบบ กรุณาลองใหม่อีกครั้ง',
      },
    });
  });
});
