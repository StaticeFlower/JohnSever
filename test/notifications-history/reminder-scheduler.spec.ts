import { asUserId } from '../../src/common/types/branded.js';
import { BookingEventsService } from '../../src/modules/booking-payment/booking-events.service.js';
import {
  asBookingId,
  asPaymentId,
  type BookingRecord,
  type PaymentTransactionRecord,
} from '../../src/modules/booking-payment/booking-payment.types.js';
import { InMemoryBookingStore } from '../../src/modules/booking-payment/in-memory-booking.store.js';
import { IdentityReader } from '../../src/modules/identity/identity.reader.js';
import { InMemoryIdentityStore } from '../../src/modules/identity/in-memory-identity.store.js';
import {
  ExpiryReminderScheduler,
  type TimerAdapter,
  type TimerHandle,
} from '../../src/modules/notifications-history/expiry-reminder.scheduler.js';
import { InMemoryNotificationsHistoryStore } from '../../src/modules/notifications-history/in-memory-notifications-history.store.js';
import { NotificationsService } from '../../src/modules/notifications-history/notifications.service.js';
import {
  maskEmailAddress,
  maskPhoneNumber,
  maskRecipientForDisplay,
} from '../../src/modules/notifications-history/phone-mask.util.js';
import type {
  EmailReceiptProvider,
  SendEmailReceiptPayload,
} from '../../src/modules/notifications-history/providers/email-receipt.provider.js';
import type {
  SendSmsAlertPayload,
  SmsAlertProvider,
} from '../../src/modules/notifications-history/providers/sms-alert.provider.js';
import { asVehicleId } from '../../src/modules/vehicles/vehicles.types.js';

interface ScheduledFakeTimer {
  id: number;
  delayMs: number;
  callback: () => void;
  cleared: boolean;
  fired: boolean;
}

class FakeTimerAdapter implements TimerAdapter {
  private nextId = 1;
  readonly timers: ScheduledFakeTimer[] = [];

  setTimeout(callback: () => void, delayMs: number): TimerHandle {
    const entry: ScheduledFakeTimer = {
      id: this.nextId++,
      delayMs,
      callback,
      cleared: false,
      fired: false,
    };
    this.timers.push(entry);
    return entry as unknown as TimerHandle;
  }

  clearTimeout(handle: TimerHandle): void {
    const entry = handle as unknown as ScheduledFakeTimer;
    entry.cleared = true;
  }

  fireTimer(entry: ScheduledFakeTimer): void {
    if (entry.cleared || entry.fired) {
      return;
    }
    entry.fired = true;
    entry.callback();
  }

  get activeTimers(): ScheduledFakeTimer[] {
    return this.timers.filter((timer) => !timer.cleared && !timer.fired);
  }
}

async function flushMicrotasks(): Promise<void> {
  await new Promise<void>((resolve) => {
    setImmediate(resolve);
  });
}

function makeBookingRecord(
  overrides: Partial<BookingRecord> = {},
): BookingRecord {
  const startTime = new Date('2026-06-01T03:00:00.000Z'); // 10:00 Asia/Bangkok
  const endTime = new Date('2026-06-01T05:00:00.000Z'); // 12:00 Asia/Bangkok
  return {
    id: asBookingId('booking-1'),
    bookingCode: 'JH-2606-849',
    userId: asUserId('user-1'),
    lotId: 'lot-silom',
    lotName: 'อาคารสีลม พาร์ค ทาวเวอร์',
    lotAreaName: 'สีลม • ใกล้ BTS ศาลาแดง',
    lotLat: 13.7285,
    lotLng: 100.534,
    lotHourlyRate: 30,
    vehicleId: asVehicleId('vehicle-1'),
    plateSnapshot: 'กข 4829',
    plateCompact: 'กข4829',
    province: 'กรุงเทพมหานคร',
    zoneLabel: 'โซน B ชั้น 2',
    packageType: 'HOURS_2',
    durationHours: 2,
    startTime,
    endTime,
    graceUntil: new Date('2026-06-01T03:20:00.000Z'),
    holdExpiresAt: new Date('2026-06-01T02:55:00.000Z'),
    enteredAt: null,
    exitedAt: null,
    baseAmount: 60,
    bookingFee: 0,
    extendedAmount: 0,
    overstayAmount: 0,
    status: 'PAID',
    backupQrToken: 'JHBK-849-4829-ABCDEF123456',
    backupCode: '849-4829',
    lprSyncStatus: 'SYNCED',
    syncedAt: new Date('2026-06-01T02:51:00.000Z'),
    createdAt: new Date('2026-06-01T02:50:00.000Z'),
    updatedAt: new Date('2026-06-01T02:51:00.000Z'),
    ...overrides,
  };
}

