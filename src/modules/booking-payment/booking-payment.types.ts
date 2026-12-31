import type { Brand, UserId } from '../../common/types/branded.js';
import type { VehicleId } from '../vehicles/vehicles.types.js';

export type BookingId = Brand<string, 'BookingId'>;
export type PaymentId = Brand<string, 'PaymentId'>;

export function asBookingId(value: string): BookingId {
  return value as BookingId;
}

export function asPaymentId(value: string): PaymentId {
  return value as PaymentId;
}

export type BookingStatus =
  | 'HOLD'
  | 'PAID'
  | 'ACTIVE_IN_LOT'
  | 'OVERSTAY'
  | 'COMPLETED'
  | 'EXPIRED'
  | 'CANCELLED';

export type BookingPackageType = 'HOURS_2' | 'HOURS_3' | 'DAY_PASS';

export type PaymentType = 'INITIAL' | 'EXTEND' | 'OVERSTAY';

export type PaymentStatus = 'PENDING' | 'PAID' | 'EXPIRED';

export type LprSyncStatus = 'PENDING' | 'QUEUED' | 'SYNCED' | 'FAILED';

export interface BookingRecord {
  id: BookingId;
  bookingCode: string;
  userId: UserId;
  lotId: string;
  lotName: string;
  lotAreaName: string;
  lotLat: number;
  lotLng: number;
  lotHourlyRate: number;
  vehicleId: VehicleId;
  plateSnapshot: string;
  plateCompact: string;
  province: string;
  zoneLabel: string;
  packageType: BookingPackageType;
  durationHours: number;
  startTime: Date;
  endTime: Date;
  graceUntil: Date;
  holdExpiresAt: Date;
  enteredAt: Date | null;
  exitedAt: Date | null;
  baseAmount: number;
  bookingFee: number;
  extendedAmount: number;
  overstayAmount: number;
  status: BookingStatus;
  backupQrToken: string;
  backupCode: string;
  lprSyncStatus: LprSyncStatus;
  syncedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface PaymentTransactionRecord {
  id: PaymentId;
  bookingId: BookingId;
  userId: UserId;
  type: PaymentType;
  amount: number;
  additionalHours: number | null;
  providerRef: string;
  qrPayload: string;
  expiresAt: Date;
  status: PaymentStatus;
  paidAt: Date | null;
  createdAt: Date;
}

export interface PaymentTransactionDto {
  id: PaymentId;
  bookingId: BookingId;
  type: PaymentType;
  amount: number;
  providerRef: string;
  qrPayload: string;
  expiresAt: string;
  status: PaymentStatus;
  paidAt: string | null;
  createdAt: string;
}

export interface PaymentStatusDto {
  id: PaymentId;
  bookingId: BookingId;
  type: PaymentType;
  status: PaymentStatus;
  amount: number;
  paidAt: string | null;
  expiresAt: string;
}

export interface OverstayEstimateDto {
  overstayHours: number;
  amount: number;
  unpaidAmount: number;
  exitGraceEndsAt: string;
}

export interface BookingDto {
  id: BookingId;
  bookingCode: string;
  userId: UserId;
  lotId: string;
  lotName: string;
  lotAreaName: string;
  lotLat: number;
  lotLng: number;
  lotHourlyRate: number;
  vehicleId: VehicleId;
  plateSnapshot: string;
  plateCompact: string;
  province: string;
  zoneLabel: string;
  packageType: BookingPackageType;
  durationHours: number;
  startTime: string;
  endTime: string;
  graceUntil: string;
  holdExpiresAt: string;
  enteredAt: string | null;
  exitedAt: string | null;
  baseAmount: number;
  bookingFee: number;
  extendedAmount: number;
  overstayAmount: number;
  totalAmount: number;
  status: BookingStatus;
  backupQrToken: string;
  backupCode: string;
  lprSyncStatus: LprSyncStatus;
  syncedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface BookingPassDto extends BookingDto {
  journeyStep: 0 | 1 | 2 | 3;
  canSwitchVehicle: boolean;
  canExtend: boolean;
  exitBufferMins: number;
  latestPayment: PaymentTransactionDto | null;
  payments: PaymentTransactionDto[];
  overstayEstimate: OverstayEstimateDto | null;
}

export interface CreateBookingResponseDto {
  booking: BookingDto;
  payment: PaymentTransactionDto;
}

export interface CreateExtensionResponseDto {
  payment: PaymentTransactionDto;
  proposedEndTime: string;
}

export interface CreateOverstayPaymentResponseDto {
  overstayHours: number;
  amount: number;
  payment: PaymentTransactionDto;
}

export interface BookingPaidEvent {
  type: 'booking.paid';
  booking: BookingRecord;
  payment: PaymentTransactionRecord;
  occurredAt: Date;
}

export interface BookingExtendedEvent {
  type: 'booking.extended';
  booking: BookingRecord;
  payment: PaymentTransactionRecord;
  additionalHours: number;
  previousEndTime: Date;
  newEndTime: Date;
  occurredAt: Date;
}

export interface BookingOverstayDetectedEvent {
  type: 'booking.overstay_detected';
  booking: BookingRecord;
  overstayHours: number;
  overstayAmount: number;
  occurredAt: Date;
}

export interface BookingOverstayPaidEvent {
  type: 'booking.overstay_paid';
  booking: BookingRecord;
  payment: PaymentTransactionRecord;
  overstayHours: number;
  newEndTime: Date;
  occurredAt: Date;
}

export interface BookingVehicleSwitchedEvent {
  type: 'booking.vehicle_switched';
  booking: BookingRecord;
  previousVehicleId: VehicleId;
  previousPlateSnapshot: string;
  previousPlateCompact: string;
  previousProvince: string;
  newVehicleId: VehicleId;
  newPlateSnapshot: string;
  newPlateCompact: string;
  newProvince: string;
  occurredAt: Date;
}

export interface BookingCompletedEvent {
  type: 'booking.completed';
  booking: BookingRecord;
  occurredAt: Date;
}

export interface BookingExpiredEvent {
  type: 'booking.expired';
  booking: BookingRecord;
  reason: 'HOLD_TIMEOUT' | 'GRACE_EXPIRED';
  occurredAt: Date;
}

export type BookingDomainEvent =
  | BookingPaidEvent
  | BookingExtendedEvent
  | BookingOverstayDetectedEvent
  | BookingOverstayPaidEvent
  | BookingVehicleSwitchedEvent
  | BookingCompletedEvent
  | BookingExpiredEvent;
