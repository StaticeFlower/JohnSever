import { randomInt, randomUUID } from 'node:crypto';
import type { BookableLotInfo } from '../discovery/discovery.types.js';
import {
  DAY_PASS_DURATION_HOURS,
  EXIT_GRACE_BUFFER_MINS,
  EXIT_GRACE_BUFFER_MS,
  VEHICLE_SWITCH_CUTOFF_MS,
} from './booking-payment.constants.js';
import type {
  BookingDto,
  BookingPackageType,
  BookingPassDto,
  BookingRecord,
  OverstayEstimateDto,
  PaymentStatusDto,
  PaymentTransactionDto,
  PaymentTransactionRecord,
} from './booking-payment.types.js';

export interface PackagePricingResult {
  durationHours: number;
  baseAmount: number;
  bookingFee: number;
}

export function calculatePackagePricing(
  lot: Pick<
    BookableLotInfo,
    'hourlyRate' | 'minBookHours' | 'dayPassRate' | 'freeBookingFee'
  >,
  packageType: BookingPackageType,
): PackagePricingResult | null {
  switch (packageType) {
    case 'HOURS_2': {
      const durationHours = Math.max(2, lot.minBookHours);
      return {
        durationHours,
        baseAmount: durationHours * lot.hourlyRate,
        bookingFee: 0,
      };
    }
    case 'HOURS_3': {
      const durationHours = 3;
      return {
        durationHours,
        baseAmount: durationHours * lot.hourlyRate,
        bookingFee: 0,
      };
    }
    case 'DAY_PASS': {
      if (lot.dayPassRate === null) {
        return null;
      }
      return {
        durationHours: DAY_PASS_DURATION_HOURS,
        baseAmount: lot.dayPassRate,
        bookingFee: 0,
      };
    }
  }
}

export function calculateOverstayAt(
  booking: Pick<BookingRecord, 'endTime' | 'lotHourlyRate' | 'status'>,
  nowMs: number,
): OverstayEstimateDto {
  const exitGraceEndsAtMs = booking.endTime.getTime() + EXIT_GRACE_BUFFER_MS;
  const elapsedPastGraceMs = nowMs - exitGraceEndsAtMs;
  const computedHours =
    elapsedPastGraceMs > 0
      ? Math.ceil(elapsedPastGraceMs / (60 * 60 * 1000))
      : 0;

  const overstayHours =
    booking.status === 'OVERSTAY' ? Math.max(1, computedHours) : computedHours;
  const amount = overstayHours * booking.lotHourlyRate;

  return {
    overstayHours,
    amount,
    unpaidAmount: amount,
    exitGraceEndsAt: new Date(exitGraceEndsAtMs).toISOString(),
  };
}

export function generateBookingCode(nowMs: number): {
  bookingCode: string;
  suffix3: string;
} {
  // Format year/month in Asia/Bangkok (UTC+7)
  const bkkDate = new Date(nowMs + 7 * 60 * 60 * 1000);
  const yy = String(bkkDate.getUTCFullYear()).slice(-2);
  const mm = String(bkkDate.getUTCMonth() + 1).padStart(2, '0');
  const suffix3 = String(randomInt(100, 1000));
  return {
    bookingCode: `JH-${yy}${mm}-${suffix3}`,
    suffix3,
  };
}

export function generateBackupCredentials(
  suffix3: string,
  plateCompact: string,
): { backupCode: string; backupQrToken: string } {
  const digitMatches = plateCompact.match(/\d+/g);
  const plateDigits = digitMatches ? digitMatches.join('') : '';
  const tail4 =
    plateDigits.length >= 4
      ? plateDigits.slice(-4)
      : plateDigits.padStart(4, String(randomInt(0, 10)));
  const randomNonce = randomUUID().replace(/-/g, '').slice(0, 12).toUpperCase();
  return {
    backupCode: `${suffix3}-${tail4}`,
    backupQrToken: `JHBK-${suffix3}-${tail4}-${randomNonce}`,
  };
}

export function canSwitchBookingVehicle(
  booking: Pick<BookingRecord, 'status' | 'startTime'>,
  nowMs: number,
): boolean {
  return (
    booking.status === 'PAID' &&
    nowMs <= booking.startTime.getTime() - VEHICLE_SWITCH_CUTOFF_MS
  );
}

