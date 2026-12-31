import { randomUUID } from 'node:crypto';
import {
  Inject,
  Injectable,
  Logger,
  type OnModuleDestroy,
  type OnModuleInit,
} from '@nestjs/common';
import type { Subscription } from 'rxjs';
import type { UserId } from '../../common/types/branded.js';
import { BookingEventsService } from '../booking-payment/booking-events.service.js';
import { BOOKING_STORE } from '../booking-payment/booking-payment.constants.js';
import type {
  BookingCompletedEvent,
  BookingExpiredEvent,
  BookingExtendedEvent,
  BookingOverstayDetectedEvent,
  BookingOverstayPaidEvent,
  BookingPaidEvent,
  BookingRecord,
} from '../booking-payment/booking-payment.types.js';
import type { BookingStore } from '../booking-payment/booking.store.js';
import { IdentityReader } from '../identity/identity.reader.js';
import { ExpiryReminderScheduler } from './expiry-reminder.scheduler.js';
import {
  EMAIL_RECEIPT_PROVIDER,
  NOTIFICATIONS_CLOCK,
  NOTIFICATIONS_HISTORY_STORE,
  SMS_ALERT_PROVIDER,
  type NotificationsClock,
} from './notifications-history.constants.js';
import type {
  ListNotificationsQueryInput,
  UpdateNotificationPreferencesInput,
} from './notifications-history.schemas.js';
import type { NotificationsHistoryStore } from './notifications-history.store.js';
import type {
  NotificationChannel,
  NotificationDeliveryStatus,
  NotificationEventType,
  NotificationLogItemDto,
  NotificationLogListResponse,
  NotificationLogRecord,
  NotificationPreferencesDto,
  ReceiptRecord,
} from './notifications-history.types.js';
import {
  maskEmailAddress,
  maskPhoneNumber,
  maskRecipientForDisplay,
} from './phone-mask.util.js';
import type { EmailReceiptProvider } from './providers/email-receipt.provider.js';
import type { SmsAlertProvider } from './providers/sms-alert.provider.js';

function formatBangkokTimeHHmm(date: Date): string {
  const shifted = new Date(date.getTime() + 7 * 60 * 60 * 1000);
  const hours = String(shifted.getUTCHours()).padStart(2, '0');
  const minutes = String(shifted.getUTCMinutes()).padStart(2, '0');
  return `${hours}:${minutes}`;
}

function computeBookingTotalAmount(
  booking: Pick<
    BookingRecord,
    'baseAmount' | 'bookingFee' | 'extendedAmount' | 'overstayAmount'
  >,
): number {
  return (
    booking.baseAmount +
    booking.bookingFee +
    booking.extendedAmount +
    booking.overstayAmount
  );
}

function toNotificationLogItemDto(
  record: NotificationLogRecord,
): NotificationLogItemDto {
  return {
    id: record.id,
    bookingId: record.bookingId,
    channel: record.channel,
    eventType: record.eventType,
    recipient: maskRecipientForDisplay(record.channel, record.recipient),
    payloadText: record.payloadText,
    status: record.status,
    sentAt: record.sentAt ? record.sentAt.toISOString() : null,
    createdAt: record.createdAt.toISOString(),
  };
}

