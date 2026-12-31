import { z } from 'zod';
import type { UserId } from '../../common/types/branded.js';

export const ThaiPhoneSchema = z
  .string({ error: 'กรุณากรอกเบอร์โทรศัพท์มือถือไทย 10 หลักให้ถูกต้อง' })
  .transform((raw) => raw.trim().replace(/[\s-]/g, ''))
  .refine((val) => /^(0[689]\d{8}|\+66[689]\d{8})$/.test(val), {
    message: 'กรุณากรอกเบอร์โทรศัพท์มือถือไทย 10 หลักให้ถูกต้อง',
  })
  .transform((val) => (val.startsWith('0') ? `+66${val.slice(1)}` : val));

export const CreateOtpRequestSchema = z.object({
  phoneNumber: ThaiPhoneSchema,
});

export type CreateOtpRequestInput = z.output<typeof CreateOtpRequestSchema>;

export const VerifyOtpSessionSchema = z.object({
  challengeId: z
    .string({ error: 'กรุณาระบุ challengeId' })
    .trim()
    .min(1, 'กรุณาระบุ challengeId'),
  otpCode: z
    .string({ error: 'กรุณากรอกรหัส OTP 6 หลัก' })
    .trim()
    .regex(/^\d{6}$/, 'รหัส OTP ต้องเป็นตัวเลข 6 หลัก'),
});

export type VerifyOtpSessionInput = z.output<typeof VerifyOtpSessionSchema>;

const NullableFullNameSchema = z.union([
  z.null(),
  z
    .string()
    .trim()
    .min(1, 'กรุณากรอกชื่อ-นามสกุลให้ถูกต้อง')
    .max(120, 'ชื่อ-นามสกุลต้องไม่เกิน 120 ตัวอักษร'),
]);

const NullableEmailSchema = z.union([
  z.null(),
  z
    .string()
    .trim()
    .pipe(z.email('รูปแบบอีเมลไม่ถูกต้อง').max(254, 'อีเมลต้องไม่เกิน 254 ตัวอักษร')),
]);

export const UpdateProfileSchema = z.object({
  fullName: NullableFullNameSchema.optional(),
  email: NullableEmailSchema.optional(),
});

export type UpdateProfileInput = z.output<typeof UpdateProfileSchema>;

export interface OtpRequestResponse {
  challengeId: string;
  phoneNumber: string;
  refCode: string;
  expiresInSeconds: number;
  resendAvailableInSeconds: number;
}

export interface UserProfile {
  id: UserId;
  phoneNumber: string;
  fullName: string | null;
  email: string | null;
  phoneVerified: true;
  createdAt: string;
}

export interface CreateSessionResponse {
  user: UserProfile;
  isNewUser: boolean;
}

export interface CurrentUserPayload {
  userId: UserId;
  phoneNumber: string;
}

export interface UserNotificationPrefs {
  notifyPreExpirySms: boolean;
  notifyOverstaySms: boolean;
  notifyReceiptEmail: boolean;
}

export interface UserContact {
  userId: UserId;
  phoneNumber: string;
  fullName: string | null;
  email: string | null;
  notificationPrefs: UserNotificationPrefs;
}
