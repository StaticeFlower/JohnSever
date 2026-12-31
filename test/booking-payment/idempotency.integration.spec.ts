import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { AppModule } from '../../src/app.module.js';
import { configureApp } from '../../src/common/app-setup.js';
import {
  BOOKING_CLOCK,
  IDEMPOTENCY_STORE,
} from '../../src/modules/booking-payment/booking-payment.constants.js';
import {
  IdempotencyService,
  InMemoryIdempotencyStore,
} from '../../src/modules/booking-payment/idempotency.service.js';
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
import { VEHICLES_CLOCK } from '../../src/modules/vehicles/vehicles.constants.js';

function extractCookie(setCookie: string[] | string | undefined): string {
  const headers = Array.isArray(setCookie)
    ? setCookie
    : setCookie
      ? [setCookie]
      : [];
  const found = headers.find((h) => h.startsWith(`${SESSION_COOKIE_NAME}=`));
  if (!found) {
    throw new Error('Missing session cookie');
  }
  return found.split(';')[0];
}

describe('Booking Payment Idempotency (/api/v1/bookings)', () => {
  let app: INestApplication<App>;
  let sentOtps: SendOtpPayload[];
  let nowMs: number;
  let slotAvailability: SlotAvailabilityService;
  let idempotencyService: IdempotencyService;
  let idempotencyStore: InMemoryIdempotencyStore;

  async function signInAndCreateCar(): Promise<{
    cookie: string;
    vehicleId: string;
    lotId: string;
  }> {
    const otpRes = await request(app.getHttpServer())
      .post('/api/v1/auth/otp-requests')
      .send({ phoneNumber: '0822223333' })
      .expect(201);
    const otp = sentOtps[sentOtps.length - 1].otpCode;
    const sessRes = await request(app.getHttpServer())
      .post('/api/v1/auth/sessions')
      .send({ challengeId: otpRes.body.challengeId, otpCode: otp })
      .expect(201);
    const cookie = extractCookie(sessRes.headers['set-cookie']);

    const carRes = await request(app.getHttpServer())
      .post('/api/v1/vehicles')
      .set('Cookie', cookie)
      .send({ plateNumber: 'กข 4829', province: 'กรุงเทพมหานคร' })
      .expect(201);

    const lotsRes = await request(app.getHttpServer())
      .get('/api/v1/parking-lots')
      .expect(200);

    return {
      cookie,
      vehicleId: carRes.body.id as string,
      lotId: lotsRes.body.data[0].id as string,
    };
  }

  beforeEach(async () => {
    nowMs = Date.parse('2026-06-01T10:00:00.000Z');
    sentOtps = [];

    const mockSms: SmsOtpProvider = {
      sendOtp: vi.fn(async (payload: SendOtpPayload) => {
        sentOtps.push(payload);
      }),
    };

    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(SMS_OTP_PROVIDER)
      .useValue(mockSms)
      .overrideProvider(IDENTITY_CLOCK)
      .useValue(() => nowMs)
      .overrideProvider(VEHICLES_CLOCK)
      .useValue(() => nowMs)
      .overrideProvider(BOOKING_CLOCK)
      .useValue(() => nowMs)
      .compile();

    app = moduleRef.createNestApplication({ rawBody: true });
    configureApp(app);
    await app.init();

    slotAvailability = moduleRef.get(SlotAvailabilityService);
    idempotencyService = moduleRef.get(IdempotencyService);
    idempotencyStore = moduleRef.get(IDEMPOTENCY_STORE);
  });

  afterEach(async () => {
    await app.close();
  });

  it('requires Idempotency-Key header (400), replays identical response, and rejects mismatched payload (422)', async () => {
    const { cookie, vehicleId, lotId } = await signInAndCreateCar();
    await slotAvailability.setAvailableSlots(lotId, 10);

    const body = {
      lotId,
      vehicleId,
      startTime: new Date(nowMs + 60 * 60 * 1000).toISOString(),
      packageType: 'HOURS_2',
    };

    // Missing Idempotency-Key -> 400 IDEMPOTENCY_KEY_REQUIRED
    const missingKey = await request(app.getHttpServer())
      .post('/api/v1/bookings')
      .set('Cookie', cookie)
      .send(body)
      .expect(400);
    expect(missingKey.body.error.code).toBe('IDEMPOTENCY_KEY_REQUIRED');

    // First call succeeds and decrements slot once (10 -> 9)
    const first = await request(app.getHttpServer())
      .post('/api/v1/bookings')
      .set('Cookie', cookie)
      .set('Idempotency-Key', 'idem-book-1')
      .send(body)
      .expect(201);

    expect((await slotAvailability.getAvailability(lotId)).availableSlots).toBe(
      9,
    );

    // Replay with identical key and payload returns identical booking/payment without decrementing slot again
    const replay = await request(app.getHttpServer())
      .post('/api/v1/bookings')
      .set('Cookie', cookie)
      .set('Idempotency-Key', 'idem-book-1')
      .send(body)
      .expect(201);

    expect(replay.body).toEqual(first.body);
    expect((await slotAvailability.getAvailability(lotId)).availableSlots).toBe(
      9,
    );

    // Reusing same key with different payload -> 422 IDEMPOTENCY_KEY_REUSED
    const mismatch = await request(app.getHttpServer())
      .post('/api/v1/bookings')
      .set('Cookie', cookie)
      .set('Idempotency-Key', 'idem-book-1')
      .send({ ...body, packageType: 'HOURS_3' })
      .expect(422);
    expect(mismatch.body.error.code).toBe('IDEMPOTENCY_KEY_REUSED');
  });

  it('rejects concurrent in-flight duplicate key with 409 IDEMPOTENCY_IN_FLIGHT and releases key on error', async () => {
    let releaseFirst!: () => void;
    const gate = new Promise<void>((resolve) => {
      releaseFirst = resolve;
    });

    const firstCall = idempotencyService.claimOrReplay(
      'in-flight-key',
      'user-1',
      'POST:/api/v1/bookings',
      { a: 1, b: 2 },
      async () => {
        await gate;
        return { statusCode: 201, data: { ok: true } };
      },
    );

    // Second concurrent call while first is IN_PROGRESS -> 409 IDEMPOTENCY_IN_FLIGHT
    await expect(
      idempotencyService.claimOrReplay(
        'in-flight-key',
        'user-1',
        'POST:/api/v1/bookings',
        { b: 2, a: 1 },
        async () => ({ statusCode: 201, data: { ok: false } }),
      ),
    ).rejects.toMatchObject({ code: 'IDEMPOTENCY_IN_FLIGHT' });

    releaseFirst();
    const settled = await firstCall;
    expect(settled.data).toEqual({ ok: true });
    expect(settled.replayed).toBe(false);

    // Failed work releases the key so a subsequent call can succeed
    await expect(
      idempotencyService.claimOrReplay(
        'retry-after-fail',
        'user-1',
        'POST:/api/v1/bookings',
        { x: 1 },
        async () => {
          throw new Error('transient error');
        },
      ),
    ).rejects.toThrow('transient error');

    const retried = await idempotencyService.claimOrReplay(
      'retry-after-fail',
      'user-1',
      'POST:/api/v1/bookings',
      { x: 1 },
      async () => ({ statusCode: 201, data: { recovered: true } }),
    );
    expect(retried.data).toEqual({ recovered: true });
    expect(idempotencyStore).toBeDefined();
  });
});