@Injectable()
export class NotificationsService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(NotificationsService.name);
  private readonly subscriptions: Subscription[] = [];
  private readonly inFlightDedupKeys = new Set<string>();

  constructor(
    @Inject(NOTIFICATIONS_HISTORY_STORE)
    private readonly store: NotificationsHistoryStore,
    @Inject(BOOKING_STORE)
    private readonly bookingStore: BookingStore,
    private readonly bookingEvents: BookingEventsService,
    private readonly identityReader: IdentityReader,
    private readonly scheduler: ExpiryReminderScheduler,
    @Inject(SMS_ALERT_PROVIDER)
    private readonly smsProvider: SmsAlertProvider,
    @Inject(EMAIL_RECEIPT_PROVIDER)
    private readonly emailProvider: EmailReceiptProvider,
    @Inject(NOTIFICATIONS_CLOCK)
    private readonly clock: NotificationsClock,
  ) {}

  onModuleInit(): void {
    this.subscriptions.push(
      this.bookingEvents.on('booking.paid', (event) =>
        this.handleBookingPaid(event),
      ),
      this.bookingEvents.on('booking.extended', (event) =>
        this.handleBookingExtended(event),
      ),
      this.bookingEvents.on('booking.overstay_detected', (event) =>
        this.handleBookingOverstayDetected(event),
      ),
      this.bookingEvents.on('booking.overstay_paid', (event) =>
        this.handleBookingOverstayPaid(event),
      ),
      this.bookingEvents.on('booking.completed', (event) =>
        this.handleBookingTerminal(event),
      ),
      this.bookingEvents.on('booking.expired', (event) =>
        this.handleBookingTerminal(event),
      ),
    );
  }

  onModuleDestroy(): void {
    for (const subscription of this.subscriptions) {
      subscription.unsubscribe();
    }
    this.subscriptions.length = 0;
    this.inFlightDedupKeys.clear();
    this.scheduler.clearAll();
  }

  async getNotificationPreferences(
    userId: UserId,
  ): Promise<NotificationPreferencesDto> {
    return this.identityReader.getNotificationPreferences(userId);
  }

  async updateNotificationPreferences(
    userId: UserId,
    input: UpdateNotificationPreferencesInput,
  ): Promise<NotificationPreferencesDto> {
    return this.identityReader.updateNotificationPreferences(userId, input);
  }

  async listUserNotifications(
    userId: UserId,
    query: ListNotificationsQueryInput,
  ): Promise<NotificationLogListResponse> {
    const records = await this.store.listNotificationLogsByUser(userId, {
      bookingId: query.bookingId,
      limit: query.limit,
    });
    return {
      data: records.map(toNotificationLogItemDto),
    };
  }

  async handleBookingPaid(event: BookingPaidEvent): Promise<void> {
    const { booking } = event;
    const now = new Date(this.clock());
    const totalAmount = computeBookingTotalAmount(booking);

    const receipt = await this.store.upsertReceipt({
      id: randomUUID(),
      bookingId: booking.id,
      userId: booking.userId,
      totalAmount,
      bookingFee: booking.bookingFee,
      now,
    });

    this.schedulePreExpiryForBooking(booking.id, booking.endTime);

    const contact = await this.identityReader.getUserContact(booking.userId);
    if (!contact) {
      return;
    }

    const endTimeLabel = formatBangkokTimeHHmm(booking.endTime);
    const webPayload = `ชำระเงินสำเร็จ (${totalAmount} บาท) ออกใบเสร็จ ${receipt.receiptNumber} และตั้งเตือนก่อนหมดเวลา 15 นาที (ครบกำหนด ${endTimeLabel} น.) สำหรับทะเบียน ${booking.plateSnapshot} ที่ ${booking.lotName}`;

    await this.dispatchWebNotification({
      userId: booking.userId,
      bookingId: booking.id,
      eventType: 'PAYMENT_RECEIPT',
      recipient: contact.phoneNumber,
      payloadText: webPayload,
      now,
    });

    await this.dispatchReceiptEmail({
      booking,
      receipt,
      totalAmount,
      recipientEmail: contact.email,
      fallbackRecipient: contact.phoneNumber,
      notifyReceiptEmail: contact.notificationPrefs.notifyReceiptEmail,
      reasonLabel: 'ชำระค่าจอดรถ',
      now,
    });
  }

  async handleBookingExtended(event: BookingExtendedEvent): Promise<void> {
    const { booking, newEndTime, additionalHours } = event;
    const now = new Date(this.clock());
    const totalAmount = computeBookingTotalAmount(booking);

    const receipt = await this.store.upsertReceipt({
      id: randomUUID(),
      bookingId: booking.id,
      userId: booking.userId,
      totalAmount,
      bookingFee: booking.bookingFee,
      now,
    });

    // Cancel and replace the previous 15-minute pre-expiry timer with the new endTime
    this.schedulePreExpiryForBooking(booking.id, newEndTime);

    const contact = await this.identityReader.getUserContact(booking.userId);
    if (!contact) {
      return;
    }

    const newEndTimeLabel = formatBangkokTimeHHmm(newEndTime);
    const webPayload = `ต่อเวลาจอด +${additionalHours} ชม. สำเร็จ (ครบกำหนดใหม่ ${newEndTimeLabel} น.) อัปเดตใบเสร็จ ${receipt.receiptNumber} ยอดรวม ${totalAmount} บาท และเลื่อนเวลาเตือนก่อนหมดเวลา 15 นาทีแล้ว`;

    await this.dispatchWebNotification({
      userId: booking.userId,
      bookingId: booking.id,
      eventType: 'PAYMENT_RECEIPT',
      recipient: contact.phoneNumber,
      payloadText: webPayload,
      now,
    });

    await this.dispatchReceiptEmail({
      booking,
      receipt,
      totalAmount,
      recipientEmail: contact.email,
      fallbackRecipient: contact.phoneNumber,
      notifyReceiptEmail: contact.notificationPrefs.notifyReceiptEmail,
      reasonLabel: `ต่อเวลาจอด (+${additionalHours} ชม.)`,
      now,
    });
  }

  async handleBookingOverstayDetected(
    event: BookingOverstayDetectedEvent,
  ): Promise<void> {
    const { booking, overstayHours, overstayAmount } = event;
    const now = new Date(this.clock());

    this.scheduler.cancelPreExpiryReminder(booking.id);

    const contact = await this.identityReader.getUserContact(booking.userId);
    if (!contact) {
      return;
    }

    const settlementLink = `/bookings/${booking.id}`;
    const payloadText = `แจ้งเตือนจอดเกินเวลา: ทะเบียน ${booking.plateSnapshot} ที่ ${booking.lotName} เกินเวลา ${overstayHours} ชม. ยอดชำระส่วนต่าง ${overstayAmount} บาท ชำระผ่าน PromptPay ทันทีที่ ${settlementLink}`;

    await this.dispatchWebNotification({
      userId: booking.userId,
      bookingId: booking.id,
      eventType: 'OVERSTAY_ALERT',
      recipient: contact.phoneNumber,
      payloadText,
      now,
    });

    await this.dispatchSmsAlert({
      userId: booking.userId,
      bookingId: booking.id,
      eventType: 'OVERSTAY_ALERT',
      phoneNumber: contact.phoneNumber,
      payloadText,
      enabledByPreference: contact.notificationPrefs.notifyOverstaySms,
      now,
    });
  }

  async handleBookingOverstayPaid(
    event: BookingOverstayPaidEvent,
  ): Promise<void> {
    const { booking, overstayHours } = event;
    const now = new Date(this.clock());
    const totalAmount = computeBookingTotalAmount(booking);

    const receipt = await this.store.upsertReceipt({
      id: randomUUID(),
      bookingId: booking.id,
      userId: booking.userId,
      totalAmount,
      bookingFee: booking.bookingFee,
      now,
    });

    const contact = await this.identityReader.getUserContact(booking.userId);
    if (!contact) {
      return;
    }

    const webPayload = `ชำระค่าจอดเกินเวลา (${overstayHours} ชม.) สำเร็จ อัปเดตใบเสร็จ ${receipt.receiptNumber} ยอดรวมสุทธิ ${totalAmount} บาท พร้อมเปิดไม้กั้นขาออกแล้ว`;

    await this.dispatchWebNotification({
      userId: booking.userId,
      bookingId: booking.id,
      eventType: 'PAYMENT_RECEIPT',
      recipient: contact.phoneNumber,
      payloadText: webPayload,
      now,
    });

    await this.dispatchReceiptEmail({
      booking,
      receipt,
      totalAmount,
      recipientEmail: contact.email,
      fallbackRecipient: contact.phoneNumber,
      notifyReceiptEmail: contact.notificationPrefs.notifyReceiptEmail,
      reasonLabel: 'ชำระค่าจอดเกินเวลา (Overstay)',
      now,
    });
  }

  handleBookingTerminal(
    event: BookingCompletedEvent | BookingExpiredEvent,
  ): void {
    this.scheduler.cancelPreExpiryReminder(event.booking.id);
  }

  async dispatchPreExpiryReminder(
    bookingId: string,
    scheduledEndTime: Date,
  ): Promise<void> {
    const booking = await this.bookingStore.findBookingById(bookingId);
    if (!booking) {
      return;
    }

    if (booking.status !== 'PAID' && booking.status !== 'ACTIVE_IN_LOT') {
      return;
    }

    if (booking.endTime.getTime() !== scheduledEndTime.getTime()) {
      return;
    }

    const contact = await this.identityReader.getUserContact(booking.userId);
    if (!contact) {
      return;
    }

    const now = new Date(this.clock());
    const endTimeLabel = formatBangkokTimeHHmm(booking.endTime);
    const bookingLink = `/bookings/${booking.id}`;
    const payloadText = `เตือนก่อนหมดเวลา 15 นาที: ทะเบียน ${booking.plateSnapshot} ที่ ${booking.lotName} จะครบกำหนดเวลา ${endTimeLabel} น. กดต่อเวลาได้ที่ ${bookingLink}`;

    await this.dispatchWebNotification({
      userId: booking.userId,
      bookingId: booking.id,
      eventType: 'PRE_EXPIRY_15M',
      recipient: contact.phoneNumber,
      payloadText,
      now,
    });

    await this.dispatchSmsAlert({
      userId: booking.userId,
      bookingId: booking.id,
      eventType: 'PRE_EXPIRY_15M',
      phoneNumber: contact.phoneNumber,
      payloadText,
      enabledByPreference: contact.notificationPrefs.notifyPreExpirySms,
      now,
    });
  }

  private schedulePreExpiryForBooking(bookingId: string, endTime: Date): void {
    const targetEndTime = new Date(endTime.getTime());
    this.scheduler.schedulePreExpiryReminder(bookingId, targetEndTime, () =>
      this.dispatchPreExpiryReminder(bookingId, targetEndTime),
    );
  }

  private async dispatchWebNotification(params: {
    userId: UserId;
    bookingId: string;
    eventType: NotificationEventType;
    recipient: string;
    payloadText: string;
    now: Date;
  }): Promise<void> {
    await this.withDedupGuard(
      params.bookingId,
      'WEB',
      params.eventType,
      params.payloadText,
      async () => {
        await this.store.saveNotificationLog({
          id: randomUUID(),
          userId: params.userId,
          bookingId: params.bookingId,
          channel: 'WEB',
          eventType: params.eventType,
          recipient: params.recipient,
          payloadText: params.payloadText,
          status: 'SENT',
          sentAt: params.now,
          createdAt: params.now,
        });
      },
    );
  }

  private async dispatchSmsAlert(params: {
    userId: UserId;
    bookingId: string;
    eventType: 'PRE_EXPIRY_15M' | 'OVERSTAY_ALERT';
    phoneNumber: string;
    payloadText: string;
    enabledByPreference: boolean;
    now: Date;
  }): Promise<void> {
    await this.withDedupGuard(
      params.bookingId,
      'SMS',
      params.eventType,
      params.payloadText,
      async () => {
        if (!params.enabledByPreference) {
          await this.store.saveNotificationLog({
            id: randomUUID(),
            userId: params.userId,
            bookingId: params.bookingId,
            channel: 'SMS',
            eventType: params.eventType,
            recipient: params.phoneNumber,
            payloadText: params.payloadText,
            status: 'SKIPPED_BY_PREF',
            sentAt: null,
            createdAt: params.now,
          });
          return;
        }

        let status: NotificationDeliveryStatus = 'SENT';
        let sentAt: Date | null = params.now;

        try {
          await this.smsProvider.sendAlert({
            toPhoneNumber: params.phoneNumber,
            maskedPhoneNumber: maskPhoneNumber(params.phoneNumber),
            bookingId: params.bookingId,
            eventType: params.eventType,
            message: params.payloadText,
          });
        } catch (err: unknown) {
          status = 'FAILED';
          sentAt = null;
          this.logger.error(
            `SMS alert failed for booking ${params.bookingId}: ${err instanceof Error ? err.message : String(err)}`,
          );
        }

        await this.store.saveNotificationLog({
          id: randomUUID(),
          userId: params.userId,
          bookingId: params.bookingId,
          channel: 'SMS',
          eventType: params.eventType,
          recipient: params.phoneNumber,
          payloadText: params.payloadText,
          status,
          sentAt,
          createdAt: params.now,
        });
      },
    );
  }

  private async dispatchReceiptEmail(params: {
    booking: BookingRecord;
    receipt: ReceiptRecord;
    totalAmount: number;
    recipientEmail: string | null;
    fallbackRecipient: string;
    notifyReceiptEmail: boolean;
    reasonLabel: string;
    now: Date;
  }): Promise<void> {
    const payloadText = `ใบเสร็จรับเงินอิเล็กทรอนิกส์เลขที่ ${params.receipt.receiptNumber} (${params.reasonLabel}) การจอง #${params.booking.bookingCode} ที่ ${params.booking.lotName} ทะเบียน ${params.booking.plateSnapshot} ยอดรวมสุทธิ ${params.totalAmount} บาท`;

    if (!params.notifyReceiptEmail) {
      await this.withDedupGuard(
        params.booking.id,
        'EMAIL',
        'PAYMENT_RECEIPT',
        payloadText,
        async () => {
          await this.store.saveNotificationLog({
            id: randomUUID(),
            userId: params.booking.userId,
            bookingId: params.booking.id,
            channel: 'EMAIL',
            eventType: 'PAYMENT_RECEIPT',
            recipient: params.recipientEmail ?? params.fallbackRecipient,
            payloadText,
            status: 'SKIPPED_BY_PREF',
            sentAt: null,
            createdAt: params.now,
          });
        },
      );
      return;
    }

    // If user hasn't configured an email yet, e-Receipt is still saved in-app and email send is skipped cleanly.
    if (!params.recipientEmail || params.recipientEmail.trim().length === 0) {
      return;
    }

    const emailAddress = params.recipientEmail.trim();
    await this.withDedupGuard(
      params.booking.id,
      'EMAIL',
      'PAYMENT_RECEIPT',
      payloadText,
      async () => {
        let status: NotificationDeliveryStatus = 'SENT';
        let sentAt: Date | null = params.now;

        try {
          await this.emailProvider.sendReceipt({
            toEmail: emailAddress,
            maskedEmail: maskEmailAddress(emailAddress),
            bookingId: params.booking.id,
            receiptNumber: params.receipt.receiptNumber,
            subject: `ใบเสร็จรับเงินอิเล็กทรอนิกส์ ${params.receipt.receiptNumber} — John Hub`,
            bodyText: payloadText,
            totalAmount: params.totalAmount,
          });
        } catch (err: unknown) {
          status = 'FAILED';
          sentAt = null;
          this.logger.error(
            `Email receipt failed for booking ${params.booking.id}: ${err instanceof Error ? err.message : String(err)}`,
          );
        }

        await this.store.saveNotificationLog({
          id: randomUUID(),
          userId: params.booking.userId,
          bookingId: params.booking.id,
          channel: 'EMAIL',
          eventType: 'PAYMENT_RECEIPT',
          recipient: emailAddress,
          payloadText,
          status,
          sentAt,
          createdAt: params.now,
        });
      },
    );
  }

  private async withDedupGuard(
    bookingId: string,
    channel: NotificationChannel,
    eventType: NotificationEventType,
    payloadText: string,
    work: () => Promise<void>,
  ): Promise<void> {
    const key = `${bookingId}\u0000${channel}\u0000${eventType}\u0000${payloadText}`;
    if (this.inFlightDedupKeys.has(key)) {
      return;
    }

    const alreadyLogged = await this.store.hasNotificationLog(
      bookingId,
      channel,
      eventType,
      payloadText,
    );
    if (alreadyLogged) {
      return;
    }

    this.inFlightDedupKeys.add(key);
    try {
      const recheck = await this.store.hasNotificationLog(
        bookingId,
        channel,
        eventType,
        payloadText,
      );
      if (recheck) {
        return;
      }
      await work();
    } finally {
      this.inFlightDedupKeys.delete(key);
    }
  }
}
