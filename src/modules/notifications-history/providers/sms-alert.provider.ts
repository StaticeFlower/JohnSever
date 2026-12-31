import { Injectable, Logger } from '@nestjs/common';

export interface SendSmsAlertPayload {
  toPhoneNumber: string;
  maskedPhoneNumber: string;
  bookingId: string;
  eventType: 'PRE_EXPIRY_15M' | 'OVERSTAY_ALERT';
  message: string;
}

export interface SmsAlertProvider {
  sendAlert(payload: SendSmsAlertPayload): Promise<void>;
}

@Injectable()
export class ConsoleMockSmsAlertProvider implements SmsAlertProvider {
  private readonly logger = new Logger(ConsoleMockSmsAlertProvider.name);

  sendAlert(payload: SendSmsAlertPayload): Promise<void> {
    this.logger.log(
      `[DEV SMS ALERT] to=${payload.maskedPhoneNumber} bookingId=${payload.bookingId} event=${payload.eventType} text="${payload.message}"`,
    );
    return Promise.resolve();
  }
}
