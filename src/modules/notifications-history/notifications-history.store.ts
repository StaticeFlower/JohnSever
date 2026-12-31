import type { UserId } from '../../common/types/branded.js';
import type {
  NotificationChannel,
  NotificationDeliveryStatus,
  NotificationEventType,
  NotificationLogRecord,
  ReceiptRecord,
} from './notifications-history.types.js';

export interface CreateNotificationLogInput {
  id: string;
  userId: UserId;
  bookingId: string;
  channel: NotificationChannel;
  eventType: NotificationEventType;
  recipient: string;
  payloadText: string;
  status: NotificationDeliveryStatus;
  sentAt: Date | null;
  createdAt: Date;
}

export interface UpsertReceiptInput {
  id: string;
  bookingId: string;
  userId: UserId;
  totalAmount: number;
  bookingFee: number;
  now: Date;
}

export interface NotificationsHistoryStore {
  hasNotificationLog(
    bookingId: string,
    channel: NotificationChannel,
    eventType: NotificationEventType,
    payloadText: string,
  ): Promise<boolean>;

  saveNotificationLog(
    input: CreateNotificationLogInput,
  ): Promise<{ created: boolean; record: NotificationLogRecord }>;

  listNotificationLogsByUser(
    userId: UserId,
    options?: { bookingId?: string; limit?: number },
  ): Promise<NotificationLogRecord[]>;

  listNotificationLogsByBooking(
    bookingId: string,
  ): Promise<NotificationLogRecord[]>;

  upsertReceipt(input: UpsertReceiptInput): Promise<ReceiptRecord>;

  findReceiptByBookingId(bookingId: string): Promise<ReceiptRecord | null>;

  listReceiptsByUser(userId: UserId): Promise<ReceiptRecord[]>;
}
