import { randomUUID } from 'node:crypto';
import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import { ApiError } from '../../common/errors/api-error.js';
import type { UserId } from '../../common/types/branded.js';
import {
  ACTIVE_BOOKING_STATUSES,
  BOOKING_STORE,
  PAID_BOOKING_STATUSES,
} from '../booking-payment/booking-payment.constants.js';
import type {
  BookingPackageType,
  BookingRecord,
  BookingStatus,
  PaymentTransactionRecord,
} from '../booking-payment/booking-payment.types.js';
import type { BookingStore } from '../booking-payment/booking.store.js';
import {
  BENCHMARK_BOOKING_FEE_THB,
  NOTIFICATIONS_CLOCK,
  NOTIFICATIONS_HISTORY_STORE,
  PAYMENT_METHOD_PROMPTPAY,
  type NotificationsClock,
} from './notifications-history.constants.js';
import type { BookingHistoryQueryInput } from './notifications-history.schemas.js';
import type { NotificationsHistoryStore } from './notifications-history.store.js';
import type {
  BookingHistoryItemDto,
  PaginatedResponse,
  ParkingSummaryDto,
  ReceiptDto,
  ReceiptLineItemDto,
} from './notifications-history.types.js';

const PAID_STATUS_SET = new Set<BookingStatus>(PAID_BOOKING_STATUSES);

function computeBookingTotalAmount(booking: BookingRecord): number {
  return (
    booking.baseAmount +
    booking.bookingFee +
    booking.extendedAmount +
    booking.overstayAmount
  );
}

function computeBookedHours(booking: BookingRecord): number {
  const diffHours =
    (booking.endTime.getTime() - booking.startTime.getTime()) /
    (60 * 60 * 1000);
  if (Number.isFinite(diffHours) && diffHours > 0) {
    return Math.max(booking.durationHours, Math.round(diffHours * 100) / 100);
  }
  return booking.durationHours;
}

function formatPackageLabel(
  packageType: BookingPackageType,
  durationHours: number,
): string {
  switch (packageType) {
    case 'HOURS_2':
      return 'ค่าจอดรถแพ็กเกจ 2 ชม. (ฟรีค่าจอง)';
    case 'HOURS_3':
      return 'ค่าจอดรถแพ็กเกจ 3 ชม. (ฟรีค่าจอง)';
    case 'DAY_PASS':
      return 'ค่าจอดรถแพ็กเกจเหมาวัน (ฟรีค่าจอง)';
    default:
      return `ค่าจอดรถ (${durationHours} ชม.)`;
  }
}

function buildReceiptLineItems(
  booking: BookingRecord,
  payments: PaymentTransactionRecord[],
): ReceiptLineItemDto[] {
  const paidPayments = payments
    .filter((payment) => payment.status === 'PAID')
    .sort((a, b) => {
      const aTime = (a.paidAt ?? a.createdAt).getTime();
      const bTime = (b.paidAt ?? b.createdAt).getTime();
      return aTime - bTime;
    });

  if (paidPayments.length > 0) {
    return paidPayments.map((payment) => {
      let label: string;
      if (payment.type === 'INITIAL') {
        label = formatPackageLabel(booking.packageType, booking.durationHours);
      } else if (payment.type === 'EXTEND') {
        const hrs = payment.additionalHours ?? 1;
        label = `ต่อเวลาจอด (+${hrs} ชม.)`;
      } else {
        label = 'ค่าจอดเกินเวลา (Overstay)';
      }

      return {
        type: payment.type,
        label,
        amount: payment.amount,
        paidAt: payment.paidAt ? payment.paidAt.toISOString() : null,
        providerRef: payment.providerRef,
      };
    });
  }

  // Fallback for bookings seeded directly in store without separate payment rows
  const fallback: ReceiptLineItemDto[] = [
    {
      type: 'INITIAL',
      label: formatPackageLabel(booking.packageType, booking.durationHours),
      amount: booking.baseAmount,
      paidAt: booking.createdAt.toISOString(),
      providerRef: null,
    },
  ];

  if (booking.extendedAmount > 0) {
    fallback.push({
      type: 'EXTEND',
      label: 'ต่อเวลาจอดเพิ่มเติม',
      amount: booking.extendedAmount,
      paidAt: booking.updatedAt.toISOString(),
      providerRef: null,
    });
  }

  if (booking.overstayAmount > 0) {
    fallback.push({
      type: 'OVERSTAY',
      label: 'ค่าจอดเกินเวลา (Overstay)',
      amount: booking.overstayAmount,
      paidAt: booking.updatedAt.toISOString(),
      providerRef: null,
    });
  }

  return fallback;
}

@Injectable()
export class HistoryReceiptService {
  constructor(
    @Inject(BOOKING_STORE)
    private readonly bookingStore: BookingStore,
    @Inject(NOTIFICATIONS_HISTORY_STORE)
    private readonly store: NotificationsHistoryStore,
    @Inject(NOTIFICATIONS_CLOCK)
    private readonly clock: NotificationsClock,
  ) {}