function makePaymentRecord(
  overrides: Partial<PaymentTransactionRecord> = {},
): PaymentTransactionRecord {
  return {
    id: asPaymentId('pay-1'),
    bookingId: asBookingId('booking-1'),
    userId: asUserId('user-1'),
    type: 'INITIAL',
    amount: 60,
    additionalHours: null,
    providerRef: 'PP-REF-001',
    qrPayload: '000201010212',
    expiresAt: new Date('2026-06-01T02:55:00.000Z'),
    status: 'PAID',
    paidAt: new Date('2026-06-01T02:51:00.000Z'),
    createdAt: new Date('2026-06-01T02:50:00.000Z'),
    ...overrides,
  };
}

describe('Phone & Recipient Masking Utilities', () => {
  it('masks Thai E.164 and local phone formats to 08X-xxx-XXXX', () => {
    expect(maskPhoneNumber('+66812345678')).toBe('081-xxx-5678');
    expect(maskPhoneNumber('081-234-5678')).toBe('081-xxx-5678');
    expect(maskPhoneNumber('0812345678')).toBe('081-xxx-5678');
    expect(maskPhoneNumber('099 111 9876')).toBe('099-xxx-9876');
    expect(maskPhoneNumber('66891234567')).toBe('089-xxx-4567');
  });

  it('masks email addresses cleanly for UI display', () => {
    expect(maskEmailAddress('somchai@example.com')).toBe('so***@example.com');
    expect(maskEmailAddress('ab@example.com')).toBe('a***@example.com');
    expect(maskRecipientForDisplay('SMS', '+66812345678')).toBe('081-xxx-5678');
    expect(maskRecipientForDisplay('WEB', '+66812345678')).toBe('081-xxx-5678');
    expect(maskRecipientForDisplay('EMAIL', 'driver@johnhub.co.th')).toBe(
      'dr***@johnhub.co.th',
    );
  });
});

