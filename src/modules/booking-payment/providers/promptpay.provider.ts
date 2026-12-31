import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { PROMPTPAY_WEBHOOK_SECRET } from '../booking-payment.constants.js';

export interface CreatePromptPayQrInput {
  paymentId: string;
  bookingCode: string;
  amount: number;
  expiresAt: Date;
}

export interface PromptPayQrResult {
  providerRef: string;
  qrPayload: string;
}

export interface PromptPayProvider {
  createDynamicQr(input: CreatePromptPayQrInput): Promise<PromptPayQrResult>;
  signWebhookPayload(rawPayload: Buffer | string): string;
  verifyWebhookSignature(
    rawPayload: Buffer | string,
    signatureHeader: string | undefined,
  ): boolean;
}

function tlv(tag: string, value: string): string {
  const len = value.length.toString().padStart(2, '0');
  return `${tag}${len}${value}`;
}

function crc16Ccitt(payload: string): string {
  let crc = 0xffff;
  for (let i = 0; i < payload.length; i += 1) {
    crc ^= payload.charCodeAt(i) << 8;
    for (let bit = 0; bit < 8; bit += 1) {
      if ((crc & 0x8000) !== 0) {
        crc = ((crc << 1) ^ 0x1021) & 0xffff;
      } else {
        crc = (crc << 1) & 0xffff;
      }
    }
  }
  return crc.toString(16).toUpperCase().padStart(4, '0');
}

export function buildEmvCoPromptPayPayload(
  amount: number,
  reference: string,
): string {
  const merchantAccountInfo =
    tlv('00', 'A000000677010111') + tlv('01', '0066800000000');
  const additionalData = tlv('05', reference.slice(0, 25));
  const amountStr = amount.toFixed(2);
  const withoutCrc =
    tlv('00', '01') +
    tlv('01', '12') +
    tlv('29', merchantAccountInfo) +
    tlv('53', '764') +
    tlv('54', amountStr) +
    tlv('58', 'TH') +
    tlv('59', 'JOHN HUB PARKING') +
    tlv('60', 'BANGKOK') +
    tlv('62', additionalData) +
    '6304';

  return `${withoutCrc}${crc16Ccitt(withoutCrc)}`;
}

@Injectable()
export class SandboxPromptPayProvider implements PromptPayProvider {
  constructor(
    @Inject(PROMPTPAY_WEBHOOK_SECRET) private readonly webhookSecret: string,
  ) {}

  async createDynamicQr(
    input: CreatePromptPayQrInput,
  ): Promise<PromptPayQrResult> {
    const providerRef = `PP-${randomUUID().replace(/-/g, '').slice(0, 16).toUpperCase()}`;
    const qrPayload = buildEmvCoPromptPayPayload(
      input.amount,
      `${input.bookingCode}-${providerRef.slice(-6)}`,
    );
    return {
      providerRef,
      qrPayload,
    };
  }

  signWebhookPayload(rawPayload: Buffer | string): string {
    return createHmac('sha256', this.webhookSecret)
      .update(rawPayload)
      .digest('hex');
  }

  verifyWebhookSignature(
    rawPayload: Buffer | string,
    signatureHeader: string | undefined,
  ): boolean {
    if (!signatureHeader) {
      return false;
    }
    const normalized = signatureHeader
      .trim()
      .replace(/^sha256=/i, '')
      .toLowerCase();
    if (!/^[a-f0-9]{64}$/.test(normalized)) {
      return false;
    }

    const expectedHex = this.signWebhookPayload(rawPayload);
    const actualBuf = Buffer.from(normalized, 'hex');
    const expectedBuf = Buffer.from(expectedHex, 'hex');
    if (actualBuf.length !== expectedBuf.length) {
      return false;
    }
    return timingSafeEqual(actualBuf, expectedBuf);
  }
}
