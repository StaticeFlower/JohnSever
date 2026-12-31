import { Injectable, Logger } from '@nestjs/common';

export interface SendOtpPayload {
  phoneNumber: string;
  otpCode: string;
  refCode: string;
  expiresInSeconds: number;
}

export interface SmsOtpProvider {
  sendOtp(payload: SendOtpPayload): Promise<void>;
}

@Injectable()
export class ConsoleMockSmsProvider implements SmsOtpProvider {
  private readonly logger = new Logger(ConsoleMockSmsProvider.name);

  async sendOtp(payload: SendOtpPayload): Promise<void> {
    if (process.env.NODE_ENV === 'production') {
      this.logger.warn(
        `[MOCK SMS] Production SMS provider is not configured. Ref=${payload.refCode} To=${payload.phoneNumber} OTP=******`,
      );
      return;
    }

    this.logger.log(
      `[MOCK SMS] To=${payload.phoneNumber} Ref=${payload.refCode} OTP=${payload.otpCode} (expires in ${payload.expiresInSeconds}s)`,
    );
  }
}
