import {
  Controller,
  Headers,
  HttpCode,
  HttpStatus,
  Post,
  Req,
  type RawBodyRequest,
} from '@nestjs/common';
import {
  ApiBody,
  ApiHeader,
  ApiOperation,
  ApiResponse,
  ApiSecurity,
  ApiTags,
} from '@nestjs/swagger';
import type { Request } from 'express';
import {
  ApiGoneError,
  ApiNotFoundError,
  ApiUnauthorizedError,
  ApiValidationError,
} from '../../common/swagger/swagger.schemas.js';
import { BookingPaymentService } from './booking-payment.service.js';

@ApiTags('Booking & Payment')
@ApiSecurity('webhook-signature')
@Controller('webhooks')
export class PromptPayWebhookController {
  constructor(private readonly bookingPaymentService: BookingPaymentService) {}

  @Post('promptpay')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'รับ Signed Webhook ยืนยันผลการชำระเงินจาก PromptPay Gateway',
    description:
      'ตรวจสอบลายเซ็น `X-Webhook-Signature` (HMAC-SHA256) กับ `req.rawBody` แบบ Constant-time และทำงานแบบ Idempotent ตาม `providerRef` เพื่อเปลี่ยนสถานะการจอง (`HOLD -> PAID`, ขยายเวลา `EXTEND`, หรือปลดล็อก `OVERSTAY`) และส่ง Domain Event ไปยังโมดูล `lpr-sync` และ `notifications-history`',
  })
  @ApiHeader({
    name: 'X-Webhook-Signature',
    required: true,
    description: 'ลายเซ็น HMAC-SHA256 (hex หรือ sha256=<hex>) ของ Raw Request Body',
    example:
      'a8f5f167f44f4964e6c998dee827110c9c6b4d4a9f1b11a2b3c4d5e6f7a8b9c0',
  })
  @ApiBody({
    description: 'ข้อมูลเหตุการณ์ชำระเงินจาก Payment Gateway',
    schema: {
      type: 'object',
      required: ['eventId', 'providerRef', 'amount', 'status'],
      properties: {
        eventId: { type: 'string', description: 'รหัสเหตุการณ์จาก Gateway' },
        providerRef: {
          type: 'string',
          description: 'รหัสอ้างอิงรายการชำระเงินที่ตรงกับตอนสร้าง QR',
        },
        amount: { type: 'integer', minimum: 1, description: 'ยอดชำระเป็นบาท' },
        status: { type: 'string', enum: ['PAID', 'EXPIRED'] },
        paidAt: {
          type: 'string',
          format: 'date-time',
          description: 'เวลาชำระเงินสำเร็จ (ISO-8601)',
        },
      },
      example: {
        eventId: 'evt-promptpay-20260601-0001',
        providerRef: 'PP-A1B2C3D4E5F60708',
        amount: 60,
        status: 'PAID',
        paidAt: '2026-06-01T10:00:18.000Z',
      },
    },
  })
  @ApiResponse({
    status: 200,
    description: 'รับและประมวลผล Webhook สำเร็จ (Idempotent หากส่งซ้ำ)',
    schema: {
      type: 'object',
      required: ['received'],
      properties: {
        received: { type: 'boolean' },
      },
      example: { received: true },
    },
  })
  @ApiUnauthorizedError(
    'INVALID_WEBHOOK_SIGNATURE',
    'ลายเซ็น Webhook PromptPay ไม่ถูกต้อง',
    'ไม่มี Raw Body หรือลายเซ็น HMAC ไม่ตรง (401)',
  )
  @ApiNotFoundError('PAYMENT_NOT_FOUND', 'ไม่พบรายการชำระเงินที่ตรงกับ providerRef')
  @ApiGoneError(
    'BOOKING_HOLD_EXPIRED',
    'หมดเวลาชำระเงิน 5 นาทีแล้ว กรุณาทำรายการจองใหม่',
    'รายการ Hold หมดอายุแล้ว (410)',
  )
  @ApiValidationError(
    'ยอดเงินที่ได้รับไม่ตรงกับรายการชำระเงิน',
    'โครงสร้าง Payload ไม่ถูกต้องหรือยอดเงินไม่ตรง (422)',
  )
  handlePromptPayWebhook(
    @Req() req: RawBodyRequest<Request>,
    @Headers('x-webhook-signature') signature: string | undefined,
  ): Promise<{ received: true }> {
    return this.bookingPaymentService.verifyAndProcessWebhook(
      req.rawBody,
      signature,
    );
  }
}
