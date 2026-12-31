import { z } from 'zod';

export const BookingPackageTypeSchema = z.enum(
  ['HOURS_2', 'HOURS_3', 'DAY_PASS'],
  {
    error: 'แพ็กเกจเวลาต้องเป็น HOURS_2, HOURS_3 หรือ DAY_PASS',
  },
);

export const CreateBookingSchema = z.object({
  lotId: z
    .string({ error: 'กรุณาเลือกลานจอดรถ' })
    .trim()
    .min(1, 'กรุณาเลือกลานจอดรถ'),
  vehicleId: z
    .string({ error: 'กรุณาเลือกรถยนต์' })
    .trim()
    .min(1, 'กรุณาเลือกรถยนต์'),
  startTime: z
    .string({ error: 'กรุณาระบุเวลาเริ่มจอด' })
    .trim()
    .refine((val) => !Number.isNaN(Date.parse(val)), {
      message: 'รูปแบบเวลาเริ่มจอด (startTime) ไม่ถูกต้อง',
    }),
  packageType: BookingPackageTypeSchema,
});

export type CreateBookingInput = z.output<typeof CreateBookingSchema>;

export const SwitchBookingVehicleSchema = z.object({
  vehicleId: z
    .string({ error: 'กรุณาเลือกรถยนต์คันใหม่' })
    .trim()
    .min(1, 'กรุณาเลือกรถยนต์คันใหม่'),
});

export type SwitchBookingVehicleInput = z.output<
  typeof SwitchBookingVehicleSchema
>;

export const CreateExtensionSchema = z.object({
  additionalHours: z
    .number({ error: 'กรุณาระบุจำนวนชั่วโมงที่ต้องการต่อเวลา (1 หรือ 2 ชม.)' })
    .int()
    .refine((val): val is 1 | 2 => val === 1 || val === 2, {
      message: 'สามารถต่อเวลาจอดได้ครั้งละ 1 หรือ 2 ชั่วโมง',
    }),
});

export type CreateExtensionInput = z.output<typeof CreateExtensionSchema>;

export const PromptPayWebhookSchema = z.object({
  eventId: z.string().trim().min(1, 'eventId is required'),
  providerRef: z.string().trim().min(1, 'providerRef is required'),
  amount: z.number().int().positive(),
  status: z.enum(['PAID', 'EXPIRED']),
  paidAt: z
    .string()
    .refine((val) => !Number.isNaN(Date.parse(val)), {
      message: 'Invalid paidAt timestamp',
    })
    .optional(),
});

export type PromptPayWebhookPayload = z.output<typeof PromptPayWebhookSchema>;
