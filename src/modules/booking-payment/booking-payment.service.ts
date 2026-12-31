import { randomUUID } from 'node:crypto';
import {
  HttpStatus,
  Inject,
  Injectable,
  Logger,
  type OnModuleDestroy,
} from '@nestjs/common';
import { ApiError } from '../../common/errors/api-error.js';
import { parseWithZod } from '../../common/pipes/zod-validation.pipe.js';
import type { UserId } from '../../common/types/branded.js';
import { DiscoveryService } from '../discovery/discovery.service.js';
import { SlotAvailabilityService } from '../discovery/slot-availability.service.js';
import { VehiclesReader } from '../vehicles/vehicles.reader.js';
import { asVehicleId } from '../vehicles/vehicles.types.js';
import { BookingEventsService } from './booking-events.service.js';
import {
  BOOKING_CLOCK,
  BOOKING_HOLD_TTL_MS_TOKEN,
  BOOKING_STORE,
  EXIT_GRACE_BUFFER_MS,
  PROMPTPAY_PROVIDER,
  type BookingClock,
} from './booking-payment.constants.js';
import {
  PromptPayWebhookSchema,
  type CreateBookingInput,
  type CreateExtensionInput,
  type PromptPayWebhookPayload,
  type SwitchBookingVehicleInput,
} from './booking-payment.schemas.js';
import {
  asBookingId,
  asPaymentId,
  type BookingPassDto,
  type BookingRecord,
  type CreateBookingResponseDto,
  type CreateExtensionResponseDto,
  type CreateOverstayPaymentResponseDto,
  type PaymentStatusDto,
  type PaymentTransactionRecord,
} from './booking-payment.types.js';
import {
  calculateOverstayAt,
  calculatePackagePricing,
  canExtendBooking,
  canSwitchBookingVehicle,
  generateBackupCredentials,
  generateBookingCode,
  toBookingDto,
  toBookingPassDto,
  toPaymentStatusDto,
  toPaymentTransactionDto,
} from './booking-payment.utils.js';
import type { BookingStore } from './booking.store.js';
import { IdempotencyService } from './idempotency.service.js';
import type { PromptPayProvider } from './providers/promptpay.provider.js';

@Injectable()
export class BookingPaymentService implements OnModuleDestroy {
  private readonly logger = new Logger(BookingPaymentService.name);
  private readonly holdTimers = new Map<
    string,
    ReturnType<typeof setTimeout>
  >();

  constructor(
    @Inject(BOOKING_STORE) private readonly store: BookingStore,
    @Inject(PROMPTPAY_PROVIDER)
    private readonly promptPayProvider: PromptPayProvider,
    @Inject(BOOKING_CLOCK) private readonly clock: BookingClock,
    @Inject(BOOKING_HOLD_TTL_MS_TOKEN) private readonly holdTtlMs: number,
    private readonly idempotency: IdempotencyService,
    private readonly bookingEvents: BookingEventsService,
    private readonly discoveryService: DiscoveryService,
    private readonly slotAvailability: SlotAvailabilityService,
    private readonly vehiclesReader: VehiclesReader,
  ) {}

  onModuleDestroy(): void {
    for (const timer of this.holdTimers.values()) {
      clearTimeout(timer);
    }
    this.holdTimers.clear();
  }

