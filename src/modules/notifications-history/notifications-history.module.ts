import { Module } from '@nestjs/common';
import { BookingPaymentModule } from '../booking-payment/booking-payment.module.js';
import { IdentityModule } from '../identity/identity.module.js';
import { AccountHistoryController } from './account-history.controller.js';
import {
  ExpiryReminderScheduler,
  defaultTimerAdapter,
} from './expiry-reminder.scheduler.js';
import { HistoryReceiptService } from './history-receipt.service.js';
import { InMemoryNotificationsHistoryStore } from './in-memory-notifications-history.store.js';
import {
  EMAIL_RECEIPT_PROVIDER,
  NOTIFICATIONS_CLOCK,
  NOTIFICATIONS_HISTORY_STORE,
  PRE_EXPIRY_TIMER_ADAPTER,
  SMS_ALERT_PROVIDER,
} from './notifications-history.constants.js';
import { NotificationsService } from './notifications.service.js';
import { ConsoleMockEmailReceiptProvider } from './providers/email-receipt.provider.js';
import { ConsoleMockSmsAlertProvider } from './providers/sms-alert.provider.js';

@Module({
  imports: [IdentityModule, BookingPaymentModule],
  controllers: [AccountHistoryController],
  providers: [
    InMemoryNotificationsHistoryStore,
    {
      provide: NOTIFICATIONS_HISTORY_STORE,
      useExisting: InMemoryNotificationsHistoryStore,
    },
    ConsoleMockSmsAlertProvider,
    {
      provide: SMS_ALERT_PROVIDER,
      useExisting: ConsoleMockSmsAlertProvider,
    },
    ConsoleMockEmailReceiptProvider,
    {
      provide: EMAIL_RECEIPT_PROVIDER,
      useExisting: ConsoleMockEmailReceiptProvider,
    },
    {
      provide: NOTIFICATIONS_CLOCK,
      useValue: () => Date.now(),
    },
    {
      provide: PRE_EXPIRY_TIMER_ADAPTER,
      useValue: defaultTimerAdapter,
    },
    ExpiryReminderScheduler,
    NotificationsService,
    HistoryReceiptService,
  ],
  exports: [
    NotificationsService,
    HistoryReceiptService,
    ExpiryReminderScheduler,
    NOTIFICATIONS_HISTORY_STORE,
  ],
})
export class NotificationsHistoryModule {}
