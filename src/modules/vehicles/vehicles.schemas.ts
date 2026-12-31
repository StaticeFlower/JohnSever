import { z } from 'zod';
import { normalizeThaiPlate } from './plate-normalizer.js';
import { isThaiProvince, type ThaiProvince } from './thai-provinces.js';

export const VehicleTypeSchema = z.enum(['SEDAN', 'SUV', 'EV'], {
  error: 'ประเภทรถต้องเป็น SEDAN, SUV หรือ EV',
});

export const ThaiProvinceSchema = z
  .string({ error: 'กรุณาเลือกจังหวัดบนป้ายทะเบียน' })
  .trim()
  .refine((val): val is ThaiProvince => isThaiProvince(val), {
    message: 'กรุณาเลือกจังหวัดของประเทศไทยให้ถูกต้อง',
  });

const ThaiPlateInputSchema = z
  .string({ error: 'กรุณากรอกป้ายทะเบียนรถ' })
  .refine((val) => normalizeThaiPlate(val) !== null, {
    message:
      'รูปแบบป้ายทะเบียนไม่ถูกต้อง (ตัวอย่างที่ถูกต้อง: กข 4829 หรือ 1กก 2345)',
  });

const OptionalModelColorSchema = z
  .union([
    z.null(),
    z.string().trim().max(80, 'รุ่นรถ/สีต้องไม่เกิน 80 ตัวอักษร'),
  ])
  .transform((val) => (val === null || val.length === 0 ? null : val));

export const CreateVehicleSchema = z.object({
  plateNumber: ThaiPlateInputSchema,
  province: ThaiProvinceSchema,
  vehicleType: VehicleTypeSchema.default('SEDAN'),
  modelColor: OptionalModelColorSchema.optional().transform((val) =>
    val === undefined ? null : val,
  ),
  isDefault: z.boolean().optional(),
});

export type CreateVehicleInput = z.output<typeof CreateVehicleSchema>;

export const UpdateVehicleSchema = z.object({
  plateNumber: ThaiPlateInputSchema.optional(),
  province: ThaiProvinceSchema.optional(),
  vehicleType: VehicleTypeSchema.optional(),
  modelColor: OptionalModelColorSchema.optional(),
  isDefault: z.boolean().optional(),
});

export type UpdateVehicleInput = z.output<typeof UpdateVehicleSchema>;
