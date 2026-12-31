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
} from '../../src/modules/booking-payment/booking-payment.constants.js';
import type { BookingStore } from '../../src/modules/booking-payment/booking.store.js';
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
  EMAIL_RECEIPT_PROVIDER,
  NOTIFICATIONS_CLOCK,
  SMS_ALERT_PROVIDER,
} from '../../src/modules/notifications-history/notifications-history.constants.js';
import type {
  EmailReceiptProvider,
  SendEmailReceiptPayload,
} from '../../src/modules/notifications-history/providers/email-receipt.provider.js';
import type {
  SendSmsAlertPayload,
  SmsAlertProvider,
} from '../../src/modules/notifications-history/providers/sms-alert.provider.js';
import { VEHICLES_CLOCK } from '../../src/modules/vehicles/vehicles.constants.js';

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

async function flushAsyncEvents(): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 15));
}

describe('Notifications & History Integration (/api/v1/bookings, /users/me/*)', () => {
  let app: INestApplication<App>;
  let nowMs: number;
  let sentOtps: SendOtpPayload[];
  let sentSmsAlerts: SendSmsAlertPayload[];
  let sentEmailReceipts: SendEmailReceiptPayload[];
  let bookingStore: BookingStore;
  let bookingEvents: BookingEventsService;
  let silomLotId: string;

  async function signInAs(
    phoneNumber: string,
    email?: string,
  ): Promise<{ cookie: string; userId: string }> {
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
    if (email) {
      await request(app.getHttpServer())
        .patch('/api/v1/users/me')
        .set('Cookie', cookie)
        .send({ fullName: 'ผู้ขับทดสอบ', email })
        .expect(200);
    }

    return {
      cookie,
      userId: sessionRes.body.user.id as string,
    };
  }

  async function addVehicle(cookie: string, plateNumber: string): Promise<string> {
    const res = await request(app.getHttpServer())
      .post('/api/v1/vehicles')
      .set('Cookie', cookie)
      .send({
        plateNumber,
        province: 'กรุงเทพมหานคร',
        vehicleType: 'SEDAN',
      })
      .expect(201);
    return res.body.id as string;
  }

  async function createAndOptionallyPayBooking(options: {
    cookie: string;
    vehicleId: string;
    packageType: 'HOURS_2' | 'HOURS_3' | 'DAY_PASS';
    idempotencyKey: string;
    pay?: boolean;
  }): Promise<{ bookingId: string; paymentId: string; bookingCode: string }> {
    const startTime = new Date(nowMs + 30 * 60 * 1000).toISOString();
    const createRes = await request(app.getHttpServer())
      .post('/api/v1/bookings')
      .set('Cookie', options.cookie)
      .set('Idempotency-Key', options.idempotencyKey)
      .send({
        lotId: silomLotId,
        vehicleId: options.vehicleId,
        startTime,
        packageType: options.packageType,
      })
      .expect(201);

    const bookingId = createRes.body.booking.id as string;
    const bookingCode = createRes.body.booking.bookingCode as string;
    const paymentId = createRes.body.payment.id as string;

    if (options.pay !== false) {
      await request(app.getHttpServer())
        .post(`/api/v1/sandbox/promptpay/${paymentId}/confirm`)
        .set('Cookie', options.cookie)
        .send({})
        .expect(200);
      await flushAsyncEvents();
    }

    return { bookingId, paymentId, bookingCode };
  }

  beforeEach(async () => {
    nowMs = Date.parse('2026-06-01T03:00:00.000Z');
    sentOtps = [];
    sentSmsAlerts = [];
    sentEmailReceipts = [];

    const mockOtpProvider: SmsOtpProvider = {
      sendOtp: vi.fn(async (payload: SendOtpPayload) => {
        sentOtps.push(payload);
      }),
    };

    const mockSmsAlertProvider: SmsAlertProvider = {
      sendAlert: vi.fn(async (payload: SendSmsAlertPayload) => {
        sentSmsAlerts.push(payload);
      }),
    };

    const mockEmailReceiptProvider: EmailReceiptProvider = {
      sendReceipt: vi.fn(async (payload: SendEmailReceiptPayload) => {
        sentEmailReceipts.push(payload);
      }),
    };

    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(SMS_OTP_PROVIDER)
      .useValue(mockOtpProvider)
      .overrideProvider(SMS_ALERT_PROVIDER)
      .useValue(mockSmsAlertProvider)
      .overrideProvider(EMAIL_RECEIPT_PROVIDER)
      .useValue(mockEmailReceiptProvider)
      .overrideProvider(IDENTITY_CLOCK)
      .useValue(() => nowMs)
      .overrideProvider(VEHICLES_CLOCK)
      .useValue(() => nowMs)
      .overrideProvider(BOOKING_CLOCK)
      .useValue(() => nowMs)
      .overrideProvider(NOTIFICATIONS_CLOCK)
      .useValue(() => nowMs)
      .compile();

    app = moduleRef.createNestApplication({ rawBody: true });
    configureApp(app);
    await app.init();

    bookingStore = moduleRef.get<BookingStore>(BOOKING_STORE);
    bookingEvents = moduleRef.get(BookingEventsService);

    const lotsRes = await request(app.getHttpServer())
      .get('/api/v1/parking-lots')
      .expect(200);
    silomLotId = lotsRes.body.data[0].id as string;
  });

  afterEach(async () => {
    await app.close();
  });

  it('requires authentication on all notifications-history endpoints', async () => {
    const routes: Array<{ method: 'get' | 'patch'; path: string }> = [
      { method: 'get', path: '/api/v1/bookings' },
      { method: 'get', path: '/api/v1/users/me/parking-summary' },
      { method: 'get', path: '/api/v1/bookings/any-id/receipt' },
      { method: 'get', path: '/api/v1/users/me/notification-preferences' },
      { method: 'patch', path: '/api/v1/users/me/notification-preferences' },
      { method: 'get', path: '/api/v1/users/me/notifications' },
    ];

    for (const route of routes) {
      const res = await request(app.getHttpServer())
        [route.method](route.path)
        .expect(401);
      expect(res.body.error.code).toBe('UNAUTHENTICATED');
    }
  });

  it('reads and updates notification preferences persistently and validates invalid input', async () => {
    const { cookie } = await signInAs('0812345678');

    const initialRes = await request(app.getHttpServer())
      .get('/api/v1/users/me/notification-preferences')
      .set('Cookie', cookie)
      .expect(200);
    expect(initialRes.body).toEqual({
      notifyPreExpirySms: true,
      notifyOverstaySms: true,
      notifyReceiptEmail: true,
    });

    const patchRes = await request(app.getHttpServer())
      .patch('/api/v1/users/me/notification-preferences')
      .set('Cookie', cookie)
      .send({ notifyPreExpirySms: false, notifyReceiptEmail: false })
      .expect(200);
    expect(patchRes.body).toEqual({
      notifyPreExpirySms: false,
      notifyOverstaySms: true,
      notifyReceiptEmail: false,
    });

    const reloadedRes = await request(app.getHttpServer())
      .get('/api/v1/users/me/notification-preferences')
      .set('Cookie', cookie)
      .expect(200);
    expect(reloadedRes.body).toEqual({
      notifyPreExpirySms: false,
      notifyOverstaySms: true,
      notifyReceiptEmail: false,
    });

    const invalidRes = await request(app.getHttpServer())
      .patch('/api/v1/users/me/notification-preferences')
      .set('Cookie', cookie)
      .send({ notifyPreExpirySms: 'yes' })
      .expect(422);
    expect(invalidRes.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('paginates booking history with ALL/ACTIVE/COMPLETED filters and computes parking-summary accurately', async () => {
    const { cookie } = await signInAs('0812345678', 'driver@example.com');
    const vehicleId = await addVehicle(cookie, 'กข 4829');

    // Booking 1: COMPLETED (2 hours)
    const b1 = await createAndOptionallyPayBooking({
      cookie,
      vehicleId,
      packageType: 'HOURS_2',
      idempotencyKey: 'hist-1',
    });
    await bookingStore.updateBooking(b1.bookingId, (current) => ({
      ...current,
      status: 'COMPLETED',
      exitedAt: new Date(nowMs + 2 * 60 * 60 * 1000),
    }));

    // Booking 2: PAID + extended by +1 hr (total 4 hours)
    nowMs += 60_000;
    const b2 = await createAndOptionallyPayBooking({
      cookie,
      vehicleId,
      packageType: 'HOURS_3',
      idempotencyKey: 'hist-2',
    });
    const extRes = await request(app.getHttpServer())
      .post(`/api/v1/bookings/${b2.bookingId}/extensions`)
      .set('Cookie', cookie)
      .set('Idempotency-Key', 'hist-2-ext')
      .send({ additionalHours: 1 })
      .expect(201);
    await request(app.getHttpServer())
      .post(`/api/v1/sandbox/promptpay/${extRes.body.payment.id}/confirm`)
      .set('Cookie', cookie)
      .send({})
      .expect(200);
    await flushAsyncEvents();

    // Booking 3: HOLD (unpaid — should appear in ACTIVE & ALL, NOT in parking-summary)
    nowMs += 60_000;
    const b3 = await createAndOptionallyPayBooking({
      cookie,
      vehicleId,
      packageType: 'HOURS_2',
      idempotencyKey: 'hist-3',
      pay: false,
    });

    // Booking 4: EXPIRED (excluded from ACTIVE, COMPLETED, and parking-summary)
    nowMs += 60_000;
    const b4 = await createAndOptionallyPayBooking({
      cookie,
      vehicleId,
      packageType: 'HOURS_2',
      idempotencyKey: 'hist-4',
      pay: false,
    });
    await bookingStore.updateBooking(b4.bookingId, (current) => ({
      ...current,
      status: 'EXPIRED',
    }));

    // ALL paginated: 4 total, newest first -> [b4, b3, b2, b1]
    const page1 = await request(app.getHttpServer())
      .get('/api/v1/bookings?status=ALL&page=1&pageSize=2')
      .set('Cookie', cookie)
      .expect(200);
    expect(page1.body.pagination).toEqual({
      page: 1,
      pageSize: 2,
      totalItems: 4,
      totalPages: 2,
    });
    expect(page1.body.data.map((item: { id: string }) => item.id)).toEqual([
      b4.bookingId,
      b3.bookingId,
    ]);

    const page2 = await request(app.getHttpServer())
      .get('/api/v1/bookings?status=ALL&page=2&pageSize=2')
      .set('Cookie', cookie)
      .expect(200);
    expect(page2.body.data.map((item: { id: string }) => item.id)).toEqual([
      b2.bookingId,
      b1.bookingId,
    ]);

    // ACTIVE includes HOLD, PAID, ACTIVE_IN_LOT, OVERSTAY -> [b3, b2]
    const activeRes = await request(app.getHttpServer())
      .get('/api/v1/bookings?status=ACTIVE')
      .set('Cookie', cookie)
      .expect(200);
    expect(activeRes.body.data.map((item: { id: string }) => item.id)).toEqual([
      b3.bookingId,
      b2.bookingId,
    ]);

    // COMPLETED includes only [b1]
    const completedRes = await request(app.getHttpServer())
      .get('/api/v1/bookings?status=COMPLETED')
      .set('Cookie', cookie)
      .expect(200);
    expect(
      completedRes.body.data.map((item: { id: string }) => item.id),
    ).toEqual([b1.bookingId]);

    // Parking summary counts ONLY paid/active/completed bookings (b1 = 2h, b2 = 4h)
    const summaryRes = await request(app.getHttpServer())
      .get('/api/v1/users/me/parking-summary')
      .set('Cookie', cookie)
      .expect(200);
    expect(summaryRes.body).toEqual({
      totalBookings: 2,
      estimatedFeeSavedThb: 60,
      totalHoursParked: 6,
      benchmarkBookingFeeThb: 30,
    });

    // Unpaid HOLD booking has no receipt -> 404 RECEIPT_NOT_FOUND
    const unpaidReceiptRes = await request(app.getHttpServer())
      .get(`/api/v1/bookings/${b3.bookingId}/receipt`)
      .set('Cookie', cookie)
      .expect(404);
    expect(unpaidReceiptRes.body.error.code).toBe('RECEIPT_NOT_FOUND');
  });

  it('builds complete e-Receipt with INITIAL, EXTEND, and OVERSTAY line items, blocks cross-user IDOR with 404, and masks phone/email in notifications feed', async () => {
    const userA = await signInAs('0812345678', 'somchai@example.com');
    const userB = await signInAs('0899998888', 'other@example.com');

    const vehicleA = await addVehicle(userA.cookie, 'กข 4829');

    // 1. Create & pay initial 2-hour booking
    const bA = await createAndOptionallyPayBooking({
      cookie: userA.cookie,
      vehicleId: vehicleA,
      packageType: 'HOURS_2',
      idempotencyKey: 'rcp-initial',
    });

    // 2. Extend by +1 hour and pay
    nowMs += 60_000;
    const extRes = await request(app.getHttpServer())
      .post(`/api/v1/bookings/${bA.bookingId}/extensions`)
      .set('Cookie', userA.cookie)
      .set('Idempotency-Key', 'rcp-extend')
      .send({ additionalHours: 1 })
      .expect(201);
    await request(app.getHttpServer())
      .post(`/api/v1/sandbox/promptpay/${extRes.body.payment.id}/confirm`)
      .set('Cookie', userA.cookie)
      .send({})
      .expect(200);
    await flushAsyncEvents();

    // 3. Simulate entry + overstay detection + overstay payment
    const updatedToOverstay = await bookingStore.updateBooking(
      bA.bookingId,
      (current) => ({
        ...current,
        status: 'OVERSTAY',
        enteredAt: new Date(current.startTime.getTime()),
      }),
    );
    expect(updatedToOverstay).not.toBeNull();

    // Advance clock 30 mins past endTime + 10m exit buffer -> 1 overstay hour
    nowMs = updatedToOverstay!.endTime.getTime() + 40 * 60 * 1000;
    bookingEvents.emit({
      type: 'booking.overstay_detected',
      booking: updatedToOverstay!,
      overstayHours: 1,
      overstayAmount: updatedToOverstay!.lotHourlyRate,
      occurredAt: new Date(nowMs),
    });
    await flushAsyncEvents();

    const overstayPayRes = await request(app.getHttpServer())
      .post(`/api/v1/bookings/${bA.bookingId}/overstay-payments`)
      .set('Cookie', userA.cookie)
      .set('Idempotency-Key', 'rcp-overstay')
      .send({})
      .expect(201);

    await request(app.getHttpServer())
      .post(`/api/v1/sandbox/promptpay/${overstayPayRes.body.payment.id}/confirm`)
      .set('Cookie', userA.cookie)
      .send({})
      .expect(200);
    await flushAsyncEvents();

    // Fetch receipt for User A
    const receiptRes = await request(app.getHttpServer())
      .get(`/api/v1/bookings/${bA.bookingId}/receipt`)
      .set('Cookie', userA.cookie)
      .expect(200);

    expect(receiptRes.body).toMatchObject({
      receiptNumber: expect.stringMatching(/^RCP-\d{6}-\d{5}$/),
      bookingId: bA.bookingId,
      bookingCode: bA.bookingCode,
      plateNumber: 'กข 4829',
      province: 'กรุงเทพมหานคร',
      bookingFee: 0,
      paymentMethod: 'Thai QR PromptPay',
    });

    const lineTypes = receiptRes.body.lineItems.map(
      (item: { type: string }) => item.type,
    );
    expect(lineTypes).toEqual(['INITIAL', 'EXTEND', 'OVERSTAY']);
    const sumOfLines = receiptRes.body.lineItems.reduce(
      (sum: number, item: { amount: number }) => sum + item.amount,
      0,
    );
    expect(receiptRes.body.totalAmount).toBe(sumOfLines);

    // Cross-user IDOR check: User B requesting User A's receipt MUST get 404 BOOKING_NOT_FOUND
    const idorRes = await request(app.getHttpServer())
      .get(`/api/v1/bookings/${bA.bookingId}/receipt`)
      .set('Cookie', userB.cookie)
      .expect(404);
    expect(idorRes.body.error.code).toBe('BOOKING_NOT_FOUND');

    // Notifications feed for User A shows masked phone & masked email, and includes overstay link
    const notifResA = await request(app.getHttpServer())
      .get(`/api/v1/users/me/notifications?bookingId=${bA.bookingId}`)
      .set('Cookie', userA.cookie)
      .expect(200);

    const itemsA = notifResA.body.data as Array<{
      channel: string;
      eventType: string;
      recipient: string;
      payloadText: string;
      status: string;
    }>;
    expect(itemsA.length).toBeGreaterThanOrEqual(3);

    const smsOverstay = itemsA.find(
      (item) =>
        item.channel === 'SMS' && item.eventType === 'OVERSTAY_ALERT',
    );
    expect(smsOverstay).toBeDefined();
    expect(smsOverstay?.recipient).toBe('081-xxx-5678');
    expect(smsOverstay?.status).toBe('SENT');
    expect(smsOverstay?.payloadText).toContain(`/bookings/${bA.bookingId}`);

    const emailReceipt = itemsA.find(
      (item) =>
        item.channel === 'EMAIL' && item.eventType === 'PAYMENT_RECEIPT',
    );
    expect(emailReceipt).toBeDefined();
    expect(emailReceipt?.recipient).toBe('so***@example.com');
    expect(emailReceipt?.status).toBe('SENT');

    // No raw phone number leaks anywhere in response JSON
    const rawJson = JSON.stringify(notifResA.body);
    expect(rawJson).not.toContain('+66812345678');
    expect(rawJson).not.toContain('0812345678');
    expect(rawJson).not.toContain('somchai@example.com');

    // User B cannot see User A's notifications or bookings
    const notifResB = await request(app.getHttpServer())
      .get('/api/v1/users/me/notifications')
      .set('Cookie', userB.cookie)
      .expect(200);
    expect(notifResB.body.data).toEqual([]);

    const historyB = await request(app.getHttpServer())
      .get('/api/v1/bookings')
      .set('Cookie', userB.cookie)
      .expect(200);
    expect(historyB.body.data).toEqual([]);
  });

  it('logs SKIPPED_BY_PREF when user disables notifyReceiptEmail and notifyOverstaySms via API', async () => {
    const user = await signInAs('0812345678', 'mute@example.com');
    const vehicleId = await addVehicle(user.cookie, 'กข 9999');

    await request(app.getHttpServer())
      .patch('/api/v1/users/me/notification-preferences')
      .set('Cookie', user.cookie)
      .send({
        notifyPreExpirySms: false,
        notifyOverstaySms: false,
        notifyReceiptEmail: false,
      })
      .expect(200);

    const b = await createAndOptionallyPayBooking({
      cookie: user.cookie,
      vehicleId,
      packageType: 'HOURS_2',
      idempotencyKey: 'skip-pref-1',
    });

    const record = await bookingStore.findBookingById(b.bookingId);
    bookingEvents.emit({
      type: 'booking.overstay_detected',
      booking: { ...record!, status: 'OVERSTAY' },
      overstayHours: 1,
      overstayAmount: 30,
      occurredAt: new Date(nowMs),
    });
    await flushAsyncEvents();

    expect(sentEmailReceipts).toHaveLength(0);
    expect(sentSmsAlerts).toHaveLength(0);

    const notifRes = await request(app.getHttpServer())
      .get(`/api/v1/users/me/notifications?bookingId=${b.bookingId}`)
      .set('Cookie', user.cookie)
      .expect(200);

    const items = notifRes.body.data as Array<{
      channel: string;
      eventType: string;
      status: string;
      sentAt: string | null;
    }>;

    expect(
      items.find(
        (item) =>
          item.channel === 'EMAIL' && item.eventType === 'PAYMENT_RECEIPT',
      ),
    ).toMatchObject({ status: 'SKIPPED_BY_PREF', sentAt: null });

    expect(
      items.find(
        (item) =>
          item.channel === 'SMS' && item.eventType === 'OVERSTAY_ALERT',
      ),
    ).toMatchObject({ status: 'SKIPPED_BY_PREF', sentAt: null });
  });

  it('supports DAY_PASS receipt labels and fallback line-item synthesis for seeded bookings', async () => {
    const user = await signInAs('0855551234', 'daypass@example.com');
    const vehicleId = await addVehicle(user.cookie, '1กก 2345');

    const dayPass = await createAndOptionallyPayBooking({
      cookie: user.cookie,
      vehicleId,
      packageType: 'DAY_PASS',
      idempotencyKey: 'day-pass-rcp',
    });

    const dayPassReceipt = await request(app.getHttpServer())
      .get(`/api/v1/bookings/${dayPass.bookingId}/receipt`)
      .set('Cookie', user.cookie)
      .expect(200);
    expect(dayPassReceipt.body.lineItems[0].label).toContain('เหมาวัน');
    expect(dayPassReceipt.body.bookingFee).toBe(0);

    // Seed a completed booking directly in BookingStore (without payment rows) to test fallback line items
    const existing = await bookingStore.findBookingById(dayPass.bookingId);
    const seededId = 'seeded-booking-direct' as typeof existing extends null
      ? never
      : NonNullable<typeof existing>['id'];
    await bookingStore.createBooking({
      ...existing!,
      id: seededId,
      bookingCode: 'JH-2606-991',
      status: 'COMPLETED',
      baseAmount: 90,
      extendedAmount: 30,
      overstayAmount: 30,
      backupCode: '991-2345',
      backupQrToken: 'JHBK-991-2345-SEEDEDTOKEN1',
    });

    const seededReceipt = await request(app.getHttpServer())
      .get(`/api/v1/bookings/${seededId}/receipt`)
      .set('Cookie', user.cookie)
      .expect(200);
    expect(
      seededReceipt.body.lineItems.map(
        (item: { type: string; amount: number }) => [item.type, item.amount],
      ),
    ).toEqual([
      ['INITIAL', 90],
      ['EXTEND', 30],
      ['OVERSTAY', 30],
    ]);
    expect(seededReceipt.body.totalAmount).toBe(150);
  });
});
