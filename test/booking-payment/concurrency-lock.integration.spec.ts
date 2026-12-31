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
import type { BookingDomainEvent } from '../../src/modules/booking-payment/booking-payment.types.js';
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

describe('Booking Concurrency Lock, Hold Expiry & Vehicle Delete Guard', () => {
  let app: INestApplication<App>;
  let sentOtps: SendOtpPayload[];
  let nowMs: number;
  let slotAvailability: SlotAvailabilityService;
  let bookingEvents: BookingEventsService;
  let receivedEvents: BookingDomainEvent[];

  async function signInAndCreateCar(
    phoneNumber: string,
    plateNumber: string,
  ): Promise<{ cookie: string; vehicleId: string }> {
    const otpRes = await request(app.getHttpServer())
      .post('/api/v1/auth/otp-requests')
      .send({ phoneNumber })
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
      .send({
        plateNumber,
        province: 'กรุงเทพมหานคร',
        vehicleType: 'SEDAN',
      })
      .expect(201);

    return { cookie, vehicleId: carRes.body.id as string };
  }

  beforeEach(async () => {
    nowMs = Date.parse('2026-06-01T10:00:00.000Z');
    sentOtps = [];
    receivedEvents = [];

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
      .overrideProvider(BOOKING_HOLD_TTL_MS_TOKEN)
      .useValue(60)
      .compile();

    app = moduleRef.createNestApplication({ rawBody: true });
    configureApp(app);
    await app.init();

    slotAvailability = moduleRef.get(SlotAvailabilityService);
    bookingEvents = moduleRef.get(BookingEventsService);
    bookingEvents.events$.subscribe((ev) => receivedEvents.push(ev));
  });

  afterEach(async () => {
    await app.close();
  });

  it('allows exactly 1 booking out of 10 concurrent requests racing for the last 1 slot', async () => {
    const lotsRes = await request(app.getHttpServer())
      .get('/api/v1/parking-lots')
      .expect(200);
    const targetLot = lotsRes.body.data[0] as { id: string };

    // Set lot to exactly 1 remaining slot
    await slotAvailability.setAvailableSlots(targetLot.id, 1);

    const { cookie, vehicleId } = await signInAndCreateCar(
      '0811000001',
      'กข 1001',
    );
    const startTime = new Date(nowMs + 60 * 60 * 1000).toISOString();

    const results = await Promise.all(
      Array.from({ length: 10 }, (_, idx) =>
        request(app.getHttpServer())
          .post('/api/v1/bookings')
          .set('Cookie', cookie)
          .set('Idempotency-Key', `race-key-${idx}`)
          .send({
            lotId: targetLot.id,
            vehicleId,
            startTime,
            packageType: 'HOURS_2',
          }),
      ),
    );

    const created = results.filter((r) => r.status === 201);
    const conflicts = results.filter((r) => r.status === 409);

    expect(created).toHaveLength(1);
    expect(conflicts).toHaveLength(9);
    for (const conflict of conflicts) {
      expect(conflict.body.error.code).toBe('SLOT_UNAVAILABLE');
    }

    const avail = await slotAvailability.getAvailability(targetLot.id);
    expect(avail.availableSlots).toBe(0);
    expect(avail.availabilityStatus).toBe('FULL');
  });

  it('expires unpaid HOLD after hold TTL, releases slot +1, and enforces 409 VEHICLE_HAS_ACTIVE_BOOKING', async () => {
    const lotsRes = await request(app.getHttpServer())
      .get('/api/v1/parking-lots')
      .expect(200);
    const targetLot = lotsRes.body.data[0] as { id: string };
    await slotAvailability.setAvailableSlots(targetLot.id, 5);

    const { cookie, vehicleId } = await signInAndCreateCar(
      '0811000002',
      'กข 2002',
    );

    const createRes = await request(app.getHttpServer())
      .post('/api/v1/bookings')
      .set('Cookie', cookie)
      .set('Idempotency-Key', 'hold-expire-key-1')
      .send({
        lotId: targetLot.id,
        vehicleId,
        startTime: new Date(nowMs + 60 * 60 * 1000).toISOString(),
        packageType: 'HOURS_2',
      })
      .expect(201);

    const bookingId = createRes.body.booking.id as string;
    const paymentId = createRes.body.payment.id as string;

    expect((await slotAvailability.getAvailability(targetLot.id)).availableSlots).toBe(
      4,
    );

    // Deleting vehicle while booking is HOLD must be blocked with 409 VEHICLE_HAS_ACTIVE_BOOKING
    const deleteBlocked = await request(app.getHttpServer())
      .delete(`/api/v1/vehicles/${vehicleId}`)
      .set('Cookie', cookie)
      .expect(409);
    expect(deleteBlocked.body.error.code).toBe('VEHICLE_HAS_ACTIVE_BOOKING');

    // Wait for short hold TTL timer (60ms) to fire
    nowMs += 100;
    await new Promise((resolve) => setTimeout(resolve, 120));

    // Slot must be restored back to 5
    expect((await slotAvailability.getAvailability(targetLot.id)).availableSlots).toBe(
      5,
    );

    const passRes = await request(app.getHttpServer())
      .get(`/api/v1/bookings/${bookingId}`)
      .set('Cookie', cookie)
      .expect(200);
    expect(passRes.body.status).toBe('EXPIRED');

    const payRes = await request(app.getHttpServer())
      .get(`/api/v1/payments/${paymentId}`)
      .set('Cookie', cookie)
      .expect(200);
    expect(payRes.body.status).toBe('EXPIRED');

    expect(receivedEvents.some((e) => e.type === 'booking.expired')).toBe(true);

    // Now that the hold expired, deleting the vehicle succeeds (204)
    await request(app.getHttpServer())
      .delete(`/api/v1/vehicles/${vehicleId}`)
      .set('Cookie', cookie)
      .expect(204);
  });
});
