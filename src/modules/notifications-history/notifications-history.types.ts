import type { UserId } from '../../common/types/branded.js';
import type {
  BookingPackageType,
  BookingStatus,
  PaymentType,
} from '../booking-payment/booking-payment.types.js';
import type {
  PaginatedResponse,
  PaginationMeta,
} from '../discovery/discovery.types.js';

export type { PaginatedResponse, PaginationMeta };

export type NotificationChannel = 'SMS' | 'WEB' | 'EMAIL';

export type NotificationEventType =
  | 'PRE_EXPIRY_15M'
  | 'OVERSTAY_ALERT'
  | 'PAYMENT_RECEIPT';

export type NotificationDeliveryStatus = 'SENT' | 'SKIPPED_BY_PREF' | 'FAILED';

export type BookingHistoryStatusFilter = 'ALL' | 'ACTIVE' | 'COMPLETED';

export type BookingHistoryBookingStatus = BookingStatus;

export type ReceiptLineItemType = PaymentType;

export interface NotificationLogRecord {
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

export interface NotificationLogItemDto {
  id: string;
  bookingId: string;
  channel: NotificationChannel;
  eventType: NotificationEventType;
  recipient: string;
  payloadText: string;
  status: NotificationDeliveryStatus;
  sentAt: string | null;
  createdAt: string;
}

export interface NotificationLogListResponse {
  data: NotificationLogItemDto[];
}

export interface NotificationPreferencesDto {
  notifyPreExpirySms: boolean;
  notifyOverstaySms: boolean;
  notifyReceiptEmail: boolean;
}

export interface ReceiptRecord {
  id: string;
  receiptNumber: string;
  bookingId: string;
  userId: UserId;
  totalAmount: number;
  bookingFee: number;
  issuedAt: Date;
  updatedAt: Date;
}

export interface ReceiptLineItemDto {
  type: ReceiptLineItemType;
  label: string;
  amount: number;
  paidAt: string | null;
  providerRef: string | null;
}

export interface ReceiptDto {
  id: string;
  receiptNumber: string;
  bookingId: string;
  bookingCode: string;
  lotId: string;
  lotName: string;
  areaName: string;
  zoneLabel: string;
  plateNumber: string;
  province: string;
  startTime: string;
  endTime: string;
  lineItems: ReceiptLineItemDto[];
  bookingFee: number;
  totalAmount: number;
  paymentMethod: string;
  issuedAt: string;
  updatedAt: string;
}

export interface BookingHistoryItemDto {
  id: string;
  bookingCode: string;
  lotId: string;
  lotName: string;
  areaName: string;
  lotAreaName: string;
  zoneLabel: string;
  vehicleId: string;
  plateSnapshot: string;
  plateNumber: string;
  plateCompact: string;
  province: string;
  packageType: BookingPackageType;
  startTime: string;
  endTime: string;
  enteredAt: string | null;
  exitedAt: string | null;
  baseAmount: number;
  bookingFee: number;
  extendedAmount: number;
  overstayAmount: number;
  totalAmount: number;
  durationHours: number;
  status: BookingStatus;
  hasReceipt: boolean;
  receiptNumber: string | null;
  createdAt: string;
}

export interface ParkingSummaryDto {
  totalBookings: number;
  estimatedFeeSavedThb: number;
  totalHoursParked: number;
  benchmarkBookingFeeThb: number;
}
