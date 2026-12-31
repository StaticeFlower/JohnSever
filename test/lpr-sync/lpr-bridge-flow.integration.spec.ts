import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { AppModule } from '../../src/app.module.js';
import { configureApp } from '../../src/common/app-setup.js';
import { BookingEventsService } from '../../src/modules/booking-payment/booking-events.service.js';
import {
  BOOKING_CLOCK,
  BOOKING_HOLD_TTL_MS_TOKEN,
} from '../../src/modules/booking-payment/booking-payment.constants.js';
import type { BookingOverstayDetectedEvent } from '../../src/modules/booking-payment/booking-payment.types.js';
import { SEEDED_LOT_IDS } from '../../src/modules/discovery/discovery.seed.js';
import { SlotAvailabilityService } from '../../src/modules/discovery/slot-availability.service.js';
import {
  IDENTITY_CLOCK,
  SESSION_COOKIE_NAME,
  SMS_OTP_PROVIDER,
} from '../../src/modules/identity/identity.constants.js';
import type {
  SendOtpPayload,
  SmsOtpProvider,
} from '../../src/modules/identity/providers/sms-otp.provider.js';
import {
  LPR_SYNC_CLOCK,
  getSeededBridgeKeyForSlug,
} from '../../src/modules/lpr-sync/lpr-sync.constants.js';
import { LprSyncService } from '../../src/modules/lpr-sync/lpr-sync.service.js';
import { VEHICLES_CLOCK } from '../../src/modules/vehicles/vehicles.constants.js';

const SILOM_LOT_ID = SEEDED_LOT_IDS.SILOM_PARK_TOWER;
const SILOM_BRIDGE_KEY = getSeededBridgeKeyForSlug('silom-park-tower');
const SATHORN_LOT_ID = SEEDED_LOT_IDS.TALAD_RUAMJAI_SATHORN;
const SATHORN_BRIDGE_KEY = getSeededBridgeKeyForSlug('talad-ruamjai-sathorn');

function extractCookieHeader(
  setCookieHeaders: string[] | string | undefined,
): string {
  const headers = Array.isArray(setCookieHeaders)
    ? setCookieHeaders
    : setCookieHeaders
      ? [setCookieHeaders]
      : [];
  const sessionCookie = headers.find((header) =>
    header.startsWith(`${SESSION_COOKIE_NAME}=`),
  );
  if (!sessionCookie) {
    throw new Error(`Expected Set-Cookie header for ${SESSION_COOKIE_NAME}`);
  }
  return sessionCookie.split(';')[0];
}

