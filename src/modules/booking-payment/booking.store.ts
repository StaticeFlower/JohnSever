import type { UserId } from '../../common/types/branded.js';
import type { VehicleId } from '../vehicles/vehicles.types.js';
import type {
  BookingRecord,
  BookingStatus,
  LprSyncStatus,
  PaymentTransactionRecord,
} from './booking-payment.types.js';

export interface ListUserBookingsFilter {
  statuses?: readonly BookingStatus[];
}

export interface BookingStore {
  createBooking(booking: BookingRecord): Promise<BookingRecord>;
  findBookingById(bookingId: string): Promise<BookingRecord | null>;
  findBookingByIdForUser(
    userId: UserId,
    bookingId: string,
  ): Promise<BookingRecord | null>;
  findBookingByBackupTokenOrCode(
    tokenOrCode: string,
  ): Promise<BookingRecord | null>;
  listBookingsByUser(
    userId: UserId,
    filter?: ListUserBookingsFilter,
  ): Promise<BookingRecord[]>;
  listActiveBookingsByLot(lotId: string): Promise<BookingRecord[]>;
  hasActiveBookingForVehicle(
    vehicleId: VehicleId,
    userId: UserId,
  ): Promise<boolean>;
  updateBooking(
    bookingId: string,
    updater: (current: BookingRecord) => BookingRecord,
  ): Promise<BookingRecord | null>;
  updateBookingLprSyncStatus(
    bookingId: string,
    status: LprSyncStatus,
    syncedAt: Date | null,
    now: Date,
  ): Promise<BookingRecord | null>;

  createPayment(
    payment: PaymentTransactionRecord,
  ): Promise<PaymentTransactionRecord>;
  findPaymentById(paymentId: string): Promise<PaymentTransactionRecord | null>;
  findPaymentByProviderRef(
    providerRef: string,
  ): Promise<PaymentTransactionRecord | null>;
  listPaymentsByBookingId(bookingId: string): Promise<PaymentTransactionRecord[]>;
  updatePayment(
    paymentId: string,
    updater: (current: PaymentTransactionRecord) => PaymentTransactionRecord,
  ): Promise<PaymentTransactionRecord | null>;
}