describe('ExpiryReminderScheduler & NotificationsService', () => {
  let nowMs: number;
  let timerAdapter: FakeTimerAdapter;
  let scheduler: ExpiryReminderScheduler;
  let notificationsStore: InMemoryNotificationsHistoryStore;
  let bookingStore: InMemoryBookingStore;
  let identityStore: InMemoryIdentityStore;
  let identityReader: IdentityReader;
  let bookingEvents: BookingEventsService;
  let sentSms: SendSmsAlertPayload[];
  let sentEmails: SendEmailReceiptPayload[];
  let sendAlertMock: ReturnType<typeof vi.fn<SmsAlertProvider['sendAlert']>>;
  let sendReceiptMock: ReturnType<
    typeof vi.fn<EmailReceiptProvider['sendReceipt']>
  >;
  let smsProvider: SmsAlertProvider;
  let emailProvider: EmailReceiptProvider;
  let service: NotificationsService;

  beforeEach(async () => {
    nowMs = Date.parse('2026-06-01T02:51:00.000Z'); // 09:51 Asia/Bangkok
    timerAdapter = new FakeTimerAdapter();
    scheduler = new ExpiryReminderScheduler(() => nowMs, timerAdapter);
    notificationsStore = new InMemoryNotificationsHistoryStore();
    bookingStore = new InMemoryBookingStore();
    identityStore = new InMemoryIdentityStore();
    identityReader = new IdentityReader(identityStore, () => nowMs);
    bookingEvents = new BookingEventsService();

    sentSms = [];
    sentEmails = [];

    sendAlertMock = vi.fn<SmsAlertProvider['sendAlert']>(
      async (payload: SendSmsAlertPayload) => {
        sentSms.push(payload);
      },
    );
    sendReceiptMock = vi.fn<EmailReceiptProvider['sendReceipt']>(
      async (payload: SendEmailReceiptPayload) => {
        sentEmails.push(payload);
      },
    );

    smsProvider = { sendAlert: sendAlertMock };
    emailProvider = { sendReceipt: sendReceiptMock };

    service = new NotificationsService(
      notificationsStore,
      bookingStore,
      bookingEvents,
      identityReader,
      scheduler,
      smsProvider,
      emailProvider,
      () => nowMs,
    );
    service.onModuleInit();

    await identityStore.createUser({
      id: asUserId('user-1'),
      phoneNumber: '+66812345678',
      now: new Date(nowMs),
    });
    await identityStore.updateUserProfile(
      asUserId('user-1'),
      { fullName: 'สมชาย ใจดี', email: 'somchai@example.com' },
      new Date(nowMs),
    );
  });

  afterEach(() => {
    service.onModuleDestroy();
    bookingEvents.onModuleDestroy();
  });

  it('computes 15-minute pre-expiry delayMs and clamps negative delays to 0', () => {
    const endTime = new Date('2026-06-01T05:00:00.000Z');
    // 05:00 - 15m = 04:45; 04:45 - 02:51 = 114 minutes
    expect(scheduler.calculateDelayMs(endTime, nowMs)).toBe(114 * 60 * 1000);

    // Within 15 minutes of endTime -> delay clamps to 0
    const nearEndNowMs = Date.parse('2026-06-01T04:50:00.000Z');
    expect(scheduler.calculateDelayMs(endTime, nearEndNowMs)).toBe(0);
  });

  it('issues receipt, sends email receipt, schedules pre-expiry timer on booking.paid, and cancels/replaces timer on booking.extended', async () => {
    const booking = makeBookingRecord();
    const initialPayment = makePaymentRecord();
    await bookingStore.createBooking(booking);
    await bookingStore.createPayment(initialPayment);

    bookingEvents.emit({
      type: 'booking.paid',
      booking,
      payment: initialPayment,
      occurredAt: new Date(nowMs),
    });
    await flushMicrotasks();

    // Receipt created
    const receipt = await notificationsStore.findReceiptByBookingId(booking.id);
    expect(receipt).not.toBeNull();
    expect(receipt?.receiptNumber).toMatch(/^RCP-202606-00001$/);
    expect(receipt?.totalAmount).toBe(60);

    // Email receipt sent
    expect(sentEmails).toHaveLength(1);
    expect(sentEmails[0]).toMatchObject({
      toEmail: 'somchai@example.com',
      maskedEmail: 'so***@example.com',
      receiptNumber: receipt?.receiptNumber,
      totalAmount: 60,
    });

    // 1 pre-expiry timer scheduled for 04:45Z (114 mins from 02:51Z)
    expect(scheduler.getActiveTimerCount()).toBe(1);
    expect(timerAdapter.activeTimers).toHaveLength(1);
    const firstTimer = timerAdapter.timers[0];
    expect(firstTimer.delayMs).toBe(114 * 60 * 1000);

    // Extend booking by +1 hour -> endTime moves from 05:00Z to 06:00Z
    nowMs = Date.parse('2026-06-01T04:00:00.000Z');
    const newEndTime = new Date('2026-06-01T06:00:00.000Z');
    const extendedBooking = makeBookingRecord({
      endTime: newEndTime,
      durationHours: 3,
      extendedAmount: 30,
      updatedAt: new Date(nowMs),
    });
    await bookingStore.updateBooking(booking.id, () => extendedBooking);

    const extendPayment = makePaymentRecord({
      id: asPaymentId('pay-2'),
      type: 'EXTEND',
      amount: 30,
      additionalHours: 1,
      providerRef: 'PP-REF-002',
      paidAt: new Date(nowMs),
    });
    await bookingStore.createPayment(extendPayment);

    bookingEvents.emit({
      type: 'booking.extended',
      booking: extendedBooking,
      payment: extendPayment,
      additionalHours: 1,
      previousEndTime: booking.endTime,
      newEndTime,
      occurredAt: new Date(nowMs),
    });
    await flushMicrotasks();

    // Old timer MUST be cancelled and replaced by new timer for 05:45Z (105 mins from 04:00Z)
    expect(firstTimer.cleared).toBe(true);
    expect(scheduler.getActiveTimerCount()).toBe(1);
    expect(timerAdapter.activeTimers).toHaveLength(1);
    const secondTimer = timerAdapter.timers[1];
    expect(secondTimer.delayMs).toBe(105 * 60 * 1000);

    // Receipt updated to 90 THB (60 + 30) while preserving receiptNumber
    const updatedReceipt = await notificationsStore.findReceiptByBookingId(
      booking.id,
    );
    expect(updatedReceipt?.receiptNumber).toBe(receipt?.receiptNumber);
    expect(updatedReceipt?.totalAmount).toBe(90);

    // Firing the replaced timer triggers PRE_EXPIRY_15M SMS + WEB alert
    nowMs = Date.parse('2026-06-01T05:45:00.000Z');
    timerAdapter.fireTimer(secondTimer);
    await flushMicrotasks();

    expect(sentSms).toHaveLength(1);
    expect(sentSms[0]).toMatchObject({
      toPhoneNumber: '+66812345678',
      maskedPhoneNumber: '081-xxx-5678',
      bookingId: booking.id,
      eventType: 'PRE_EXPIRY_15M',
    });
    expect(sentSms[0].message).toContain(`/bookings/${booking.id}`);
    expect(sentSms[0].message).toContain('13:00');
  });

  it('respects notifyPreExpirySms = false and logs SKIPPED_BY_PREF without calling SMS provider', async () => {
    await identityReader.updateNotificationPreferences(asUserId('user-1'), {
      notifyPreExpirySms: false,
    });

    const booking = makeBookingRecord();
    await bookingStore.createBooking(booking);

    bookingEvents.emit({
      type: 'booking.paid',
      booking,
      payment: makePaymentRecord(),
      occurredAt: new Date(nowMs),
    });
    await flushMicrotasks();

    const timer = timerAdapter.activeTimers[0];
    nowMs = Date.parse('2026-06-01T04:45:00.000Z');
    timerAdapter.fireTimer(timer);
    await flushMicrotasks();

    expect(sendAlertMock).not.toHaveBeenCalled();

    const logs = await notificationsStore.listNotificationLogsByBooking(
      booking.id,
    );
    const smsLog = logs.find(
      (log) => log.channel === 'SMS' && log.eventType === 'PRE_EXPIRY_15M',
    );
    const webLog = logs.find(
      (log) => log.channel === 'WEB' && log.eventType === 'PRE_EXPIRY_15M',
    );

    expect(smsLog).toMatchObject({
      status: 'SKIPPED_BY_PREF',
      sentAt: null,
    });
    expect(webLog).toMatchObject({
      status: 'SENT',
    });
  });

  it('respects notifyReceiptEmail = false and logs SKIPPED_BY_PREF without calling Email provider', async () => {
    await identityReader.updateNotificationPreferences(asUserId('user-1'), {
      notifyReceiptEmail: false,
    });

    const booking = makeBookingRecord();
    await bookingStore.createBooking(booking);

    bookingEvents.emit({
      type: 'booking.paid',
      booking,
      payment: makePaymentRecord(),
      occurredAt: new Date(nowMs),
    });
    await flushMicrotasks();

    expect(sendReceiptMock).not.toHaveBeenCalled();

    const logs = await notificationsStore.listNotificationLogsByBooking(
      booking.id,
    );
    const emailLog = logs.find(
      (log) => log.channel === 'EMAIL' && log.eventType === 'PAYMENT_RECEIPT',
    );
    expect(emailLog).toMatchObject({
      status: 'SKIPPED_BY_PREF',
      sentAt: null,
    });
  });

  it('dispatches OVERSTAY_ALERT with direct /bookings/:id PromptPay link, enforces deduplication, respects notifyOverstaySms, and updates receipt on overstay_paid', async () => {
    const booking = makeBookingRecord({ status: 'OVERSTAY' });
    await bookingStore.createBooking(booking);

    bookingEvents.emit({
      type: 'booking.overstay_detected',
      booking,
      overstayHours: 1,
      overstayAmount: 30,
      occurredAt: new Date(nowMs),
    });
    await flushMicrotasks();

    // Duplicate event for identical overstay payload MUST be deduplicated
    bookingEvents.emit({
      type: 'booking.overstay_detected',
      booking,
      overstayHours: 1,
      overstayAmount: 30,
      occurredAt: new Date(nowMs + 5_000),
    });
    await flushMicrotasks();

    expect(sentSms).toHaveLength(1);
    expect(sentSms[0].eventType).toBe('OVERSTAY_ALERT');
    expect(sentSms[0].message).toContain(`/bookings/${booking.id}`);
    expect(sentSms[0].message).toContain('PromptPay');

    const logsAfterOverstay =
      await notificationsStore.listNotificationLogsByBooking(booking.id);
    expect(
      logsAfterOverstay.filter(
        (log) => log.channel === 'SMS' && log.eventType === 'OVERSTAY_ALERT',
      ),
    ).toHaveLength(1);

    // Overstay paid updates receipt totalAmount
    const paidOverstayBooking = makeBookingRecord({
      status: 'ACTIVE_IN_LOT',
      overstayAmount: 30,
    });
    await bookingStore.updateBooking(booking.id, () => paidOverstayBooking);

    bookingEvents.emit({
      type: 'booking.overstay_paid',
      booking: paidOverstayBooking,
      payment: makePaymentRecord({
        id: asPaymentId('pay-overstay'),
        type: 'OVERSTAY',
        amount: 30,
        providerRef: 'PP-OVERSTAY-1',
      }),
      overstayHours: 1,
      newEndTime: new Date('2026-06-01T06:00:00.000Z'),
      occurredAt: new Date(nowMs + 60_000),
    });
    await flushMicrotasks();

    const receipt = await notificationsStore.findReceiptByBookingId(booking.id);
    expect(receipt?.totalAmount).toBe(90);

    // Test notifyOverstaySms = false on a second booking
    await identityReader.updateNotificationPreferences(asUserId('user-1'), {
      notifyOverstaySms: false,
    });
    const booking2 = makeBookingRecord({
      id: asBookingId('booking-2'),
      bookingCode: 'JH-2606-850',
      status: 'OVERSTAY',
    });
    await bookingStore.createBooking(booking2);

    bookingEvents.emit({
      type: 'booking.overstay_detected',
      booking: booking2,
      overstayHours: 2,
      overstayAmount: 60,
      occurredAt: new Date(nowMs + 120_000),
    });
    await flushMicrotasks();

    // SMS count stays 1 (not sent for booking2)
    expect(sentSms).toHaveLength(1);
    const logs2 = await notificationsStore.listNotificationLogsByBooking(
      booking2.id,
    );
    expect(
      logs2.find(
        (log) => log.channel === 'SMS' && log.eventType === 'OVERSTAY_ALERT',
      ),
    ).toMatchObject({
      status: 'SKIPPED_BY_PREF',
      sentAt: null,
    });
  });

  it('cancels active pre-expiry timers on booking.completed, booking.expired, and onModuleDestroy', async () => {
    const b1 = makeBookingRecord({ id: asBookingId('b-1') });
    const b2 = makeBookingRecord({ id: asBookingId('b-2') });
    const b3 = makeBookingRecord({ id: asBookingId('b-3') });
    await bookingStore.createBooking(b1);
    await bookingStore.createBooking(b2);
    await bookingStore.createBooking(b3);

    for (const b of [b1, b2, b3]) {
      bookingEvents.emit({
        type: 'booking.paid',
        booking: b,
        payment: makePaymentRecord({ bookingId: b.id }),
        occurredAt: new Date(nowMs),
      });
    }
    await flushMicrotasks();
    expect(scheduler.getActiveTimerCount()).toBe(3);

    bookingEvents.emit({
      type: 'booking.completed',
      booking: { ...b1, status: 'COMPLETED' },
      occurredAt: new Date(nowMs),
    });
    expect(scheduler.getActiveTimerCount()).toBe(2);

    bookingEvents.emit({
      type: 'booking.expired',
      booking: { ...b2, status: 'EXPIRED' },
      reason: 'GRACE_EXPIRED',
      occurredAt: new Date(nowMs),
    });
    expect(scheduler.getActiveTimerCount()).toBe(1);

    // Module destroy clears remaining timers cleanly
    service.onModuleDestroy();
    expect(scheduler.getActiveTimerCount()).toBe(0);
    expect(timerAdapter.activeTimers).toHaveLength(0);
  });

  it('creates receipt cleanly and skips email when user has no email configured', async () => {
    await identityStore.updateUserProfile(
      asUserId('user-1'),
      { email: null },
      new Date(nowMs),
    );

    const booking = makeBookingRecord({
      id: asBookingId('booking-no-email'),
    });
    await bookingStore.createBooking(booking);

    bookingEvents.emit({
      type: 'booking.paid',
      booking,
      payment: makePaymentRecord({ bookingId: booking.id }),
      occurredAt: new Date(nowMs),
    });
    await flushMicrotasks();

    const receipt = await notificationsStore.findReceiptByBookingId(booking.id);
    expect(receipt).not.toBeNull();
    expect(sendReceiptMock).not.toHaveBeenCalled();
  });

  it('records FAILED status gracefully when SMS provider throws', async () => {
    sendAlertMock.mockRejectedValueOnce(new Error('SMS gateway unreachable'));

    const booking = makeBookingRecord({
      id: asBookingId('booking-fail-sms'),
      status: 'OVERSTAY',
    });
    await bookingStore.createBooking(booking);

    bookingEvents.emit({
      type: 'booking.overstay_detected',
      booking,
      overstayHours: 1,
      overstayAmount: 30,
      occurredAt: new Date(nowMs),
    });
    await flushMicrotasks();

    const logs = await notificationsStore.listNotificationLogsByBooking(
      booking.id,
    );
    expect(
      logs.find(
        (log) => log.channel === 'SMS' && log.eventType === 'OVERSTAY_ALERT',
      ),
    ).toMatchObject({
      status: 'FAILED',
      sentAt: null,
    });
  });
});