describe('LPR Sync Module Integration (/api/v1/lpr-bridges & simulator)', () => {
  let app: INestApplication<App>;
  let sentOtps: SendOtpPayload[];
  let nowMs: number;
  let slotAvailability: SlotAvailabilityService;
  let bookingEvents: BookingEventsService;
  let lprSyncService: LprSyncService;
  let idempotencyCounter: number;

  function nextIdemKey(prefix = 'lpr-test'): string {
    idempotencyCounter += 1;
    return `${prefix}-${idempotencyCounter}`;
  }

  async function signInAndAddVehicle(
    phoneNumber: string,
    plateNumber = 'กข 4829',
  ): Promise<{ cookie: string; userId: string; vehicleId: string }> {
    const otpRes = await request(app.getHttpServer())
      .post('/api/v1/auth/otp-requests')
      .send({ phoneNumber })
      .expect(201);

    const latestOtp = sentOtps[sentOtps.length - 1];
    const sessionRes = await request(app.getHttpServer())
      .post('/api/v1/auth/sessions')
      .send({
        challengeId: otpRes.body.challengeId,
        otpCode: latestOtp.otpCode,
      })
      .expect(201);

    const cookie = extractCookieHeader(sessionRes.headers['set-cookie']);
    const userId = sessionRes.body.user.id as string;

    const vehicleRes = await request(app.getHttpServer())
      .post('/api/v1/vehicles')
      .set('Cookie', cookie)
      .send({
        plateNumber,
        province: 'กรุงเทพมหานคร',
        vehicleType: 'SEDAN',
      })
      .expect(201);

    return {
      cookie,
      userId,
      vehicleId: vehicleRes.body.id as string,
    };
  }

  async function createAndPayBooking(
    cookie: string,
    vehicleId: string,
    options: { lotId?: string; startOffsetMs?: number } = {},
  ): Promise<{
    bookingId: string;
    bookingCode: string;
    backupCode: string;
    backupQrToken: string;
    startTime: string;
    endTime: string;
  }> {
    const lotId = options.lotId ?? SILOM_LOT_ID;
    const startTime = new Date(nowMs + (options.startOffsetMs ?? 0)).toISOString();

    const createRes = await request(app.getHttpServer())
      .post('/api/v1/bookings')
      .set('Cookie', cookie)
      .set('Idempotency-Key', nextIdemKey('create'))
      .send({
        lotId,
        vehicleId,
        startTime,
        packageType: 'HOURS_2',
      })
      .expect(201);

    const paymentId = createRes.body.payment.id as string;
    const confirmRes = await request(app.getHttpServer())
      .post(`/api/v1/sandbox/promptpay/${paymentId}/confirm`)
      .set('Cookie', cookie)
      .send({})
      .expect(200);

    return {
      bookingId: confirmRes.body.booking.id as string,
      bookingCode: confirmRes.body.booking.bookingCode as string,
      backupCode: confirmRes.body.booking.backupCode as string,
      backupQrToken: confirmRes.body.booking.backupQrToken as string,
      startTime: confirmRes.body.booking.startTime as string,
      endTime: confirmRes.body.booking.endTime as string,
    };
  }

  beforeEach(async () => {
    nowMs = Date.parse('2026-06-01T10:00:00.000Z');
    sentOtps = [];
    idempotencyCounter = 0;

    const mockSmsProvider: SmsOtpProvider = {
      sendOtp: vi.fn(async (payload: SendOtpPayload) => {
        sentOtps.push(payload);
      }),
    };

    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(SMS_OTP_PROVIDER)
      .useValue(mockSmsProvider)
      .overrideProvider(IDENTITY_CLOCK)
      .useValue(() => nowMs)
      .overrideProvider(VEHICLES_CLOCK)
      .useValue(() => nowMs)
      .overrideProvider(BOOKING_CLOCK)
      .useValue(() => nowMs)
      .overrideProvider(LPR_SYNC_CLOCK)
      .useValue(() => nowMs)
      .overrideProvider(BOOKING_HOLD_TTL_MS_TOKEN)
      .useValue(5 * 60 * 1000)
      .compile();

    app = moduleRef.createNestApplication({ rawBody: true });
    configureApp(app);
    await app.init();

    slotAvailability = moduleRef.get(SlotAvailabilityService);
    bookingEvents = moduleRef.get(BookingEventsService);
    lprSyncService = moduleRef.get(LprSyncService);
  });

  afterEach(async () => {
    await app.close();
  });

  it('enforces strict per-lot X-Bridge-Api-Key scoping (401 missing/invalid, 403 cross-lot)', async () => {
    // Missing API key -> 401
    const missingRes = await request(app.getHttpServer())
      .get(`/api/v1/lpr-bridges/${SILOM_LOT_ID}/whitelist-jobs`)
      .expect(401);
    expect(missingRes.body.error.code).toBe('UNAUTHORIZED');

    // Invalid API key -> 401
    const invalidRes = await request(app.getHttpServer())
      .get(`/api/v1/lpr-bridges/${SILOM_LOT_ID}/whitelist-jobs`)
      .set('X-Bridge-Api-Key', 'wrong-key-value')
      .expect(401);
    expect(invalidRes.body.error.code).toBe('UNAUTHORIZED');

    // Valid key for Sathorn lot attempting to access Silom lot -> 403 FORBIDDEN
    const crossLotRes = await request(app.getHttpServer())
      .get(`/api/v1/lpr-bridges/${SILOM_LOT_ID}/whitelist-jobs`)
      .set('X-Bridge-Api-Key', SATHORN_BRIDGE_KEY)
      .expect(403);
    expect(crossLotRes.body.error.code).toBe('FORBIDDEN');

    // Correct key for Silom lot -> 200 + updates bridge lastSeenAt heartbeat
    const okRes = await request(app.getHttpServer())
      .get(`/api/v1/lpr-bridges/${SILOM_LOT_ID}/whitelist-jobs?limit=20`)
      .set('X-Bridge-Api-Key', SILOM_BRIDGE_KEY)
      .expect(200);
    expect(okRes.body).toEqual({ data: [] });

    const cred = await lprSyncService.getBridgeCredential(SILOM_LOT_ID);
    expect(cred?.lastSeenAt?.toISOString()).toBe(new Date(nowMs).toISOString());
  });

  it('runs complete lifecycle: booking.paid -> ADD_WHITELIST -> FAILED/SYNCED -> fuzzy ENTRY -> on-time EXIT -> COMPLETED + slot released + REMOVE_WHITELIST', async () => {
    const initialAvail = await slotAvailability.getAvailability(SILOM_LOT_ID);
    const { cookie, vehicleId } = await signInAndAddVehicle('0812345678', 'กข 4829');
    const booking = await createAndPayBooking(cookie, vehicleId);

    // Slot decremented by 1
    const afterBookAvail = await slotAvailability.getAvailability(SILOM_LOT_ID);
    expect(afterBookAvail.availableSlots).toBe(initialAvail.availableSlots - 1);

    // Bridge polls queued whitelist jobs
    const jobsRes = await request(app.getHttpServer())
      .get(`/api/v1/lpr-bridges/${SILOM_LOT_ID}/whitelist-jobs?limit=20`)
      .set('X-Bridge-Api-Key', SILOM_BRIDGE_KEY)
      .expect(200);

    expect(jobsRes.body.data).toHaveLength(1);
    const addJob = jobsRes.body.data[0];
    expect(addJob).toMatchObject({
      bookingId: booking.bookingId,
      lotId: SILOM_LOT_ID,
      plateCompact: 'กข4829',
      action: 'ADD_WHITELIST',
      status: 'QUEUED',
      retryCount: 0,
    });

    // Bridge reports transient FAILED first -> increments retryCount & marks booking FAILED
    const failAck = await request(app.getHttpServer())
      .patch(`/api/v1/lpr-bridges/${SILOM_LOT_ID}/whitelist-jobs/${addJob.id}`)
      .set('X-Bridge-Api-Key', SILOM_BRIDGE_KEY)
      .send({ status: 'FAILED', errorMessage: 'camera busy' })
      .expect(200);
    expect(failAck.body).toMatchObject({
      id: addJob.id,
      status: 'FAILED',
      retryCount: 1,
      errorMessage: 'camera busy',
    });

    // Bridge retries and ACKs SYNCED
    nowMs += 3_000;
    const syncAck = await request(app.getHttpServer())
      .patch(`/api/v1/lpr-bridges/${SILOM_LOT_ID}/whitelist-jobs/${addJob.id}`)
      .set('X-Bridge-Api-Key', SILOM_BRIDGE_KEY)
      .send({ status: 'SYNCED' })
      .expect(200);
    expect(syncAck.body).toMatchObject({
      id: addJob.id,
      status: 'SYNCED',
      syncedAt: new Date(nowMs).toISOString(),
    });

    // Booking pass now reflects SYNCED status
    const passAfterSync = await request(app.getHttpServer())
      .get(`/api/v1/bookings/${booking.bookingId}`)
      .set('Cookie', cookie)
      .expect(200);
    expect(passAfterSync.body.lprSyncStatus).toBe('SYNCED');
    expect(passAfterSync.body.syncedAt).toBe(new Date(nowMs).toISOString());

    // Camera ENTRY event with 1-char Thai OCR confusion ('ถข4829' -> 'กข4829')
    nowMs += 5 * 60_000;
    const entryRes = await request(app.getHttpServer())
      .post(`/api/v1/lpr-bridges/${SILOM_LOT_ID}/events`)
      .set('X-Bridge-Api-Key', SILOM_BRIDGE_KEY)
      .send({
        eventId: 'evt-entry-001',
        direction: 'ENTRY',
        plateRead: 'ถข4829',
        confidence: 0.93,
        capturedAt: new Date(nowMs).toISOString(),
      })
      .expect(200);

    expect(entryRes.body).toMatchObject({
      matchedBookingId: booking.bookingId,
      allowGateOpen: true,
      reason: 'WHITELIST_OK',
      bookingStatus: 'ACTIVE_IN_LOT',
      matchType: 'FUZZY',
    });

    // Replaying same eventId returns idempotent cached result
    const replayEntryRes = await request(app.getHttpServer())
      .post(`/api/v1/lpr-bridges/${SILOM_LOT_ID}/events`)
      .set('X-Bridge-Api-Key', SILOM_BRIDGE_KEY)
      .send({
        eventId: 'evt-entry-001',
        direction: 'ENTRY',
        plateRead: 'ถข4829',
        confidence: 0.93,
        capturedAt: new Date(nowMs).toISOString(),
      })
      .expect(200);
    expect(replayEntryRes.body).toEqual(entryRes.body);

    // Vehicle is now marked lprVerified = true
    const vehiclesRes = await request(app.getHttpServer())
      .get('/api/v1/vehicles')
      .set('Cookie', cookie)
      .expect(200);
    expect(vehiclesRes.body.data[0].lprVerified).toBe(true);

    // Camera EXIT event within endTime + 10 min exit buffer (2h05m after start)
    nowMs = Date.parse(booking.endTime) + 5 * 60_000;
    const exitRes = await request(app.getHttpServer())
      .post(`/api/v1/lpr-bridges/${SILOM_LOT_ID}/events`)
      .set('X-Bridge-Api-Key', SILOM_BRIDGE_KEY)
      .send({
        eventId: 'evt-exit-001',
        direction: 'EXIT',
        plateRead: 'กข4829',
        confidence: 0.98,
        capturedAt: new Date(nowMs).toISOString(),
      })
      .expect(200);

    expect(exitRes.body).toMatchObject({
      matchedBookingId: booking.bookingId,
      allowGateOpen: true,
      reason: 'WHITELIST_OK',
      bookingStatus: 'COMPLETED',
      matchType: 'EXACT',
    });

    // Slot released back to initial value
    const afterExitAvail = await slotAvailability.getAvailability(SILOM_LOT_ID);
    expect(afterExitAvail.availableSlots).toBe(initialAvail.availableSlots);

    // REMOVE_WHITELIST job is queued automatically
    const removeJobsRes = await request(app.getHttpServer())
      .get(`/api/v1/lpr-bridges/${SILOM_LOT_ID}/whitelist-jobs?limit=20`)
      .set('X-Bridge-Api-Key', SILOM_BRIDGE_KEY)
      .expect(200);
    expect(removeJobsRes.body.data).toHaveLength(1);
    expect(removeJobsRes.body.data[0]).toMatchObject({
      bookingId: booking.bookingId,
      plateCompact: 'กข4829',
      action: 'REMOVE_WHITELIST',
      status: 'QUEUED',
    });
  });

  it('passes through walk-in vehicles non-intrusively while updating availableSlotsSnapshot', async () => {
    const res = await request(app.getHttpServer())
      .post(`/api/v1/lpr-bridges/${SILOM_LOT_ID}/events`)
      .set('X-Bridge-Api-Key', SILOM_BRIDGE_KEY)
      .send({
        eventId: 'evt-walkin-001',
        direction: 'ENTRY',
        plateRead: 'ฮฮ9999',
        confidence: 0.95,
        capturedAt: new Date(nowMs).toISOString(),
        availableSlotsSnapshot: 12,
      })
      .expect(200);

    expect(res.body).toMatchObject({
      matchedBookingId: null,
      allowGateOpen: false,
      reason: 'WALK_IN_PASS_THROUGH',
    });

    const avail = await slotAvailability.getAvailability(SILOM_LOT_ID);
    expect(avail.availableSlots).toBe(12);
  });

  it('detects unpaid OVERSTAY on late exit, emits booking.overstay_detected, then clears exit after overstay payment', async () => {
    const overstayEvents: BookingOverstayDetectedEvent[] = [];
    const sub = bookingEvents.on('booking.overstay_detected', (evt) => {
      overstayEvents.push(evt);
    });

    try {
      const { cookie, vehicleId } = await signInAndAddVehicle('0822223333', 'กข 5555');
      const booking = await createAndPayBooking(cookie, vehicleId);

      // Driver enters on time
      await request(app.getHttpServer())
        .post(`/api/v1/lpr-bridges/${SILOM_LOT_ID}/events`)
        .set('X-Bridge-Api-Key', SILOM_BRIDGE_KEY)
        .send({
          eventId: 'evt-overstay-entry',
          direction: 'ENTRY',
          plateRead: 'กข5555',
          confidence: 0.99,
          capturedAt: new Date(nowMs + 2 * 60_000).toISOString(),
        })
        .expect(200);

      // Driver attempts exit 40 minutes after endTime (past 10m exit buffer)
      nowMs = Date.parse(booking.endTime) + 40 * 60_000;
      const blockedExit = await request(app.getHttpServer())
        .post(`/api/v1/lpr-bridges/${SILOM_LOT_ID}/events`)
        .set('X-Bridge-Api-Key', SILOM_BRIDGE_KEY)
        .send({
          eventId: 'evt-overstay-exit-1',
          direction: 'EXIT',
          plateRead: 'กข5555',
          confidence: 0.99,
          capturedAt: new Date(nowMs).toISOString(),
        })
        .expect(200);

      expect(blockedExit.body).toMatchObject({
        matchedBookingId: booking.bookingId,
        allowGateOpen: false,
        reason: 'OVERSTAY_UNPAID',
        bookingStatus: 'OVERSTAY',
      });
      expect(overstayEvents).toHaveLength(1);
      expect(overstayEvents[0].overstayHours).toBe(1);
      expect(overstayEvents[0].overstayAmount).toBe(30);

      // Driver pays overstay bill via PromptPay
      const overstayPayRes = await request(app.getHttpServer())
        .post(`/api/v1/bookings/${booking.bookingId}/overstay-payments`)
        .set('Cookie', cookie)
        .set('Idempotency-Key', nextIdemKey('overstay'))
        .send({})
        .expect(201);

      await request(app.getHttpServer())
        .post(`/api/v1/sandbox/promptpay/${overstayPayRes.body.payment.id}/confirm`)
        .set('Cookie', cookie)
        .send({})
        .expect(200);

      // EXTEND_WHITELIST job is queued for bridge
      const jobsRes = await request(app.getHttpServer())
        .get(`/api/v1/lpr-bridges/${SILOM_LOT_ID}/whitelist-jobs?limit=20`)
        .set('X-Bridge-Api-Key', SILOM_BRIDGE_KEY)
        .expect(200);
      expect(
        jobsRes.body.data.some(
          (job: { action: string }) => job.action === 'EXTEND_WHITELIST',
        ),
      ).toBe(true);

      // Driver retries EXIT -> gate opens & booking completes
      nowMs += 60_000;
      const clearedExit = await request(app.getHttpServer())
        .post(`/api/v1/lpr-bridges/${SILOM_LOT_ID}/events`)
        .set('X-Bridge-Api-Key', SILOM_BRIDGE_KEY)
        .send({
          eventId: 'evt-overstay-exit-2',
          direction: 'EXIT',
          plateRead: 'กข5555',
          confidence: 0.99,
          capturedAt: new Date(nowMs).toISOString(),
        })
        .expect(200);

      expect(clearedExit.body).toMatchObject({
        matchedBookingId: booking.bookingId,
        allowGateOpen: true,
        reason: 'WHITELIST_OK',
        bookingStatus: 'COMPLETED',
      });
    } finally {
      sub.unsubscribe();
    }
  });

  it('queues REMOVE+ADD on vehicle switch and EXTEND on booking extension', async () => {
    const { cookie, vehicleId: car1Id } = await signInAndAddVehicle(
      '0833334444',
      'กข 1111',
    );
    const car2Res = await request(app.getHttpServer())
      .post('/api/v1/vehicles')
      .set('Cookie', cookie)
      .send({
        plateNumber: '1กก 2222',
        province: 'กรุงเทพมหานคร',
        vehicleType: 'EV',
      })
      .expect(201);
    const car2Id = car2Res.body.id as string;

    // Book starting 45 minutes in the future so vehicle switch window is open
    const booking = await createAndPayBooking(cookie, car1Id, {
      startOffsetMs: 45 * 60_000,
    });

    // Sync initial ADD_WHITELIST first
    const initialJobs = await request(app.getHttpServer())
      .get(`/api/v1/lpr-bridges/${SILOM_LOT_ID}/whitelist-jobs`)
      .set('X-Bridge-Api-Key', SILOM_BRIDGE_KEY)
      .expect(200);
    await request(app.getHttpServer())
      .patch(`/api/v1/lpr-bridges/${SILOM_LOT_ID}/whitelist-jobs/${initialJobs.body.data[0].id}`)
      .set('X-Bridge-Api-Key', SILOM_BRIDGE_KEY)
      .send({ status: 'SYNCED' })
      .expect(200);

    // Switch vehicle to car2
    await request(app.getHttpServer())
      .patch(`/api/v1/bookings/${booking.bookingId}`)
      .set('Cookie', cookie)
      .send({ vehicleId: car2Id })
      .expect(200);

    const switchJobsRes = await request(app.getHttpServer())
      .get(`/api/v1/lpr-bridges/${SILOM_LOT_ID}/whitelist-jobs`)
      .set('X-Bridge-Api-Key', SILOM_BRIDGE_KEY)
      .expect(200);

    expect(
      switchJobsRes.body.data.map(
        (j: { action: string; plateCompact: string }) => [
          j.action,
          j.plateCompact,
        ],
      ),
    ).toEqual([
      ['REMOVE_WHITELIST', 'กข1111'],
      ['ADD_WHITELIST', '1กก2222'],
    ]);

    // Extend booking by +1h
    const extRes = await request(app.getHttpServer())
      .post(`/api/v1/bookings/${booking.bookingId}/extensions`)
      .set('Cookie', cookie)
      .set('Idempotency-Key', nextIdemKey('ext'))
      .send({ additionalHours: 1 })
      .expect(201);

    await request(app.getHttpServer())
      .post(`/api/v1/sandbox/promptpay/${extRes.body.payment.id}/confirm`)
      .set('Cookie', cookie)
      .send({})
      .expect(200);

    const allQueuedRes = await request(app.getHttpServer())
      .get(`/api/v1/lpr-bridges/${SILOM_LOT_ID}/whitelist-jobs`)
      .set('X-Bridge-Api-Key', SILOM_BRIDGE_KEY)
      .expect(200);

    expect(
      allQueuedRes.body.data.some(
        (j: { action: string; plateCompact: string }) =>
          j.action === 'EXTEND_WHITELIST' && j.plateCompact === '1กก2222',
      ),
    ).toBe(true);

    // Cross-lot PATCH against another lot's job returns 404 JOB_NOT_FOUND
    const silomJobId = allQueuedRes.body.data[0].id as string;
    const crossPatch = await request(app.getHttpServer())
      .patch(`/api/v1/lpr-bridges/${SATHORN_LOT_ID}/whitelist-jobs/${silomJobId}`)
      .set('X-Bridge-Api-Key', SATHORN_BRIDGE_KEY)
      .send({ status: 'SYNCED' })
      .expect(404);
    expect(crossPatch.body.error.code).toBe('JOB_NOT_FOUND');
  });

  it('queues REMOVE_WHITELIST when booking.expired is emitted', async () => {
    const { cookie, vehicleId } = await signInAndAddVehicle(
      '0866667777',
      'กข 3210',
    );
    const booking = await createAndPayBooking(cookie, vehicleId);

    // Sync the initial ADD_WHITELIST job first
    const addJobs = await request(app.getHttpServer())
      .get(`/api/v1/lpr-bridges/${SILOM_LOT_ID}/whitelist-jobs`)
      .set('X-Bridge-Api-Key', SILOM_BRIDGE_KEY)
      .expect(200);
    await request(app.getHttpServer())
      .patch(`/api/v1/lpr-bridges/${SILOM_LOT_ID}/whitelist-jobs/${addJobs.body.data[0].id}`)
      .set('X-Bridge-Api-Key', SILOM_BRIDGE_KEY)
      .send({ status: 'SYNCED' })
      .expect(200);

    // Emit booking.expired (e.g. grace period expired)
    bookingEvents.emit({
      type: 'booking.expired',
      reason: 'GRACE_EXPIRED',
      occurredAt: new Date(nowMs + 25 * 60_000),
      booking: {
        id: booking.bookingId as never,
        bookingCode: booking.bookingCode,
        userId: 'user-1' as never,
        lotId: SILOM_LOT_ID,
        lotName: 'อาคารสีลม พาร์ค ทาวเวอร์ (เกรด B)',
        lotAreaName: 'สีลม – สาทร',
        lotLat: 13.7289,
        lotLng: 100.5342,
        lotHourlyRate: 30,
        vehicleId: vehicleId as never,
        plateSnapshot: 'กข 3210',
        plateCompact: 'กข3210',
        province: 'กรุงเทพมหานคร',
        zoneLabel: 'โซน B ชั้น 2',
        packageType: 'HOURS_2',
        durationHours: 2,
        startTime: new Date(booking.startTime),
        endTime: new Date(booking.endTime),
        graceUntil: new Date(Date.parse(booking.startTime) + 20 * 60_000),
        holdExpiresAt: new Date(nowMs + 5 * 60_000),
        enteredAt: null,
        exitedAt: null,
        baseAmount: 60,
        bookingFee: 0,
        extendedAmount: 0,
        overstayAmount: 0,
        status: 'EXPIRED',
        backupQrToken: booking.backupQrToken,
        backupCode: booking.backupCode,
        lprSyncStatus: 'SYNCED',
        syncedAt: new Date(nowMs),
        createdAt: new Date(nowMs),
        updatedAt: new Date(nowMs),
      },
    });

    const queuedRes = await request(app.getHttpServer())
      .get(`/api/v1/lpr-bridges/${SILOM_LOT_ID}/whitelist-jobs`)
      .set('X-Bridge-Api-Key', SILOM_BRIDGE_KEY)
      .expect(200);
    expect(queuedRes.body.data).toHaveLength(1);
    expect(queuedRes.body.data[0]).toMatchObject({
      bookingId: booking.bookingId,
      plateCompact: 'กข3210',
      action: 'REMOVE_WHITELIST',
      status: 'QUEUED',
    });
  });

  it('verifies Backup QR / 7-digit code for ENTRY and EXIT and blocks replay after COMPLETED', async () => {
    const { cookie, vehicleId } = await signInAndAddVehicle('0844445555', 'กข 7777');
    const booking = await createAndPayBooking(cookie, vehicleId);

    // Wrong lot rejected
    const wrongLotRes = await request(app.getHttpServer())
      .post(`/api/v1/lpr-bridges/${SATHORN_LOT_ID}/backup-verifications`)
      .set('X-Bridge-Api-Key', SATHORN_BRIDGE_KEY)
      .send({ tokenOrCode: booking.backupCode, direction: 'ENTRY' })
      .expect(200);
    expect(wrongLotRes.body).toMatchObject({
      valid: false,
      allowGateOpen: false,
      reason: 'WRONG_LOT',
    });

    // Valid ENTRY using 7-digit backupCode
    const entryVerify = await request(app.getHttpServer())
      .post(`/api/v1/lpr-bridges/${SILOM_LOT_ID}/backup-verifications`)
      .set('X-Bridge-Api-Key', SILOM_BRIDGE_KEY)
      .send({ tokenOrCode: booking.backupCode, direction: 'ENTRY' })
      .expect(200);
    expect(entryVerify.body).toEqual({
      valid: true,
      bookingCode: booking.bookingCode,
      plateNumber: 'กข 7777',
      allowGateOpen: true,
      reason: 'BACKUP_VERIFIED',
    });

    // Duplicate ENTRY rejected
    const dupEntry = await request(app.getHttpServer())
      .post(`/api/v1/lpr-bridges/${SILOM_LOT_ID}/backup-verifications`)
      .set('X-Bridge-Api-Key', SILOM_BRIDGE_KEY)
      .send({ tokenOrCode: booking.backupQrToken, direction: 'ENTRY' })
      .expect(200);
    expect(dupEntry.body).toMatchObject({
      valid: false,
      allowGateOpen: false,
      reason: 'ALREADY_ENTERED',
    });

    // Valid EXIT using backupQrToken
    const exitVerify = await request(app.getHttpServer())
      .post(`/api/v1/lpr-bridges/${SILOM_LOT_ID}/backup-verifications`)
      .set('X-Bridge-Api-Key', SILOM_BRIDGE_KEY)
      .send({ tokenOrCode: booking.backupQrToken, direction: 'EXIT' })
      .expect(200);
    expect(exitVerify.body).toEqual({
      valid: true,
      bookingCode: booking.bookingCode,
      plateNumber: 'กข 7777',
      allowGateOpen: true,
      reason: 'BACKUP_VERIFIED',
    });

    // Replay after COMPLETED strictly blocked
    const replayClosed = await request(app.getHttpServer())
      .post(`/api/v1/lpr-bridges/${SILOM_LOT_ID}/backup-verifications`)
      .set('X-Bridge-Api-Key', SILOM_BRIDGE_KEY)
      .send({ tokenOrCode: booking.backupCode, direction: 'ENTRY' })
      .expect(200);
    expect(replayClosed.body).toMatchObject({
      valid: false,
      allowGateOpen: false,
      reason: 'BOOKING_ALREADY_CLOSED',
    });
  });

  it('supports dev LPR simulator sync-now & trigger-event and blocks them when NODE_ENV=production', async () => {
    const { cookie, vehicleId } = await signInAndAddVehicle('0855556666', 'กข 8888');
    const booking = await createAndPayBooking(cookie, vehicleId);

    // Sync queued whitelist jobs via simulator
    const syncRes = await request(app.getHttpServer())
      .post(`/api/v1/sandbox/lpr-simulator/${SILOM_LOT_ID}/sync-now`)
      .set('Cookie', cookie)
      .send({})
      .expect(200);
    expect(syncRes.body.syncedCount).toBe(1);
    expect(syncRes.body.jobs[0].status).toBe('SYNCED');

    // Trigger ENTRY via simulator
    const simEntry = await request(app.getHttpServer())
      .post(`/api/v1/sandbox/lpr-simulator/${SILOM_LOT_ID}/trigger-event`)
      .set('Cookie', cookie)
      .send({ bookingId: booking.bookingId, direction: 'ENTRY' })
      .expect(200);
    expect(simEntry.body).toMatchObject({
      matchedBookingId: booking.bookingId,
      allowGateOpen: true,
      reason: 'WHITELIST_OK',
      bookingStatus: 'ACTIVE_IN_LOT',
    });

    // Trigger simulated OVERSTAY via simulator
    const simOverstay = await request(app.getHttpServer())
      .post(`/api/v1/sandbox/lpr-simulator/${SILOM_LOT_ID}/trigger-event`)
      .set('Cookie', cookie)
      .send({
        bookingId: booking.bookingId,
        direction: 'EXIT',
        simulateOverstay: true,
      })
      .expect(200);
    expect(simOverstay.body).toMatchObject({
      matchedBookingId: booking.bookingId,
      allowGateOpen: false,
      reason: 'OVERSTAY_UNPAID',
      bookingStatus: 'OVERSTAY',
    });

    // Verify simulator is disabled in production
    const prevEnv = process.env.NODE_ENV;
    process.env.NODE_ENV = 'production';
    try {
      await request(app.getHttpServer())
        .post(`/api/v1/sandbox/lpr-simulator/${SILOM_LOT_ID}/sync-now`)
        .set('Cookie', cookie)
        .send({})
        .expect(404);
    } finally {
      process.env.NODE_ENV = prevEnv;
    }
  });
});
