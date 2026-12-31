import { Injectable } from '@nestjs/common';
import type { UserId } from '../../common/types/branded.js';
import type { VehicleId } from '../vehicles/vehicles.types.js';
import { ACTIVE_BOOKING_STATUSES } from './booking-payment.constants.js';
import type {
  BookingRecord,
  BookingStatus,
  LprSyncStatus,
  PaymentTransactionRecord,
} from './booking-payment.types.js';
import type { BookingStore, ListUserBookingsFilter } from './booking.store.js';

const ACTIVE_STATUS_SET: ReadonlySet<BookingStatus> = new Set(
  ACTIVE_BOOKING_STATUSES,
);

const LPR_ACTIVE_STATUS_SET: ReadonlySet<BookingStatus> = new Set([
  'PAID',
  'ACTIVE_IN_LOT',
  'OVERSTAY',
]);

function cloneBooking(record: BookingRecord): BookingRecord {
  return {
    ...record,
    startTime: new Date(record.startTime.getTime()),
    endTime: new Date(record.endTime.getTime()),
    graceUntil: new Date(record.graceUntil.getTime()),
    holdExpiresAt: new Date(record.holdExpiresAt.getTime()),
    enteredAt: record.enteredAt ? new Date(record.enteredAt.getTime()) : null,
    exitedAt: record.exitedAt ? new Date(record.exitedAt.getTime()) : null,
    syncedAt: record.syncedAt ? new Date(record.syncedAt.getTime()) : null,
    createdAt: new Date(record.createdAt.getTime()),
    updatedAt: new Date(record.updatedAt.getTime()),
  };
}

function clonePayment(record: PaymentTransactionRecord): PaymentTransactionRecord {
  return {
    ...record,
    expiresAt: new Date(record.expiresAt.getTime()),
    paidAt: record.paidAt ? new Date(record.paidAt.getTime()) : null,
    createdAt: new Date(record.createdAt.getTime()),
  };
}

@Injectable()
export class InMemoryBookingStore implements BookingStore {
  private readonly bookingsById = new Map<string, BookingRecord>();
  private readonly paymentsById = new Map<string, PaymentTransactionRecord>();
  private readonly paymentIdByProviderRef = new Map<string, string>();

  async createBooking(booking: BookingRecord): Promise<BookingRecord> {
    const stored = cloneBooking(booking);
    this.bookingsById.set(stored.id, stored);
    return cloneBooking(stored);
  }

  async findBookingById(bookingId: string): Promise<BookingRecord | null> {
    const record = this.bookingsById.get(bookingId);
    return record ? cloneBooking(record) : null;
  }

  async findBookingByIdForUser(
    userId: UserId,
    bookingId: string,
  ): Promise<BookingRecord | null> {
    const record = this.bookingsById.get(bookingId);
    if (!record || record.userId !== userId) {
      return null;
    }
    return cloneBooking(record);
  }

  async findBookingByBackupTokenOrCode(
    tokenOrCode: string,
  ): Promise<BookingRecord | null> {
    const normalized = tokenOrCode.trim().toUpperCase();
    for (const booking of this.bookingsById.values()) {
      if (
        booking.backupQrToken.toUpperCase() === normalized ||
        booking.backupCode.toUpperCase() === normalized
      ) {
        return cloneBooking(booking);
      }
    }
    return null;
  }

  async listBookingsByUser(
    userId: UserId,
    filter?: ListUserBookingsFilter,
  ): Promise<BookingRecord[]> {
    const statusSet = filter?.statuses ? new Set(filter.statuses) : null;
    const matched: BookingRecord[] = [];
    for (const booking of this.bookingsById.values()) {
      if (booking.userId !== userId) {
        continue;
      }
      if (statusSet && !statusSet.has(booking.status)) {
        continue;
      }
      matched.push(cloneBooking(booking));
    }
    matched.sort((a, b) => {
      const diff = b.createdAt.getTime() - a.createdAt.getTime();
      return diff !== 0 ? diff : b.id.localeCompare(a.id);
    });
    return matched;
  }

  async listActiveBookingsByLot(lotId: string): Promise<BookingRecord[]> {
    const matched: BookingRecord[] = [];
    for (const booking of this.bookingsById.values()) {
      if (booking.lotId === lotId && LPR_ACTIVE_STATUS_SET.has(booking.status)) {
        matched.push(cloneBooking(booking));
      }
    }
    matched.sort((a, b) => a.startTime.getTime() - b.startTime.getTime());
    return matched;
  }

  async hasActiveBookingForVehicle(
    vehicleId: VehicleId,
    userId: UserId,
  ): Promise<boolean> {
    for (const booking of this.bookingsById.values()) {
      if (
        booking.userId === userId &&
        booking.vehicleId === vehicleId &&
        ACTIVE_STATUS_SET.has(booking.status)
      ) {
        return true;
      }
    }
    return false;
  }

  async updateBooking(
    bookingId: string,
    updater: (current: BookingRecord) => BookingRecord,
  ): Promise<BookingRecord | null> {
    const current = this.bookingsById.get(bookingId);
    if (!current) {
      return null;
    }
    const next = cloneBooking(updater(cloneBooking(current)));
    this.bookingsById.set(bookingId, next);
    return cloneBooking(next);
  }

  async updateBookingLprSyncStatus(
    bookingId: string,
    status: LprSyncStatus,
    syncedAt: Date | null,
    now: Date,
  ): Promise<BookingRecord | null> {
    return this.updateBooking(bookingId, (current) => ({
      ...current,
      lprSyncStatus: status,
      syncedAt: syncedAt ? new Date(syncedAt.getTime()) : current.syncedAt,
      updatedAt: new Date(now.getTime()),
    }));
  }

  async createPayment(
    payment: PaymentTransactionRecord,
  ): Promise<PaymentTransactionRecord> {
    const stored = clonePayment(payment);
    this.paymentsById.set(stored.id, stored);
    this.paymentIdByProviderRef.set(stored.providerRef, stored.id);
    return clonePayment(stored);
  }

  async findPaymentById(
    paymentId: string,
  ): Promise<PaymentTransactionRecord | null> {
    const record = this.paymentsById.get(paymentId);
    return record ? clonePayment(record) : null;
  }

  async findPaymentByProviderRef(
    providerRef: string,
  ): Promise<PaymentTransactionRecord | null> {
    const paymentId = this.paymentIdByProviderRef.get(providerRef);
    if (!paymentId) {
      return null;
    }
    return this.findPaymentById(paymentId);
  }

  async listPaymentsByBookingId(
    bookingId: string,
  ): Promise<PaymentTransactionRecord[]> {
    const matched: PaymentTransactionRecord[] = [];
    for (const payment of this.paymentsById.values()) {
      if (payment.bookingId === bookingId) {
        matched.push(clonePayment(payment));
      }
    }
    matched.sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
    return matched;
  }

  async updatePayment(
    paymentId: string,
    updater: (current: PaymentTransactionRecord) => PaymentTransactionRecord,
  ): Promise<PaymentTransactionRecord | null> {
    const current = this.paymentsById.get(paymentId);
    if (!current) {
      return null;
    }
    const next = clonePayment(updater(clonePayment(current)));
    this.paymentsById.set(paymentId, next);
    return clonePayment(next);
  }

  clear(): void {
    this.bookingsById.clear();
    this.paymentsById.clear();
    this.paymentIdByProviderRef.clear();
  }
}
