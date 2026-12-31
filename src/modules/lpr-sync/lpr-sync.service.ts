import { randomUUID } from 'node:crypto';
import {
  HttpStatus,
  Inject,
  Injectable,
  Logger,
  type OnModuleDestroy,
  type OnModuleInit,
} from '@nestjs/common';
import type { Subscription } from 'rxjs';
import { ApiError } from '../../common/errors/api-error.js';
import type { UserId } from '../../common/types/branded.js';
import { BookingEventsService } from '../booking-payment/booking-events.service.js';
import {
  BOOKING_STORE,
  EXIT_GRACE_BUFFER_MS,
} from '../booking-payment/booking-payment.constants.js';
import type { BookingRecord } from '../booking-payment/booking-payment.types.js';
import { calculateOverstayAt } from '../booking-payment/booking-payment.utils.js';
import type { BookingStore } from '../booking-payment/booking.store.js';
import { SlotAvailabilityService } from '../discovery/slot-availability.service.js';
import { VehiclesWriter } from '../vehicles/vehicles.writer.js';
import { fuzzyMatchThaiPlate } from './fuzzy-plate-matcher.js';
import {
  EARLY_ENTRY_TOLERANCE_MINS,
  LPR_SYNC_CLOCK,
  LPR_SYNC_STORE,
} from './lpr-sync.constants.js';
import type {
  BackupVerificationInput,
  LprCameraEventInput,
  SandboxTriggerEventInput,
  UpdateWhitelistJobInput,
} from './lpr-sync.schemas.js';
import type {
  BackupVerificationResponse,
  LprBridgeCredentialRecord,
  LprCameraEventResponse,
  LprSyncJobRecord,
  LprSyncStore,
  SandboxLprSyncResponse,
  UpdateWhitelistJobResponse,
  WhitelistJobDto,
} from './lpr-sync.types.js';

function toWhitelistJobDto(job: LprSyncJobRecord): WhitelistJobDto {
  return {
    id: job.id,
    bookingId: job.bookingId,
    lotId: job.lotId,
    plateCompact: job.plateCompact,
    province: job.province,
    action: job.action,
    validFrom: job.validFrom.toISOString(),
    validUntil: job.validUntil.toISOString(),
    status: job.status,
    retryCount: job.retryCount,
    errorMessage: job.errorMessage,
    syncedAt: job.syncedAt ? job.syncedAt.toISOString() : null,
    createdAt: job.createdAt.toISOString(),
    updatedAt: job.updatedAt.toISOString(),
  };
}