  async createBooking(
    userId: UserId,
    idempotencyKey: string | undefined,
    input: CreateBookingInput,
  ): Promise<CreateBookingResponseDto> {
    const result = await this.idempotency.claimOrReplay(
      idempotencyKey,
      userId,
      'POST:/api/v1/bookings',
      input,
      async () => {
        const vehicle = await this.vehiclesReader.getOwnedVehicle(
          userId,
          asVehicleId(input.vehicleId),
        );
        if (!vehicle) {
          throw new ApiError(
            HttpStatus.NOT_FOUND,
            'VEHICLE_NOT_FOUND',
            'ไม่พบข้อมูลรถยนต์ที่ระบุในบัญชีของคุณ',
          );
        }

        const lot = await this.discoveryService.getParkingLotDetail(
          input.lotId,
        );
        const pricing = calculatePackagePricing(lot, input.packageType);
        if (!pricing) {
          throw new ApiError(
            HttpStatus.UNPROCESSABLE_ENTITY,
            'VALIDATION_ERROR',
            'ลานจอดรถนี้ไม่รองรับแพ็กเกจเหมาวัน',
          );
        }

        // Atomic slot decrement before creating HOLD booking
        await this.slotAvailability.reserveSlot(lot.id);

        try {
          const nowMs = this.clock();
          const nowDate = new Date(nowMs);
          const startDate = new Date(Date.parse(input.startTime));
          const endDate = new Date(
            startDate.getTime() + pricing.durationHours * 60 * 60 * 1000,
          );
          const graceUntil = new Date(
            startDate.getTime() + lot.gracePeriodMins * 60 * 1000,
          );
          const holdExpiresAt = new Date(nowMs + this.holdTtlMs);

          const bookingId = asBookingId(randomUUID());
          const paymentId = asPaymentId(randomUUID());
          const { bookingCode, suffix3 } = generateBookingCode(nowMs);
          const { backupCode, backupQrToken } = generateBackupCredentials(
            suffix3,
            vehicle.plateCompact,
          );

          const qr = await this.promptPayProvider.createDynamicQr({
            paymentId,
            bookingCode,
            amount: pricing.baseAmount,
            expiresAt: holdExpiresAt,
          });

          const booking: BookingRecord = {
            id: bookingId,
            bookingCode,
            userId,
            lotId: lot.id,
            lotName: lot.name,
            lotAreaName: lot.areaName,
            lotLat: lot.lat,
            lotLng: lot.lng,
            lotHourlyRate: lot.hourlyRate,
            vehicleId: vehicle.id,
            plateSnapshot: vehicle.plateNumber,
            plateCompact: vehicle.plateCompact,
            province: vehicle.province,
            zoneLabel: lot.defaultZoneLabel,
            packageType: input.packageType,
            durationHours: pricing.durationHours,
            startTime: startDate,
            endTime: endDate,
            graceUntil,
            holdExpiresAt,
            enteredAt: null,
            exitedAt: null,
            baseAmount: pricing.baseAmount,
            bookingFee: pricing.bookingFee,
            extendedAmount: 0,
            overstayAmount: 0,
            status: 'HOLD',
            backupQrToken,
            backupCode,
            lprSyncStatus: 'PENDING',
            syncedAt: null,
            createdAt: nowDate,
            updatedAt: nowDate,
          };

          const payment: PaymentTransactionRecord = {
            id: paymentId,
            bookingId,
            userId,
            type: 'INITIAL',
            amount: pricing.baseAmount,
            additionalHours: null,
            providerRef: qr.providerRef,
            qrPayload: qr.qrPayload,
            expiresAt: holdExpiresAt,
            status: 'PENDING',
            paidAt: null,
            createdAt: nowDate,
          };

          await this.store.createBooking(booking);
          await this.store.createPayment(payment);
          this.scheduleHoldExpiry(booking.id, this.holdTtlMs);

          return {
            statusCode: HttpStatus.CREATED,
            data: {
              booking: toBookingDto(booking),
              payment: toPaymentTransactionDto(payment),
            },
          };
        } catch (err) {
          await this.slotAvailability.releaseSlot(lot.id).catch(() => {});
          throw err;
        }
      },
    );

    return result.data;
  }

  async getBookingPass(
    userId: UserId,
    bookingId: string,
  ): Promise<BookingPassDto> {
    let booking = await this.store.findBookingByIdForUser(userId, bookingId);
    if (!booking) {
      throw new ApiError(
        HttpStatus.NOT_FOUND,
        'BOOKING_NOT_FOUND',
        'ไม่พบรายการจองที่ระบุ',
      );
    }

    const nowMs = this.clock();
    if (booking.status === 'HOLD' && nowMs >= booking.holdExpiresAt.getTime()) {
      await this.expireHoldIfStillPending(booking.id);
      const refreshed = await this.store.findBookingByIdForUser(
        userId,
        bookingId,
      );
      if (refreshed) {
        booking = refreshed;
      }
    }

    const payments = await this.store.listPaymentsByBookingId(booking.id);
    return toBookingPassDto(booking, payments, nowMs);
  }