  async listBookingHistory(
    userId: UserId,
    query: BookingHistoryQueryInput,
  ): Promise<PaginatedResponse<BookingHistoryItemDto>> {
    const statuses: readonly BookingStatus[] | undefined =
      query.status === 'ACTIVE'
        ? ACTIVE_BOOKING_STATUSES
        : query.status === 'COMPLETED'
          ? ['COMPLETED']
          : undefined;

    const filteredBookings = await this.bookingStore.listBookingsByUser(
      userId,
      statuses ? { statuses } : undefined,
    );

    const sortedBookings = [...filteredBookings].sort((a, b) => {
      const createdDiff = b.createdAt.getTime() - a.createdAt.getTime();
      if (createdDiff !== 0) {
        return createdDiff;
      }
      return b.startTime.getTime() - a.startTime.getTime();
    });

    const totalItems = sortedBookings.length;
    const totalPages =
      totalItems === 0 ? 0 : Math.ceil(totalItems / query.pageSize);
    const offset = (query.page - 1) * query.pageSize;
    const pageItems = sortedBookings.slice(offset, offset + query.pageSize);

    const userReceipts = await this.store.listReceiptsByUser(userId);
    const receiptByBookingId = new Map(
      userReceipts.map((receipt) => [receipt.bookingId, receipt]),
    );

    const data: BookingHistoryItemDto[] = pageItems.map((booking) => {
      const receipt = receiptByBookingId.get(booking.id);
      const isPaid = PAID_STATUS_SET.has(booking.status);
      return {
        id: booking.id,
        bookingCode: booking.bookingCode,
        lotId: booking.lotId,
        lotName: booking.lotName,
        areaName: booking.lotAreaName,
        lotAreaName: booking.lotAreaName,
        zoneLabel: booking.zoneLabel,
        vehicleId: booking.vehicleId,
        plateSnapshot: booking.plateSnapshot,
        plateNumber: booking.plateSnapshot,
        plateCompact: booking.plateCompact,
        province: booking.province,
        packageType: booking.packageType,
        startTime: booking.startTime.toISOString(),
        endTime: booking.endTime.toISOString(),
        enteredAt: booking.enteredAt ? booking.enteredAt.toISOString() : null,
        exitedAt: booking.exitedAt ? booking.exitedAt.toISOString() : null,
        baseAmount: booking.baseAmount,
        bookingFee: booking.bookingFee,
        extendedAmount: booking.extendedAmount,
        overstayAmount: booking.overstayAmount,
        totalAmount: computeBookingTotalAmount(booking),
        durationHours: computeBookedHours(booking),
        status: booking.status,
        hasReceipt: Boolean(receipt) || isPaid,
        receiptNumber: receipt?.receiptNumber ?? null,
        createdAt: booking.createdAt.toISOString(),
      };
    });

    return {
      data,
      pagination: {
        page: query.page,
        pageSize: query.pageSize,
        totalItems,
        totalPages,
      },
    };
  }

  async getParkingSummary(userId: UserId): Promise<ParkingSummaryDto> {
    const paidBookings = await this.bookingStore.listBookingsByUser(userId, {
      statuses: PAID_BOOKING_STATUSES,
    });

    const totalBookings = paidBookings.length;
    const totalHoursRaw = paidBookings.reduce(
      (sum, booking) => sum + computeBookedHours(booking),
      0,
    );
    const totalHoursParked = Math.round(totalHoursRaw * 100) / 100;
    const estimatedFeeSavedThb = totalBookings * BENCHMARK_BOOKING_FEE_THB;

    return {
      totalBookings,
      estimatedFeeSavedThb,
      totalHoursParked,
      benchmarkBookingFeeThb: BENCHMARK_BOOKING_FEE_THB,
    };
  }

  async getReceipt(userId: UserId, bookingId: string): Promise<ReceiptDto> {
    const booking = await this.bookingStore.findBookingByIdForUser(
      userId,
      bookingId,
    );
    if (!booking) {
      throw new ApiError(
        HttpStatus.NOT_FOUND,
        'BOOKING_NOT_FOUND',
        'ไม่พบรายการจองหรือใบเสร็จรับเงิน',
      );
    }

    const payments = await this.bookingStore.listPaymentsByBookingId(booking.id);
    const hasPaidPayment = payments.some((payment) => payment.status === 'PAID');
    const existingReceipt = await this.store.findReceiptByBookingId(booking.id);

    if (
      !existingReceipt &&
      !PAID_STATUS_SET.has(booking.status) &&
      !hasPaidPayment
    ) {
      throw new ApiError(
        HttpStatus.NOT_FOUND,
        'RECEIPT_NOT_FOUND',
        'ยังไม่มีใบเสร็จรับเงินสำหรับการจองนี้ เนื่องจากยังไม่ได้ชำระเงิน',
      );
    }

    const totalAmount = computeBookingTotalAmount(booking);
    const now = new Date(this.clock());

    const receipt =
      existingReceipt &&
      existingReceipt.totalAmount === totalAmount &&
      existingReceipt.bookingFee === booking.bookingFee
        ? existingReceipt
        : await this.store.upsertReceipt({
            id: existingReceipt?.id ?? randomUUID(),
            bookingId: booking.id,
            userId: booking.userId,
            totalAmount,
            bookingFee: booking.bookingFee,
            now,
          });

    const lineItems = buildReceiptLineItems(booking, payments);

    return {
      id: receipt.id,
      receiptNumber: receipt.receiptNumber,
      bookingId: booking.id,
      bookingCode: booking.bookingCode,
      lotId: booking.lotId,
      lotName: booking.lotName,
      areaName: booking.lotAreaName,
      zoneLabel: booking.zoneLabel,
      plateNumber: booking.plateSnapshot,
      province: booking.province,
      startTime: booking.startTime.toISOString(),
      endTime: booking.endTime.toISOString(),
      lineItems,
      bookingFee: receipt.bookingFee,
      totalAmount: receipt.totalAmount,
      paymentMethod: PAYMENT_METHOD_PROMPTPAY,
      issuedAt: receipt.issuedAt.toISOString(),
      updatedAt: receipt.updatedAt.toISOString(),
    };
  }
}
