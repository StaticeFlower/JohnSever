import { z } from 'zod';
import {
  DEFAULT_WHITELIST_BATCH_LIMIT,
  MAX_WHITELIST_BATCH_LIMIT,
} from './lpr-sync.constants.js';

export const WhitelistJobsQuerySchema = z.object({
  limit: z.coerce
    .number()
    .int()
    .min(1, 'limit ต้องมีค่าอย่างน้อย 1')
    .max(MAX_WHITELIST_BATCH_LIMIT, `limit ต้องไม่เกิน ${MAX_WHITELIST_BATCH_LIMIT}`)
    .default(DEFAULT_WHITELIST_BATCH_LIMIT),
});

export type WhitelistJobsQuery = z.output<typeof WhitelistJobsQuerySchema>;

export const UpdateWhitelistJobSchema = z.object({
  status: z.enum(['SYNCED', 'FAILED'], {
    error: 'status ต้องเป็น SYNCED หรือ FAILED',
  }),
  errorMessage: z
    .string()
    .trim()
    .max(500, 'errorMessage ต้องไม่เกิน 500 ตัวอักษร')
    .optional(),
});

export type UpdateWhitelistJobInput = z.output<typeof UpdateWhitelistJobSchema>;

export const LprCameraEventSchema = z.object({
  eventId: z
    .string({ error: 'กรุณาระบุ eventId' })
    .trim()
    .min(1, 'eventId ต้องไม่ว่าง')
    .max(128, 'eventId ต้องไม่เกิน 128 ตัวอักษร'),
  direction: z.enum(['ENTRY', 'EXIT'], {
    error: 'direction ต้องเป็น ENTRY หรือ EXIT',
  }),
  plateRead: z
    .string({ error: 'กรุณาระบุป้ายทะเบียนที่กล้องอ่านได้' })
    .trim()
    .min(1, 'plateRead ต้องไม่ว่าง')
    .max(32, 'plateRead ต้องไม่เกิน 32 ตัวอักษร'),
  confidence: z
    .number({ error: 'confidence ต้องเป็นตัวเลข 0-1' })
    .min(0, 'confidence ต้องอยู่ระหว่าง 0 ถึง 1')
    .max(1, 'confidence ต้องอยู่ระหว่าง 0 ถึง 1'),
  capturedAt: z
    .union([z.string().min(1), z.date()])
    .transform((val, ctx) => {
      const parsed = val instanceof Date ? val : new Date(val);
      if (Number.isNaN(parsed.getTime())) {
        ctx.addIssue({
          code: 'custom',
          message: 'capturedAt ต้องเป็นวันที่เวลาแบบ ISO-8601 ที่ถูกต้อง',
        });
        return z.NEVER;
      }
      return parsed;
    }),
  availableSlotsSnapshot: z
    .number()
    .int('availableSlotsSnapshot ต้องเป็นจำนวนเต็ม')
    .min(0, 'availableSlotsSnapshot ต้องไม่ติดลบ')
    .max(10000, 'availableSlotsSnapshot สูงเกินกว่ากำหนด')
    .optional(),
});

export type LprCameraEventInput = z.output<typeof LprCameraEventSchema>;

export const BackupVerificationSchema = z.object({
  tokenOrCode: z
    .string({ error: 'กรุณาระบุ tokenOrCode' })
    .trim()
    .min(1, 'tokenOrCode ต้องไม่ว่าง')
    .max(256, 'tokenOrCode ต้องไม่เกิน 256 ตัวอักษร'),
  direction: z.enum(['ENTRY', 'EXIT'], {
    error: 'direction ต้องเป็น ENTRY หรือ EXIT',
  }),
});

export type BackupVerificationInput = z.output<typeof BackupVerificationSchema>;

export const SandboxTriggerEventSchema = z.object({
  bookingId: z
    .string({ error: 'กรุณาระบุ bookingId' })
    .trim()
    .min(1, 'bookingId ต้องไม่ว่าง'),
  direction: z.enum(['ENTRY', 'EXIT'], {
    error: 'direction ต้องเป็น ENTRY หรือ EXIT',
  }),
  simulateOverstay: z.boolean().optional().default(false),
});

export type SandboxTriggerEventInput = z.output<typeof SandboxTriggerEventSchema>;
