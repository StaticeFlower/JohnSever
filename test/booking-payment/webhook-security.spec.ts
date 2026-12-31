import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { AppModule } from '../../src/app.module.js';
import { configureApp } from '../../src/common/app-setup.js';
import { BookingEventsService } from '../../src/modules/booking-payment/booking-events.service.js';
import {
  BOOKING_CLOCK,
  BOOKING_STORE,
  PROMPTPAY_PROVIDER,
} from '../../src/modules/booking-payment/booking-payment.constants.js';
import type { BookingDomainEvent } from '../../src/modules/booking-payment/booking-payment.types.js';
import {
  calculateOverstayAt,
  calculatePackagePricing,
} from '../../src/modules/booking-payment/booking-payment.utils.js';
import type { BookingStore } from '../../src/modules/booking-payment/booking.store.js';
import {
  buildEmvCoPromptPayPayload,
  type PromptPayProvider,
} from '../../src/modules/booking-payment/providers/promptpay.provider.js';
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

describe('Booking Pricing, Overstay Calculator, HMAC Webhook & Full Lifecycle', () => {
  let app: INestApplication<App>;
  let sentOtps: SendOtpPayload[];
  let nowMs: number;
  let promptPayProvider: PromptPayProvider;
  let bookingEvents: BookingEventsService;
  let bookingStore: BookingStore;
  let receivedEvents: BookingDomainEvent[];

  async function signIn(phoneNumber: string): Promise<string> {
    const otpRes = await request(app.getHttpServer())
      .post('/api/v1/auth/otp-requests')
      .send({ phoneNumber })
      .expect(201);
    const otp = sentOtps[sentOtps.length - 1].otpCode;
    const sessRes = await request(app.getHttpServer())
      .post('/api/v1/auth/sessions')
      .send({ challengeId: otpRes.body.challengeId, otpCode: otp })
      .expect(201);
    return extractCookie(sessRes.headers['set-cookie']);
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
      .compile();

    app = moduleRef.createNestApplication({ rawBody: true });
    configureApp(app);
    await app.init();

    promptPayProvider = moduleRef.get(PROMPTPAY_PROVIDER);
    bookingEvents = moduleRef.get(BookingEventsService);
    bookingStore = moduleRef.get(BOOKING_STORE);
    bookingEvents.events$.subscribe((ev) => receivedEvents.push(ev));
  });

  afterEach(async () => {
    await app.close();
  });

  it('computes package pricing, EMVCo QR payloads, and overstay rounding accurately', () => {
    const lot = {
      hourlyRate: 30,
      minBookHours: 2,
      dayPassRate: 150,
      freeBookingFee: true,
    };

    expect(calculatePackagePricing(lot, 'HOURS_2')).toEqual({
      durationHours: 2,
      baseAmount: 60,
      bookingFee: 0,
    });
    expect(calculatePackagePricing(lot, 'HOURS_3')).toEqual({
      durationHours: 3,
      baseAmount: 90,
      bookingFee: 0,
    });
    expect(calculatePackagePricing(lot, 'DAY_PASS')).toEqual({
      durationHours: 12,
      baseAmount: 150,
      bookingFee: 0,
    });
    expect(
      calculatePackagePricing({ ...lot, dayPassRate: null }, 'DAY_PASS'),
    ).toBeNull();

    const qr = buildEmvCoPromptPayPayload(60, 'JH-2606-849');
    expect(qr.startsWith('000201010212')).toBe(true);
    expect(qr).toContain('540560.00');
    expect(qr).toMatch(/6304[A-F0-9]{4}$/);

    const endMs = Date.parse('2026-06-01T12:00:00.000Z');
    const baseBooking = {
      endTime: new Date(endMs),
      lotHourlyRate: 30,
      status: 'ACTIVE_IN_LOT' as const,
    };

    // Within 10-minute exit buffer -> 0 overstay
    expect(calculateOverstayAt(baseBooking, endMs + 10 * 60 * 1000)).toMatchObject({
      overstayHours: 0,
      amount: 0,
    });
    // 1 minute past exit buffer -> rounds up to 1 hour (30 THB)
    expect(calculateOverstayAt(baseBooking, endMs + 11 * 60 * 1000)).toMatchObject({
      overstayHours: 1,
      amount: 30,
    });
    // 61 minutes past exit buffer -> rounds up to 2 hours (60 THB)
    expect(calculateOverstayAt(baseBooking, endMs + 71 * 60 * 1000)).toMatchObject({
      overstayHours: 2,
      amount: 60,
    });
    // Simulated OVERSTAY status guarantees >= 1 hour even before wall clock end
    expect(
      calculateOverstayAt({ ...baseBooking, status: 'OVERSTAY' }, endMs - 60_000),
    ).toMatchObject({
      overstayHours: 1,
      amount: 30,
    });
  });

  it('validates HMAC webhook signatures, deduplicates replays, and runs switch/extend/overstay flows', async () => {
    const cookieA = await signIn('0833334444');
    const cookieB = await signIn('0833335555');

    const car1 = (
      await request(app.getHttpServer())
        .post('/api/v1/vehicles')
        .set('Cookie', cookieA)
        .send({ plateNumber: 'กข-4829', province: 'กรุงเทพมหานคร' })
        .expect(201)
    ).body;

    const car2 = (
      await request(app.getHttpServer())
        .post('/api/v1/vehicles')
        .set('Cookie', cookieA)
        .send({ plateNumber: '1กก 2345', province: 'กรุงเทพมหานคร' })
        .expect(201)
    ).body;

    const lotsRes = await request(app.getHttpServer())
      .get('/api/v1/parking-lots')
      .expect(200);
    const silomLot = lotsRes.body.data.find(
      (l: { hourlyRate: number; availableSlots: number }) =>
        l.hourlyRate === 30 && l.availableSlots > 0,
    ) as { id: string; hourlyRate: number };

    // Book starting 60 minutes from now (so switch window is open)
    const startTime = new Date(nowMs + 60 * 60 * 1000).toISOString();
    const createRes = await request(app.getHttpServer())
      .post('/api/v1/bookings')
      .set('Cookie', cookieA)
      .set('Idempotency-Key', 'lifecycle-1')
      .send({
        lotId: silomLot.id,
        vehicleId: car1.id,
        startTime,
        packageType: 'HOURS_2',
      })
      .expect(201);

    const bookingId = createRes.body.booking.id as string;
    const payment = createRes.body.payment as {
      id: string;
      providerRef: string;
      amount: number;
    };
    expect(createRes.body.booking.baseAmount).toBe(60);
    expect(createRes.body.booking.bookingFee).toBe(0);
    expect(createRes.body.booking.backupCode).toMatch(/^\d{3}-\d{4}$/);

    // Cross-user IDOR checks -> 404
    await request(app.getHttpServer())
      .get(`/api/v1/bookings/${bookingId}`)
      .set('Cookie', cookieB)
      .expect(404);
    await request(app.getHttpServer())
      .get(`/api/v1/payments/${payment.id}`)
      .set('Cookie', cookieB)
      .expect(404);

    // Webhook with invalid HMAC signature -> 401 INVALID_WEBHOOK_SIGNATURE
    const webhookBody = JSON.stringify({
      eventId: 'evt-1',
      providerRef: payment.providerRef,
      amount: payment.amount,
      status: 'PAID',
      paidAt: new Date(nowMs).toISOString(),
    });

    const badSig = await request(app.getHttpServer())
      .post('/api/v1/webhooks/promptpay')
      .set('Content-Type', 'application/json')
      .set('X-Webhook-Signature', '0'.repeat(64))
      .send(webhookBody)
      .expect(401);
    expect(badSig.body.error.code).toBe('INVALID_WEBHOOK_SIGNATURE');

    // Valid HMAC webhook x3 replays -> 200 each time, emits booking.paid ONLY ONCE
    const validSig = promptPayProvider.signWebhookPayload(webhookBody);
    for (let i = 0; i < 3; i += 1) {
      const ok = await request(app.getHttpServer())
        .post('/api/v1/webhooks/promptpay')
        .set('Content-Type', 'application/json')
        .set('X-Webhook-Signature', validSig)
        .send(webhookBody)
        .expect(200);
      expect(ok.body).toEqual({ received: true });
    }

    const paidEvents = receivedEvents.filter((e) => e.type === 'booking.paid');
    expect(paidEvents).toHaveLength(1);

    // Verify booking is PAID and payment status is PAID
    const passPaid = await request(app.getHttpServer())
      .get(`/api/v1/bookings/${bookingId}`)
      .set('Cookie', cookieA)
      .expect(200);
    expect(passPaid.body.status).toBe('PAID');
    expect(passPaid.body.journeyStep).toBe(1);
    expect(passPaid.body.canSwitchVehicle).toBe(true);

    // Switch vehicle while >= 15 min before startTime -> 200 & emits booking.vehicle_switched
    const switched = await request(app.getHttpServer())
      .patch(`/api/v1/bookings/${bookingId}`)
      .set('Cookie', cookieA)
      .send({ vehicleId: car2.id })
      .expect(200);
    expect(switched.body.plateSnapshot).toBe('1กก 2345');
    expect(switched.body.plateCompact).toBe('1กก2345');
    expect(
      receivedEvents.filter((e) => e.type === 'booking.vehicle_switched'),
    ).toHaveLength(1);

    // Advance to 10 min before startTime -> switch window closed (409 SWITCH_WINDOW_CLOSED)
    nowMs += 50 * 60 * 1000;
    const switchBlocked = await request(app.getHttpServer())
      .patch(`/api/v1/bookings/${bookingId}`)
      .set('Cookie', cookieA)
      .send({ vehicleId: car1.id })
      .expect(409);
    expect(switchBlocked.body.error.code).toBe('SWITCH_WINDOW_CLOSED');

    // Extend booking by +1 hour and confirm via sandbox endpoint (which signs a real HMAC webhook)
    const extRes = await request(app.getHttpServer())
      .post(`/api/v1/bookings/${bookingId}/extensions`)
      .set('Cookie', cookieA)
      .set('Idempotency-Key', 'ext-1')
      .send({ additionalHours: 1 })
      .expect(201);
    expect(extRes.body.payment.amount).toBe(30);

    const confirmExt = await request(app.getHttpServer())
      .post(`/api/v1/sandbox/promptpay/${extRes.body.payment.id}/confirm`)
      .set('Cookie', cookieA)
      .expect(200);
    expect(confirmExt.body.booking.extendedAmount).toBe(30);
    expect(confirmExt.body.booking.durationHours).toBe(3);
    expect(confirmExt.body.booking.totalAmount).toBe(90);
    expect(
      receivedEvents.filter((e) => e.type === 'booking.extended'),
    ).toHaveLength(1);

    // Simulate driver entering lot (ACTIVE_IN_LOT)
    await bookingStore.updateBooking(bookingId, (curr) => ({
      ...curr,
      status: 'ACTIVE_IN_LOT',
      enteredAt: new Date(nowMs),
    }));

    // Before endTime + 10m -> NO_OVERSTAY_BALANCE (409)
    const noOverstay = await request(app.getHttpServer())
      .post(`/api/v1/bookings/${bookingId}/overstay-payments`)
      .set('Cookie', cookieA)
      .set('Idempotency-Key', 'overstay-early')
      .send({})
      .expect(409);
    expect(noOverstay.body.error.code).toBe('NO_OVERSTAY_BALANCE');

    // Advance past endTime + 25m -> 1 hour overstay (30 THB)
    const updatedPass = await request(app.getHttpServer())
      .get(`/api/v1/bookings/${bookingId}`)
      .set('Cookie', cookieA)
      .expect(200);
    nowMs = Date.parse(updatedPass.body.endTime) + 25 * 60 * 1000;

    const overstayRes = await request(app.getHttpServer())
      .post(`/api/v1/bookings/${bookingId}/overstay-payments`)
      .set('Cookie', cookieA)
      .set('Idempotency-Key', 'overstay-real-1')
      .send({})
      .expect(201);
    expect(overstayRes.body.overstayHours).toBe(1);
    expect(overstayRes.body.amount).toBe(30);

    // Confirm overstay payment via sandbox
    const confirmOverstay = await request(app.getHttpServer())
      .post(`/api/v1/sandbox/promptpay/${overstayRes.body.payment.id}/confirm`)
      .set('Cookie', cookieA)
      .expect(200);
    expect(confirmOverstay.body.booking.status).toBe('ACTIVE_IN_LOT');
    expect(confirmOverstay.body.booking.overstayAmount).toBe(30);
    expect(confirmOverstay.body.booking.totalAmount).toBe(120);
    expect(
      receivedEvents.filter((e) => e.type === 'booking.overstay_paid'),
    ).toHaveLength(1);
  });

  it('handles webhook EXPIRED status, amount mismatch, production sandbox guard, and BookingEventsService.on()', async () => {
    const cookie = await signIn('0844445555');
    const car = (
      await request(app.getHttpServer())
        .post('/api/v1/vehicles')
        .set('Cookie', cookie)
        .send({ plateNumber: 'กข 7788', province: 'กรุงเทพมหานคร' })
        .expect(201)
    ).body;

    const lotsRes = await request(app.getHttpServer())
      .get('/api/v1/parking-lots')
      .expect(200);
    const lot = lotsRes.body.data.find(
      (l: { availableSlots: number; dayPassRate: number | null }) =>
        l.availableSlots > 0 && l.dayPassRate !== null,
    ) as { id: string };

    // Unknown vehicle -> 404 VEHICLE_NOT_FOUND
    const badCar = await request(app.getHttpServer())
      .post('/api/v1/bookings')
      .set('Cookie', cookie)
      .set('Idempotency-Key', 'bad-car-1')
      .send({
        lotId: lot.id,
        vehicleId: 'missing-vehicle',
        startTime: new Date(nowMs + 3_600_000).toISOString(),
        packageType: 'HOURS_2',
      })
      .expect(404);
    expect(badCar.body.error.code).toBe('VEHICLE_NOT_FOUND');

    const createRes = await request(app.getHttpServer())
      .post('/api/v1/bookings')
      .set('Cookie', cookie)
      .set('Idempotency-Key', 'exp-webhook-1')
      .send({
        lotId: lot.id,
        vehicleId: car.id,
        startTime: new Date(nowMs + 3_600_000).toISOString(),
        packageType: 'HOURS_2',
      })
      .expect(201);

    const payment = createRes.body.payment as {
      id: string;
      providerRef: string;
      amount: number;
    };
    const bookingId = createRes.body.booking.id as string;

    // Extension not allowed while still HOLD -> 409 EXTENSION_NOT_ALLOWED
    const badExt = await request(app.getHttpServer())
      .post(`/api/v1/bookings/${bookingId}/extensions`)
      .set('Cookie', cookie)
      .set('Idempotency-Key', 'ext-hold-1')
      .send({ additionalHours: 1 })
      .expect(409);
    expect(badExt.body.error.code).toBe('EXTENSION_NOT_ALLOWED');

    // Amount mismatch in signed webhook -> 422 VALIDATION_ERROR
    const badAmountBody = JSON.stringify({
      eventId: 'evt-bad-amt',
      providerRef: payment.providerRef,
      amount: payment.amount + 10,
      status: 'PAID',
    });
    const badAmountSig = promptPayProvider.signWebhookPayload(badAmountBody);
    await request(app.getHttpServer())
      .post('/api/v1/webhooks/promptpay')
      .set('Content-Type', 'application/json')
      .set('X-Webhook-Signature', badAmountSig)
      .send(badAmountBody)
      .expect(422);

    // Subscribe via BookingEventsService.on('booking.expired', ...)
    const expiredIds: string[] = [];
    const sub = bookingEvents.on('booking.expired', (ev) => {
      expiredIds.push(ev.booking.id);
    });

    // Signed EXPIRED webhook expires the HOLD booking
    const expiredBody = JSON.stringify({
      eventId: 'evt-exp',
      providerRef: payment.providerRef,
      amount: payment.amount,
      status: 'EXPIRED',
    });
    const expiredSig = promptPayProvider.signWebhookPayload(expiredBody);
    await request(app.getHttpServer())
      .post('/api/v1/webhooks/promptpay')
      .set('Content-Type', 'application/json')
      .set('X-Webhook-Signature', expiredSig)
      .send(expiredBody)
      .expect(200);
    sub.unsubscribe();
    expect(expiredIds).toContain(bookingId);

    // Production guard blocks sandbox endpoint with 404
    const prevEnv = process.env.NODE_ENV;
    process.env.NODE_ENV = 'production';
    try {
      await request(app.getHttpServer())
        .post(`/api/v1/sandbox/promptpay/${payment.id}/confirm`)
        .set('Cookie', cookie)
        .expect(404);
    } finally {
      process.env.NODE_ENV = prevEnv;
    }
  });
});