  async switchBookingVehicle(
    userId: UserId,
    bookingId: string,
    input: SwitchBookingVehicleInput,
  ): Promise<BookingPassDto> {
    const booking = await this.store.findBookingByIdForUser(userId, bookingId);
    if (!booking) {
      throw new ApiError(
        HttpStatus.NOT_FOUND,
        'BOOKING_NOT_FOUND',
        'ไม่พบรายการจองที่ระบุ',
      );
    }

    const nowMs = this.clock();
    if (!canSwitchBookingVehicle(booking, nowMs)) {
      throw new ApiError(
        HttpStatus.CONFLICT,
        'SWITCH_WINDOW_CLOSED',
        'ไม่สามารถสลับรถได้ ต้องดำเนินการก่อนเวลาเริ่มจอดอย่างน้อย 15 นาทีและยังไม่ได้เข้าลาน',
      );
    }

    const newVehicle = await this.vehiclesReader.getOwnedVehicle(
      userId,
      asVehicleId(input.vehicleId),
    );
    if (!newVehicle) {
      throw new ApiError(
        HttpStatus.NOT_FOUND,
        'VEHICLE_NOT_FOUND',
        'ไม่พบข้อมูลรถยนต์ที่ระบุในบัญชีของคุณ',
      );
    }

    if (newVehicle.id === booking.vehicleId) {
      const payments = await this.store.listPaymentsByBookingId(booking.id);
      return toBookingPassDto(booking, payments, nowMs);
    }

    const nowDate = new Date(nowMs);
    const updated = await this.store.updateBooking(booking.id, (current) => ({
      ...current,
      vehicleId: newVehicle.id,
      plateSnapshot: newVehicle.plateNumber,
      plateCompact: newVehicle.plateCompact,
      province: newVehicle.province,
      lprSyncStatus: 'QUEUED',
      updatedAt: nowDate,
    }));

    if (!updated) {
      throw new ApiError(
        HttpStatus.NOT_FOUND,
        'BOOKING_NOT_FOUND',
        'ไม่พบรายการจองที่ระบุ',
      );
    }

    this.bookingEvents.emit({
      type: 'booking.vehicle_switched',
      booking: updated,
      previousVehicleId: booking.vehicleId,
      previousPlateSnapshot: booking.plateSnapshot,
      previousPlateCompact: booking.plateCompact,
      previousProvince: booking.province,
      newVehicleId: newVehicle.id,
      newPlateSnapshot: newVehicle.plateNumber,
      newPlateCompact: newVehicle.plateCompact,
      newProvince: newVehicle.province,
      occurredAt: nowDate,
    });

    const payments = await this.store.listPaymentsByBookingId(updated.id);
    return toBookingPassDto(updated, payments, nowMs);
  }

  async createExtensionPayment(
    userId: UserId,
    bookingId: string,
    idempotencyKey: string | undefined,
    input: CreateExtensionInput,
  ): Promise<CreateExtensionResponseDto> {
    const result = await this.idempotency.claimOrReplay(
      idempotencyKey,
      userId,
      `POST:/api/v1/bookings/${bookingId}/extensions`,
      input,
      async () => {
        const booking = await this.store.findBookingByIdForUser(
          userId,
          bookingId,
        );
        if (!booking) {
          throw new ApiError(
            HttpStatus.NOT_FOUND,
            'BOOKING_NOT_FOUND',
            'ไม่พบรายการจองที่ระบุ',
          );
        }

        if (!canExtendBooking(booking)) {
          throw new ApiError(
            HttpStatus.CONFLICT,
            'EXTENSION_NOT_ALLOWED',
            'ไม่สามารถต่อเวลาจอดได้ในสถานะการจองปัจจุบัน',
          );
        }

        const nowMs = this.clock();
        const nowDate = new Date(nowMs);
        const expiresAt = new Date(nowMs + this.holdTtlMs);
        const amount = input.additionalHours * booking.lotHourlyRate;
        const proposedEndTime = new Date(
          booking.endTime.getTime() + input.additionalHours * 60 * 60 * 1000,
        );
        const paymentId = asPaymentId(randomUUID());

        const qr = await this.promptPayProvider.createDynamicQr({
          paymentId,
          bookingCode: booking.bookingCode,
          amount,
          expiresAt,
        });

        const payment: PaymentTransactionRecord = {
          id: paymentId,
          bookingId: booking.id,
          userId,
          type: 'EXTEND',
          amount,
          additionalHours: input.additionalHours,
          providerRef: qr.providerRef,
          qrPayload: qr.qrPayload,
          expiresAt,
          status: 'PENDING',
          paidAt: null,
          createdAt: nowDate,
        };

        await this.store.createPayment(payment);

        return {
          statusCode: HttpStatus.CREATED,
          data: {
            payment: toPaymentTransactionDto(payment),
            proposedEndTime: proposedEndTime.toISOString(),
          },
        };
      },
    );

    return result.data;
  }