export function canExtendBooking(
  booking: Pick<BookingRecord, 'status'>,
): boolean {
  return booking.status === 'PAID' || booking.status === 'ACTIVE_IN_LOT';
}

export function computeJourneyStep(
  status: BookingRecord['status'],
): 0 | 1 | 2 | 3 {
  switch (status) {
    case 'PAID':
      return 1;
    case 'ACTIVE_IN_LOT':
    case 'OVERSTAY':
      return 2;
    case 'COMPLETED':
      return 3;
    default:
      return 0;
  }
}

export function toPaymentTransactionDto(
  payment: PaymentTransactionRecord,
): PaymentTransactionDto {
  return {
    id: payment.id,
    bookingId: payment.bookingId,
    type: payment.type,
    amount: payment.amount,
    providerRef: payment.providerRef,
    qrPayload: payment.qrPayload,
    expiresAt: payment.expiresAt.toISOString(),
    status: payment.status,
    paidAt: payment.paidAt ? payment.paidAt.toISOString() : null,
    createdAt: payment.createdAt.toISOString(),
  };
}

export function toPaymentStatusDto(
  payment: PaymentTransactionRecord,
): PaymentStatusDto {
  return {
    id: payment.id,
    bookingId: payment.bookingId,
    type: payment.type,
    status: payment.status,
    amount: payment.amount,
    paidAt: payment.paidAt ? payment.paidAt.toISOString() : null,
    expiresAt: payment.expiresAt.toISOString(),
  };
}

export function toBookingDto(booking: BookingRecord): BookingDto {
  return {
    id: booking.id,
    bookingCode: booking.bookingCode,
    userId: booking.userId,
    lotId: booking.lotId,
    lotName: booking.lotName,
    lotAreaName: booking.lotAreaName,
    lotLat: booking.lotLat,
    lotLng: booking.lotLng,
    lotHourlyRate: booking.lotHourlyRate,
    vehicleId: booking.vehicleId,
    plateSnapshot: booking.plateSnapshot,
    plateCompact: booking.plateCompact,
    province: booking.province,
    zoneLabel: booking.zoneLabel,
    packageType: booking.packageType,
    durationHours: booking.durationHours,
    startTime: booking.startTime.toISOString(),
    endTime: booking.endTime.toISOString(),
    graceUntil: booking.graceUntil.toISOString(),
    holdExpiresAt: booking.holdExpiresAt.toISOString(),
    enteredAt: booking.enteredAt ? booking.enteredAt.toISOString() : null,
    exitedAt: booking.exitedAt ? booking.exitedAt.toISOString() : null,
    baseAmount: booking.baseAmount,
    bookingFee: booking.bookingFee,
    extendedAmount: booking.extendedAmount,
    overstayAmount: booking.overstayAmount,
    totalAmount:
      booking.baseAmount + booking.extendedAmount + booking.overstayAmount,
    status: booking.status,
    backupQrToken: booking.backupQrToken,
    backupCode: booking.backupCode,
    lprSyncStatus: booking.lprSyncStatus,
    syncedAt: booking.syncedAt ? booking.syncedAt.toISOString() : null,
    createdAt: booking.createdAt.toISOString(),
    updatedAt: booking.updatedAt.toISOString(),
  };
}

export function toBookingPassDto(
  booking: BookingRecord,
  payments: PaymentTransactionRecord[],
  nowMs: number,
): BookingPassDto {
  const paymentDtos = payments.map(toPaymentTransactionDto);
  const latestPayment =
    paymentDtos.length > 0 ? paymentDtos[paymentDtos.length - 1] : null;
  const estimate =
    booking.status === 'ACTIVE_IN_LOT' || booking.status === 'OVERSTAY'
      ? calculateOverstayAt(booking, nowMs)
      : null;

  return {
    ...toBookingDto(booking),
    journeyStep: computeJourneyStep(booking.status),
    canSwitchVehicle: canSwitchBookingVehicle(booking, nowMs),
    canExtend: canExtendBooking(booking),
    exitBufferMins: EXIT_GRACE_BUFFER_MINS,
    latestPayment,
    payments: paymentDtos,
    overstayEstimate:
      estimate && estimate.overstayHours > 0 ? estimate : null,
  };
}
