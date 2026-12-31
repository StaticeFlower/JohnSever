import { z } from 'zod';
import {
  DEFAULT_HISTORY_PAGE,
  DEFAULT_HISTORY_PAGE_SIZE,
  DEFAULT_NOTIFICATIONS_LIMIT,
  MAX_HISTORY_PAGE_SIZE,
  MAX_NOTIFICATIONS_LIMIT,
} from './notifications-history.constants.js';

export const BookingHistoryQuerySchema = z.object({
  status: z.enum(['ALL', 'ACTIVE', 'COMPLETED']).default('ALL'),
  page: z.coerce
    .number()
    .int('หน้าต้องเป็นจำนวนเต็ม')
    .min(1, 'หน้าต้องมากกว่าหรือเท่ากับ 1')
    .default(DEFAULT_HISTORY_PAGE),
  pageSize: z.coerce
    .number()
    .int('จำนวนรายการต่อหน้าต้องเป็นจำนวนเต็ม')
    .min(1, 'จำนวนรายการต่อหน้าต้องมากกว่าหรือเท่ากับ 1')
    .max(
      MAX_HISTORY_PAGE_SIZE,
      `จำนวนรายการต่อหน้าต้องไม่เกิน ${MAX_HISTORY_PAGE_SIZE}`,
    )
    .default(DEFAULT_HISTORY_PAGE_SIZE),
});

export type BookingHistoryQueryInput = z.output<
  typeof BookingHistoryQuerySchema
>;

export const UpdateNotificationPreferencesSchema = z
  .object({
    notifyPreExpirySms: z.boolean().optional(),
    notifyOverstaySms: z.boolean().optional(),
    notifyReceiptEmail: z.boolean().optional(),
  })
  .strict();

export type UpdateNotificationPreferencesInput = z.output<
  typeof UpdateNotificationPreferencesSchema
>;

export const ListNotificationsQuerySchema = z.object({
  bookingId: z.string().trim().min(1).optional(),
  limit: z.coerce
    .number()
    .int('limit ต้องเป็นจำนวนเต็ม')
    .min(1, 'limit ต้องมากกว่าหรือเท่ากับ 1')
    .max(MAX_NOTIFICATIONS_LIMIT, `limit ต้องไม่เกิน ${MAX_NOTIFICATIONS_LIMIT}`)
    .default(DEFAULT_NOTIFICATIONS_LIMIT),
});

export type ListNotificationsQueryInput = z.output<
  typeof ListNotificationsQuerySchema
>;
