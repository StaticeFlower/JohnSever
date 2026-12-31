import { HttpStatus } from '@nestjs/common';
import { ApiResponse, type SchemaObject } from '@nestjs/swagger';

export const API_ERROR_SCHEMA: SchemaObject = {
  type: 'object',
  required: ['error'],
  properties: {
    error: {
      type: 'object',
      required: ['code', 'message'],
      properties: {
        code: {
          type: 'string',
          description: 'รหัสข้อผิดพลาดมาตรฐานแบบ UPPER_SNAKE_CASE',
          example: 'VALIDATION_ERROR',
        },
        message: {
          type: 'string',
          description: 'ข้อความอธิบายข้อผิดพลาดภาษาไทยสำหรับแสดงผล',
          example: 'ข้อมูลไม่ถูกต้อง กรุณาตรวจสอบอีกครั้ง',
        },
        details: {
          type: 'object',
          nullable: true,
          additionalProperties: true,
          description: 'รายละเอียดเพิ่มเติมของข้อผิดพลาด (ถ้ามี)',
        },
      },
    },
  },
};

export const PAGINATION_SCHEMA: SchemaObject = {
  type: 'object',
  required: ['page', 'pageSize', 'totalItems', 'totalPages'],
  properties: {
    page: {
      type: 'integer',
      minimum: 1,
      description: 'หมายเลขหน้าปัจจุบัน (เริ่มจาก 1)',
      example: 1,
    },
    pageSize: {
      type: 'integer',
      minimum: 1,
      maximum: 50,
      description: 'จำนวนรายการต่อหน้า',
      example: 20,
    },
    totalItems: {
      type: 'integer',
      minimum: 0,
      description: 'จำนวนรายการทั้งหมดที่ตรงตามเงื่อนไข',
      example: 8,
    },
    totalPages: {
      type: 'integer',
      minimum: 0,
      description: 'จำนวนหน้าทั้งหมด',
      example: 1,
    },
  },
};

export function apiErrorSchema(
  code: string,
  message: string,
  details?: Record<string, unknown>,
): SchemaObject {
  return {
    ...API_ERROR_SCHEMA,
    example: {
      error: {
        code,
        message,
        ...(details !== undefined ? { details } : {}),
      },
    },
  };
}

export function apiErrorResponse(
  status: number,
  description: string,
  code: string,
  message: string,
  details?: Record<string, unknown>,
): MethodDecorator & ClassDecorator {
  return ApiResponse({
    status,
    description,
    schema: apiErrorSchema(code, message, details),
  });
}

export function ApiBadRequestError(
  code = 'BAD_REQUEST',
  message = 'คำขอไม่ถูกต้อง กรุณาตรวจสอบข้อมูลอีกครั้ง',
  description = 'คำขอไม่ถูกต้อง (400 Bad Request)',
  details?: Record<string, unknown>,
): MethodDecorator & ClassDecorator {
  return apiErrorResponse(
    HttpStatus.BAD_REQUEST,
    description,
    code,
    message,
    details,
  );
}

export function ApiUnauthorizedError(
  code = 'UNAUTHENTICATED',
  message = 'กรุณาเข้าสู่ระบบก่อนใช้งาน',
  description = 'ยังไม่ได้เข้าสู่ระบบหรือสิทธิ์ไม่ถูกต้อง (401 Unauthorized)',
): MethodDecorator & ClassDecorator {
  return apiErrorResponse(HttpStatus.UNAUTHORIZED, description, code, message);
}

export function ApiForbiddenError(
  code = 'FORBIDDEN',
  message = 'ไม่มีสิทธิ์เข้าถึงทรัพยากรนี้',
  description = 'ไม่มีสิทธิ์เข้าถึง (403 Forbidden)',
): MethodDecorator & ClassDecorator {
  return apiErrorResponse(HttpStatus.FORBIDDEN, description, code, message);
}

export function ApiNotFoundError(
  code = 'NOT_FOUND',
  message = 'ไม่พบข้อมูลที่ต้องการ',
  description = 'ไม่พบทรัพยากรที่ระบุ (404 Not Found)',
): MethodDecorator & ClassDecorator {
  return apiErrorResponse(HttpStatus.NOT_FOUND, description, code, message);
}

export function ApiConflictError(
  code = 'CONFLICT',
  message = 'ไม่สามารถดำเนินการได้เนื่องจากสถานะข้อมูลขัดแย้งกัน',
  description = 'ข้อมูลซ้ำซ้อนหรือสถานะขัดแย้ง (409 Conflict)',
  details?: Record<string, unknown>,
): MethodDecorator & ClassDecorator {
  return apiErrorResponse(
    HttpStatus.CONFLICT,
    description,
    code,
    message,
    details,
  );
}

export function ApiGoneError(
  code = 'GONE',
  message = 'รายการหมดอายุแล้ว กรุณาดำเนินการใหม่',
  description = 'รายการหมดอายุหรือถูกใช้ไปแล้ว (410 Gone)',
): MethodDecorator & ClassDecorator {
  return apiErrorResponse(HttpStatus.GONE, description, code, message);
}

export function ApiValidationError(
  message = 'ข้อมูลไม่ถูกต้อง กรุณาตรวจสอบอีกครั้ง',
  description = 'ข้อมูลนำเข้าไม่ผ่านการตรวจสอบ (422 Unprocessable Entity)',
  details: Record<string, unknown> = {
    issues: [{ path: 'field', message: 'รูปแบบข้อมูลไม่ถูกต้อง' }],
  },
): MethodDecorator & ClassDecorator {
  return apiErrorResponse(
    HttpStatus.UNPROCESSABLE_ENTITY,
    description,
    'VALIDATION_ERROR',
    message,
    details,
  );
}

export function ApiRateLimitError(
  code = 'OTP_RATE_LIMITED',
  message = 'ส่งคำขอถี่เกินกำหนด กรุณารอสักครู่แล้วลองใหม่',
  description = 'เกินโควตาหรือติดช่วงเวลาหน่วง (429 Too Many Requests)',
  details?: Record<string, unknown>,
): MethodDecorator & ClassDecorator {
  return apiErrorResponse(
    HttpStatus.TOO_MANY_REQUESTS,
    description,
    code,
    message,
    details,
  );
}