  async createOverstayPayment(
    userId: UserId,
    bookingId: string,
    idempotencyKey: string | undefined,
  ): Promise<CreateOverstayPaymentResponseDto> {
    const result = await this.idempotency.claimOrReplay(
      idempotencyKey,
      userId,
      `POST:/api/v1/bookings/${bookingId}/overstay-payments`,
      { bookingId },
      async () => {
        const booking = await this.store.findBookingByIdForUser(
          userId,
          bookingId,
        );
        if (!booking) {
          throw new ApiError(
            HttpStatus.NOT_FOUND,
            'BOOKING_NOT_FOUND',
            'ไม่พบรายการจองที่ระบุ',
          );
        }

        if (
          booking.status !== 'ACTIVE_IN_LOT' &&
          booking.status !== 'OVERSTAY'
        ) {
          throw new ApiError(
            HttpStatus.CONFLICT,
            'NO_OVERSTAY_BALANCE',
            'ไม่มียอดค่าจอดเกินเวลาที่ต้องชำระสำหรับรายการจองนี้',
          );
        }

        const nowMs = this.clock();
        const estimate = calculateOverstayAt(booking, nowMs);
        if (estimate.overstayHours <= 0 || estimate.amount <= 0) {
          throw new ApiError(
            HttpStatus.CONFLICT,
            'NO_OVERSTAY_BALANCE',
            'ยังไม่มียอดค่าจอดเกินเวลาที่ต้องชำระในขณะนี้',
          );
        }

        const nowDate = new Date(nowMs);
        const expiresAt = new Date(nowMs + this.holdTtlMs);
        const paymentId = asPaymentId(randomUUID());

        const qr = await this.promptPayProvider.createDynamicQr({
          paymentId,
          bookingCode: booking.bookingCode,
          amount: estimate.amount,
          expiresAt,
        });

        const payment: PaymentTransactionRecord = {
          id: paymentId,
          bookingId: booking.id,
          userId,
          type: 'OVERSTAY',
          amount: estimate.amount,
          additionalHours: estimate.overstayHours,
          providerRef: qr.providerRef,
          qrPayload: qr.qrPayload,
          expiresAt,
          status: 'PENDING',
          paidAt: null,
          createdAt: nowDate,
        };

        await this.store.createPayment(payment);

        return {
          statusCode: HttpStatus.CREATED,
          data: {
            overstayHours: estimate.overstayHours,
            amount: estimate.amount,
            payment: toPaymentTransactionDto(payment),
          },
        };
      },
    );

    return result.data;
  }

  async getPaymentStatus(
    userId: UserId,
    paymentId: string,
  ): Promise<PaymentStatusDto> {
    let payment = await this.store.findPaymentById(paymentId);
    if (!payment || payment.userId !== userId) {
      throw new ApiError(
        HttpStatus.NOT_FOUND,
        'PAYMENT_NOT_FOUND',
        'ไม่พบรายการชำระเงินที่ระบุ',
      );
    }

    const nowMs = this.clock();
    if (
      payment.status === 'PENDING' &&
      nowMs >= payment.expiresAt.getTime()
    ) {
      if (payment.type === 'INITIAL') {
        await this.expireHoldIfStillPending(payment.bookingId);
      } else {
        await this.store.updatePayment(payment.id, (curr) => ({
          ...curr,
          status: 'EXPIRED',
        }));
      }
      const refreshed = await this.store.findPaymentById(paymentId);
      if (refreshed) {
        payment = refreshed;
      }
    }

    return toPaymentStatusDto(payment);
  }

  async verifyAndProcessWebhook(
    rawBody: Buffer | undefined,
    signatureHeader: string | undefined,
  ): Promise<{ received: true }> {
    if (!rawBody || rawBody.length === 0) {
      throw new ApiError(
        HttpStatus.UNAUTHORIZED,
        'INVALID_WEBHOOK_SIGNATURE',
        'ไม่พบข้อมูล Raw Body หรือลายเซ็น Webhook ไม่ถูกต้อง',
      );
    }

    const valid = this.promptPayProvider.verifyWebhookSignature(
      rawBody,
      signatureHeader,
    );
    if (!valid) {
      throw new ApiError(
        HttpStatus.UNAUTHORIZED,
        'INVALID_WEBHOOK_SIGNATURE',
        'ลายเซ็น Webhook PromptPay ไม่ถูกต้อง',
      );
    }

    let parsedJson: unknown;
    try {
      parsedJson = JSON.parse(rawBody.toString('utf8'));
    } catch {
      throw new ApiError(
        HttpStatus.UNPROCESSABLE_ENTITY,
        'VALIDATION_ERROR',
        'รูปแบบข้อมูล Webhook JSON ไม่ถูกต้อง',
      );
    }

    const payload = parseWithZod(PromptPayWebhookSchema, parsedJson);
    await this.processVerifiedWebhookPayload(payload);
    return { received: true };
  }