@Injectable()
export class LprSyncService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(LprSyncService.name);
  private readonly subscriptions: Subscription[] = [];

  constructor(
    @Inject(LPR_SYNC_STORE) private readonly lprStore: LprSyncStore,
    @Inject(LPR_SYNC_CLOCK) private readonly clock: () => number,
    @Inject(BOOKING_STORE) private readonly bookingStore: BookingStore,
    private readonly bookingEvents: BookingEventsService,
    private readonly slotAvailability: SlotAvailabilityService,
    private readonly vehiclesWriter: VehiclesWriter,
  ) {}

  onModuleInit(): void {
    this.subscriptions.push(
      this.bookingEvents.on('booking.paid', async (event) => {
        await this.enqueueAddWhitelist(event.booking, event.occurredAt);
      }),
      this.bookingEvents.on('booking.extended', async (event) => {
        await this.enqueueExtendWhitelist(
          event.booking,
          event.newEndTime,
          event.occurredAt,
        );
      }),
      this.bookingEvents.on('booking.overstay_paid', async (event) => {
        await this.enqueueExtendWhitelist(
          event.booking,
          event.newEndTime,
          event.occurredAt,
        );
      }),
      this.bookingEvents.on('booking.vehicle_switched', async (event) => {
        await this.enqueueVehicleSwitchJobs(
          event.booking,
          event.previousPlateCompact,
          event.previousProvince,
          event.newPlateCompact,
          event.newProvince,
          event.occurredAt,
        );
      }),
      this.bookingEvents.on('booking.completed', async (event) => {
        await this.enqueueRemoveWhitelistIfNotQueued(
          event.booking,
          event.occurredAt,
        );
      }),
      this.bookingEvents.on('booking.expired', async (event) => {
        await this.enqueueRemoveWhitelistIfNotQueued(
          event.booking,
          event.occurredAt,
        );
      }),
    );
  }

  onModuleDestroy(): void {
    for (const sub of this.subscriptions) {
      sub.unsubscribe();
    }
    this.subscriptions.length = 0;
  }

  async getBridgeCredential(
    lotId: string,
  ): Promise<LprBridgeCredentialRecord | null> {
    return this.lprStore.findCredentialByLotId(lotId);
  }

  async listQueuedWhitelistJobs(
    lotId: string,
    limit: number,
  ): Promise<{ data: WhitelistJobDto[] }> {
    const now = new Date(this.clock());
    await this.lprStore.touchBridgeLastSeen(lotId, now);
    const jobs = await this.lprStore.listQueuedJobsByLot(lotId, limit);
    return {
      data: jobs.map(toWhitelistJobDto),
    };
  }

  async acknowledgeWhitelistJob(
    lotId: string,
    jobId: string,
    input: UpdateWhitelistJobInput,
  ): Promise<UpdateWhitelistJobResponse> {
    const now = new Date(this.clock());
    await this.lprStore.touchBridgeLastSeen(lotId, now);

    const existing = await this.lprStore.findJobById(jobId);
    if (!existing || existing.lotId !== lotId) {
      throw new ApiError(
        HttpStatus.NOT_FOUND,
        'JOB_NOT_FOUND',
        'ไม่พบงานซิงก์ Whitelist ที่ระบุสำหรับลานจอดรถนี้',
      );
    }

    const updated = await this.lprStore.updateJobStatus(
      jobId,
      input.status,
      input.status === 'FAILED' ? (input.errorMessage ?? 'LPR sync failed') : null,
      now,
    );
    if (!updated) {
      throw new ApiError(
        HttpStatus.NOT_FOUND,
        'JOB_NOT_FOUND',
        'ไม่พบงานซิงก์ Whitelist ที่ระบุ',
      );
    }

    if (
      updated.action === 'ADD_WHITELIST' ||
      updated.action === 'EXTEND_WHITELIST'
    ) {
      await this.bookingStore.updateBookingLprSyncStatus(
        updated.bookingId,
        updated.status,
        updated.status === 'SYNCED' ? updated.syncedAt : null,
        now,
      );
    }

    return {
      id: updated.id,
      status: updated.status,
      retryCount: updated.retryCount,
      errorMessage: updated.errorMessage,
      syncedAt: updated.syncedAt ? updated.syncedAt.toISOString() : null,
    };
  }

  async handleCameraEvent(
    lotId: string,
    input: LprCameraEventInput,
  ): Promise<LprCameraEventResponse> {
    const now = new Date(this.clock());
    await this.lprStore.touchBridgeLastSeen(lotId, now);

    const cached = await this.lprStore.getProcessedEvent(lotId, input.eventId);
    if (cached) {
      return cached;
    }

    if (input.availableSlotsSnapshot !== undefined) {
      await this.slotAvailability
        .setAvailableSlots(lotId, input.availableSlotsSnapshot)
        .catch((err: unknown) => {
          this.logger.warn(
            `Failed to apply availableSlotsSnapshot for lot ${lotId}: ${err instanceof Error ? err.message : String(err)}`,
          );
        });
    }

    const candidates = await this.bookingStore.listActiveBookingsByLot(lotId);
    const match = fuzzyMatchThaiPlate(
      input.plateRead,
      candidates,
      input.direction,
      input.capturedAt,
    );

    if (!match) {
      const response: LprCameraEventResponse = {
        matchedBookingId: null,
        allowGateOpen: false,
        reason: 'WALK_IN_PASS_THROUGH',
        matchType: 'NONE',
      };
      await this.lprStore.recordProcessedEvent(lotId, input.eventId, response);
      return response;
    }

    const matchedBooking = candidates.find(
      (candidate) => candidate.id === match.candidate.id,
    );
    if (!matchedBooking) {
      const response: LprCameraEventResponse = {
        matchedBookingId: null,
        allowGateOpen: false,
        reason: 'WALK_IN_PASS_THROUGH',
        matchType: 'NONE',
      };
      await this.lprStore.recordProcessedEvent(lotId, input.eventId, response);
      return response;
    }

    const response =
      input.direction === 'ENTRY'
        ? await this.processMatchedEntry(
            matchedBooking,
            input.capturedAt,
            now,
            match.matchType,
            true,
          )
        : await this.processMatchedExit(
            matchedBooking,
            input.capturedAt,
            now,
            match.matchType,
            input.availableSlotsSnapshot === undefined,
          );

    await this.lprStore.recordProcessedEvent(lotId, input.eventId, response);
    return response;
  }

  async verifyBackupPass(
    lotId: string,
    input: BackupVerificationInput,
  ): Promise<BackupVerificationResponse> {
    const now = new Date(this.clock());
    await this.lprStore.touchBridgeLastSeen(lotId, now);

    const booking = await this.bookingStore.findBookingByBackupTokenOrCode(
      input.tokenOrCode,
    );
    if (!booking) {
      return {
        valid: false,
        bookingCode: null,
        plateNumber: null,
        allowGateOpen: false,
        reason: 'BOOKING_NOT_FOUND',
      };
    }

    if (booking.lotId !== lotId) {
      return {
        valid: false,
        bookingCode: booking.bookingCode,
        plateNumber: booking.plateSnapshot,
        allowGateOpen: false,
        reason: 'WRONG_LOT',
      };
    }

    if (
      booking.status === 'COMPLETED' ||
      booking.status === 'EXPIRED' ||
      booking.status === 'CANCELLED'
    ) {
      return {
        valid: false,
        bookingCode: booking.bookingCode,
        plateNumber: booking.plateSnapshot,
        allowGateOpen: false,
        reason: 'BOOKING_ALREADY_CLOSED',
      };
    }

    if (booking.status === 'HOLD') {
      return {
        valid: false,
        bookingCode: booking.bookingCode,
        plateNumber: booking.plateSnapshot,
        allowGateOpen: false,
        reason: 'BOOKING_NOT_PAID',
      };
    }

    if (input.direction === 'ENTRY') {
      if (booking.status !== 'PAID') {
        return {
          valid: false,
          bookingCode: booking.bookingCode,
          plateNumber: booking.plateSnapshot,
          allowGateOpen: false,
          reason: 'ALREADY_ENTERED',
        };
      }

      if (now.getTime() > booking.graceUntil.getTime()) {
        return {
          valid: false,
          bookingCode: booking.bookingCode,
          plateNumber: booking.plateSnapshot,
          allowGateOpen: false,
          reason: 'BOOKING_ALREADY_CLOSED',
        };
      }

      await this.processMatchedEntry(booking, now, now, 'EXACT', false);
      return {
        valid: true,
        bookingCode: booking.bookingCode,
        plateNumber: booking.plateSnapshot,
        allowGateOpen: true,
        reason: 'BACKUP_VERIFIED',
      };
    }

    // EXIT fallback verification
    if (booking.status !== 'ACTIVE_IN_LOT' && booking.status !== 'OVERSTAY') {
      return {
        valid: false,
        bookingCode: booking.bookingCode,
        plateNumber: booking.plateSnapshot,
        allowGateOpen: false,
        reason: 'NOT_IN_LOT',
      };
    }

    const exitResult = await this.processMatchedExit(
      booking,
      now,
      now,
      'EXACT',
      true,
    );
    if (!exitResult.allowGateOpen) {
      return {
        valid: false,
        bookingCode: booking.bookingCode,
        plateNumber: booking.plateSnapshot,
        allowGateOpen: false,
        reason: 'OVERSTAY_UNPAID',
      };
    }

    return {
      valid: true,
      bookingCode: booking.bookingCode,
      plateNumber: booking.plateSnapshot,
      allowGateOpen: true,
      reason: 'BACKUP_VERIFIED',
    };
  }

  async syncQueuedJobsForSandbox(lotId: string): Promise<SandboxLprSyncResponse> {
    const queued = await this.listQueuedWhitelistJobs(lotId, 100);
    const syncedJobs: SandboxLprSyncResponse['jobs'] = [];

    for (const job of queued.data) {
      const ack = await this.acknowledgeWhitelistJob(lotId, job.id, {
        status: 'SYNCED',
      });
      syncedJobs.push({
        id: ack.id,
        status: ack.status,
        syncedAt: ack.syncedAt,
      });
    }

    return {
      syncedCount: syncedJobs.length,
      jobs: syncedJobs,
    };
  }

  async triggerSandboxCameraEvent(
    userId: UserId,
    lotId: string,
    input: SandboxTriggerEventInput,
  ): Promise<LprCameraEventResponse> {
    const booking = await this.bookingStore.findBookingByIdForUser(
      userId,
      input.bookingId,
    );
    if (!booking || booking.lotId !== lotId) {
      throw new ApiError(
        HttpStatus.NOT_FOUND,
        'BOOKING_NOT_FOUND',
        'ไม่พบรายการจองที่ระบุในลานจอดรถนี้',
      );
    }

    const nowMs = this.clock();
    let capturedAt = new Date(nowMs);

    if (input.direction === 'ENTRY') {
      const earliestMs =
        booking.startTime.getTime() - EARLY_ENTRY_TOLERANCE_MINS * 60_000;
      const graceMs = booking.graceUntil.getTime();
      if (nowMs < earliestMs || nowMs > graceMs) {
        // Align simulated arrival with scheduled startTime for live demo convenience
        capturedAt = new Date(booking.startTime.getTime());
      }
    } else if (input.simulateOverstay) {
      // Simulate arrival at exit gate 35 minutes after exit grace buffer expires
      capturedAt = new Date(
        booking.endTime.getTime() + EXIT_GRACE_BUFFER_MS + 35 * 60_000,
      );
    }

    return this.handleCameraEvent(lotId, {
      eventId: `sim-${randomUUID()}`,
      direction: input.direction,
      plateRead: booking.plateCompact,
      confidence: 0.99,
      capturedAt,
    });
  }

  async listJobsForBooking(bookingId: string): Promise<WhitelistJobDto[]> {
    const jobs = await this.lprStore.listJobsByBooking(bookingId);
    return jobs.map(toWhitelistJobDto);
  }

  private async enqueueAddWhitelist(
    booking: BookingRecord,
    occurredAt: Date,
  ): Promise<LprSyncJobRecord> {
    const validUntil = new Date(
      booking.endTime.getTime() + EXIT_GRACE_BUFFER_MS,
    );
    const job = await this.lprStore.createJob(
      {
        bookingId: booking.id,
        lotId: booking.lotId,
        plateCompact: booking.plateCompact,
        province: booking.province,
        action: 'ADD_WHITELIST',
        validFrom: booking.startTime,
        validUntil,
      },
      occurredAt,
    );
    await this.bookingStore.updateBookingLprSyncStatus(
      booking.id,
      'QUEUED',
      null,
      occurredAt,
    );
    return job;
  }

  private async enqueueExtendWhitelist(
    booking: BookingRecord,
    newEndTime: Date,
    occurredAt: Date,
  ): Promise<LprSyncJobRecord> {
    const validUntil = new Date(newEndTime.getTime() + EXIT_GRACE_BUFFER_MS);
    const job = await this.lprStore.createJob(
      {
        bookingId: booking.id,
        lotId: booking.lotId,
        plateCompact: booking.plateCompact,
        province: booking.province,
        action: 'EXTEND_WHITELIST',
        validFrom: booking.startTime,
        validUntil,
      },
      occurredAt,
    );
    await this.bookingStore.updateBookingLprSyncStatus(
      booking.id,
      'QUEUED',
      null,
      occurredAt,
    );
    return job;
  }

  private async enqueueVehicleSwitchJobs(
    booking: BookingRecord,
    previousPlateCompact: string,
    previousProvince: string,
    newPlateCompact: string,
    newProvince: string,
    occurredAt: Date,
  ): Promise<void> {
    const validUntil = new Date(
      booking.endTime.getTime() + EXIT_GRACE_BUFFER_MS,
    );

    await this.lprStore.createJob(
      {
        bookingId: booking.id,
        lotId: booking.lotId,
        plateCompact: previousPlateCompact,
        province: previousProvince,
        action: 'REMOVE_WHITELIST',
        validFrom: booking.startTime,
        validUntil,
      },
      occurredAt,
    );

    await this.lprStore.createJob(
      {
        bookingId: booking.id,
        lotId: booking.lotId,
        plateCompact: newPlateCompact,
        province: newProvince,
        action: 'ADD_WHITELIST',
        validFrom: booking.startTime,
        validUntil,
      },
      new Date(occurredAt.getTime() + 1),
    );

    await this.bookingStore.updateBookingLprSyncStatus(
      booking.id,
      'QUEUED',
      null,
      occurredAt,
    );
  }

  private async enqueueRemoveWhitelistIfNotQueued(
    booking: BookingRecord,
    occurredAt: Date,
  ): Promise<LprSyncJobRecord | null> {
    const existingJobs = await this.lprStore.listJobsByBooking(booking.id);
    const alreadyQueued = existingJobs.some(
      (job) =>
        job.action === 'REMOVE_WHITELIST' &&
        job.plateCompact === booking.plateCompact &&
        job.status === 'QUEUED',
    );
    if (alreadyQueued) {
      return null;
    }

    return this.lprStore.createJob(
      {
        bookingId: booking.id,
        lotId: booking.lotId,
        plateCompact: booking.plateCompact,
        province: booking.province,
        action: 'REMOVE_WHITELIST',
        validFrom: booking.startTime,
        validUntil: new Date(booking.endTime.getTime() + EXIT_GRACE_BUFFER_MS),
      },
      occurredAt,
    );
  }

  private async processMatchedEntry(
    booking: BookingRecord,
    capturedAt: Date,
    now: Date,
    matchType: 'EXACT' | 'FUZZY',
    verifiedByLpr: boolean,
  ): Promise<LprCameraEventResponse> {
    await this.bookingStore.updateBooking(booking.id, (current) => ({
      ...current,
      status: 'ACTIVE_IN_LOT',
      enteredAt: current.enteredAt ?? new Date(capturedAt.getTime()),
      updatedAt: now,
    }));

    await this.vehiclesWriter.markVehicleUsed(
      booking.vehicleId,
      booking.lotName,
      verifiedByLpr,
    );

    return {
      matchedBookingId: booking.id,
      allowGateOpen: true,
      reason: 'WHITELIST_OK',
      bookingStatus: 'ACTIVE_IN_LOT',
      matchType,
    };
  }

  private async processMatchedExit(
    booking: BookingRecord,
    capturedAt: Date,
    now: Date,
    matchType: 'EXACT' | 'FUZZY',
    shouldReleaseSlot: boolean,
  ): Promise<LprCameraEventResponse> {
    const exitGraceDeadlineMs =
      booking.endTime.getTime() + EXIT_GRACE_BUFFER_MS;
    const isUnpaidOverstay =
      booking.status === 'OVERSTAY' ||
      capturedAt.getTime() > exitGraceDeadlineMs;

    if (isUnpaidOverstay) {
      const overstayBooking = await this.bookingStore.updateBooking(
        booking.id,
        (current) => ({
          ...current,
          status: 'OVERSTAY',
          updatedAt: now,
        }),
      );

      const effectiveBooking = overstayBooking ?? {
        ...booking,
        status: 'OVERSTAY' as const,
      };
      const estimate = calculateOverstayAt(
        {
          endTime: effectiveBooking.endTime,
          lotHourlyRate: effectiveBooking.lotHourlyRate,
          status: 'OVERSTAY',
        },
        capturedAt.getTime(),
      );

      this.bookingEvents.emit({
        type: 'booking.overstay_detected',
        booking: effectiveBooking,
        overstayHours: estimate.overstayHours,
        overstayAmount: estimate.amount,
        occurredAt: now,
      });

      return {
        matchedBookingId: booking.id,
        allowGateOpen: false,
        reason: 'OVERSTAY_UNPAID',
        bookingStatus: 'OVERSTAY',
        matchType,
      };
    }

    const completedBooking = await this.bookingStore.updateBooking(
      booking.id,
      (current) => ({
        ...current,
        status: 'COMPLETED',
        exitedAt: new Date(capturedAt.getTime()),
        updatedAt: now,
      }),
    );

    if (shouldReleaseSlot) {
      await this.slotAvailability
        .releaseSlot(booking.lotId)
        .catch((err: unknown) => {
          this.logger.warn(
            `Failed to release slot for completed booking ${booking.id}: ${err instanceof Error ? err.message : String(err)}`,
          );
        });
    }

    const finalBooking = completedBooking ?? {
      ...booking,
      status: 'COMPLETED' as const,
      exitedAt: capturedAt,
    };

    await this.enqueueRemoveWhitelistIfNotQueued(finalBooking, now);

    this.bookingEvents.emit({
      type: 'booking.completed',
      booking: finalBooking,
      occurredAt: now,
    });

    return {
      matchedBookingId: booking.id,
      allowGateOpen: true,
      reason: 'WHITELIST_OK',
      bookingStatus: 'COMPLETED',
      matchType,
    };
  }
}
