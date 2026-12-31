import { BadRequestException, Injectable } from '@nestjs/common';
import type { PipeTransform } from '@nestjs/common';
import type { z } from 'zod';

@Injectable()
export class DiscoveryZodPipe<T> implements PipeTransform<unknown, T> {
  constructor(private readonly schema: z.ZodType<T>) {}

  transform(value: unknown): T {
    const parsed = this.schema.safeParse(value);
    if (!parsed.success) {
      const issues = parsed.error.issues.map((issue) => ({
        path: issue.path.join('.'),
        message: issue.message,
      }));
      throw new BadRequestException({
        error: {
          code: 'VALIDATION_ERROR',
          message: 'ข้อมูลคำขอไม่ถูกต้อง กรุณาตรวจสอบอีกครั้ง',
          details: { issues },
        },
      });
    }
    return parsed.data;
  }
}
