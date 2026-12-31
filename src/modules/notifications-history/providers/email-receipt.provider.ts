import { Injectable, Logger } from '@nestjs/common';

export interface SendEmailReceiptPayload {
  toEmail: string;
  maskedEmail: string;
  bookingId: string;
  receiptNumber: string;
  subject: string;
  bodyText: string;
  totalAmount: number;
}

export interface EmailReceiptProvider {
  sendReceipt(payload: SendEmailReceiptPayload): Promise<void>;
}

@Injectable()
export class ConsoleMockEmailReceiptProvider implements EmailReceiptProvider {
  private readonly logger = new Logger(ConsoleMockEmailReceiptProvider.name);

  sendReceipt(payload: SendEmailReceiptPayload): Promise<void> {
    this.logger.log(
      `[DEV EMAIL RECEIPT] to=${payload.maskedEmail} receipt=${payload.receiptNumber} bookingId=${payload.bookingId} total=${payload.totalAmount} THB subject="${payload.subject}"`,
    );
    return Promise.resolve();
  }
}