  async confirmSandboxPayment(
    userId: UserId,
    paymentId: string,
  ): Promise<{
    received: true;
    payment: PaymentStatusDto;
    booking: BookingPassDto;
  }> {
    const payment = await this.store.findPaymentById(paymentId);
    if (!payment || payment.userId !== userId) {
      throw new ApiError(
        HttpStatus.NOT_FOUND,
        'PAYMENT_NOT_FOUND',
        'ไม่พบรายการชำระเงินที่ระบุ',
      );
    }

    const payload: PromptPayWebhookPayload = {
      eventId: `sandbox-evt-${randomUUID()}`,
      providerRef: payment.providerRef,
      amount: payment.amount,
      status: 'PAID',
      paidAt: new Date(this.clock()).toISOString(),
    };

    const rawBody = Buffer.from(JSON.stringify(payload), 'utf8');
    const signature = this.promptPayProvider.signWebhookPayload(rawBody);
    await this.verifyAndProcessWebhook(rawBody, signature);

    const updatedPayment = await this.getPaymentStatus(userId, paymentId);
    const updatedBooking = await this.getBookingPass(userId, payment.bookingId);
    return {
      received: true,
      payment: updatedPayment,
      booking: updatedBooking,
    };
  }

  async expireHoldIfStillPending(bookingId: string): Promise<boolean> {
    this.clearHoldTimer(bookingId);

    const current = await this.store.findBookingById(bookingId);
    if (!current || current.status !== 'HOLD') {
      return false;
    }

    const nowDate = new Date(this.clock());
    let transitioned = false;
    const updated = await this.store.updateBooking(bookingId, (record) => {
      if (record.status !== 'HOLD') {
        return record;
      }
      transitioned = true;
      return {
        ...record,
        status: 'EXPIRED',
        updatedAt: nowDate,
      };
    });

    if (!transitioned || !updated) {
      return false;
    }

    const payments = await this.store.listPaymentsByBookingId(bookingId);
    for (const payment of payments) {
      if (payment.type === 'INITIAL' && payment.status === 'PENDING') {
        await this.store.updatePayment(payment.id, (curr) => ({
          ...curr,
          status: 'EXPIRED',
        }));
      }
    }

    await this.slotAvailability.releaseSlot(updated.lotId).catch((err: unknown) => {
      this.logger.warn(
        `Failed to release slot for expired hold ${bookingId}: ${err instanceof Error ? err.message : String(err)}`,
      );
    });

    this.bookingEvents.emit({
      type: 'booking.expired',
      booking: updated,
      reason: 'HOLD_TIMEOUT',
      occurredAt: nowDate,
    });

    return true;
  }

  private async processVerifiedWebhookPayload(
    payload: PromptPayWebhookPayload,
  ): Promise<void> {
    const payment = await this.store.findPaymentByProviderRef(
      payload.providerRef,
    );
    if (!payment) {
      throw new ApiError(
        HttpStatus.NOT_FOUND,
        'PAYMENT_NOT_FOUND',
        'ไม่พบรายการชำระเงินที่ตรงกับ providerRef',
      );
    }

    // Strict webhook idempotency by providerRef
    if (payment.status === 'PAID') {
      return;
    }

    if (payload.amount !== payment.amount) {
      throw new ApiError(
        HttpStatus.UNPROCESSABLE_ENTITY,
        'VALIDATION_ERROR',
        'ยอดเงินที่ได้รับไม่ตรงกับรายการชำระเงิน',
      );
    }

    const nowMs = this.clock();
    const paidAtDate = payload.paidAt
      ? new Date(Date.parse(payload.paidAt))
      : new Date(nowMs);

    if (payload.status === 'EXPIRED') {
      if (payment.type === 'INITIAL') {
        await this.expireHoldIfStillPending(payment.bookingId);
      } else {
        await this.store.updatePayment(payment.id, (curr) => ({
          ...curr,
          status: 'EXPIRED',
        }));
      }
      return;
    }

    const booking = await this.store.findBookingById(payment.bookingId);
    if (!booking) {
      throw new ApiError(
        HttpStatus.NOT_FOUND,
        'BOOKING_NOT_FOUND',
        'ไม่พบรายการจองที่ระบุ',
      );
    }

    if (payment.type === 'INITIAL') {
      if (booking.status === 'HOLD' && nowMs >= booking.holdExpiresAt.getTime()) {
        await this.expireHoldIfStillPending(booking.id);
        throw new ApiError(
          HttpStatus.GONE,
          'BOOKING_HOLD_EXPIRED',
          'หมดเวลาชำระเงิน 5 นาทีแล้ว กรุณาทำรายการจองใหม่',
        );
      }
      if (booking.status !== 'HOLD') {
        throw new ApiError(
          HttpStatus.GONE,
          'BOOKING_HOLD_EXPIRED',
          'รายการจองนี้ไม่อยู่ในสถานะรอชำระเงินแล้ว',
        );
      }

      this.clearHoldTimer(booking.id);
      const paidPayment = await this.store.updatePayment(payment.id, (curr) => ({
        ...curr,
        status: 'PAID',
        paidAt: paidAtDate,
      }));
      const paidBooking = await this.store.updateBooking(booking.id, (curr) => ({
        ...curr,
        status: 'PAID',
        lprSyncStatus: 'QUEUED',
        updatedAt: paidAtDate,
      }));

      if (paidBooking && paidPayment) {
        this.bookingEvents.emit({
          type: 'booking.paid',
          booking: paidBooking,
          payment: paidPayment,
          occurredAt: paidAtDate,
        });
      }
      return;
    }

    if (payment.type === 'EXTEND') {
      const additionalHours = payment.additionalHours ?? 1;
      const previousEndTime = new Date(booking.endTime.getTime());
      const newEndTime = new Date(
        previousEndTime.getTime() + additionalHours * 60 * 60 * 1000,
      );

      const paidPayment = await this.store.updatePayment(payment.id, (curr) => ({
        ...curr,
        status: 'PAID',
        paidAt: paidAtDate,
      }));
      const updatedBooking = await this.store.updateBooking(
        booking.id,
        (curr) => ({
          ...curr,
          endTime: newEndTime,
          durationHours: curr.durationHours + additionalHours,
          extendedAmount: curr.extendedAmount + payment.amount,
          lprSyncStatus: 'QUEUED',
          updatedAt: paidAtDate,
        }),
      );

      if (updatedBooking && paidPayment) {
        this.bookingEvents.emit({
          type: 'booking.extended',
          booking: updatedBooking,
          payment: paidPayment,
          additionalHours,
          previousEndTime,
          newEndTime,
          occurredAt: paidAtDate,
        });
      }
      return;
    }

    if (payment.type === 'OVERSTAY') {
      const overstayHours = payment.additionalHours ?? 1;
      const newEndTime = new Date(
        Math.max(
          booking.endTime.getTime() + overstayHours * 60 * 60 * 1000,
          nowMs + EXIT_GRACE_BUFFER_MS,
        ),
      );

      const paidPayment = await this.store.updatePayment(payment.id, (curr) => ({
        ...curr,
        status: 'PAID',
        paidAt: paidAtDate,
      }));
      const updatedBooking = await this.store.updateBooking(
        booking.id,
        (curr) => ({
          ...curr,
          status: 'ACTIVE_IN_LOT',
          endTime: newEndTime,
          durationHours: curr.durationHours + overstayHours,
          overstayAmount: curr.overstayAmount + payment.amount,
          lprSyncStatus: 'QUEUED',
          updatedAt: paidAtDate,
        }),
      );

      if (updatedBooking && paidPayment) {
        this.bookingEvents.emit({
          type: 'booking.overstay_paid',
          booking: updatedBooking,
          payment: paidPayment,
          overstayHours,
          newEndTime,
          occurredAt: paidAtDate,
        });
      }
    }
  }

  private scheduleHoldExpiry(bookingId: string, delayMs: number): void {
    this.clearHoldTimer(bookingId);
    const timer = setTimeout(() => {
      void this.expireHoldIfStillPending(bookingId).catch((err: unknown) => {
        this.logger.error(
          `Hold expiry check failed for ${bookingId}: ${err instanceof Error ? err.message : String(err)}`,
        );
      });
    }, Math.max(0, delayMs));
    timer.unref();
    this.holdTimers.set(bookingId, timer);
  }

  private clearHoldTimer(bookingId: string): void {
    const existing = this.holdTimers.get(bookingId);
    if (existing) {
      clearTimeout(existing);
      this.holdTimers.delete(bookingId);
    }
  }
}
