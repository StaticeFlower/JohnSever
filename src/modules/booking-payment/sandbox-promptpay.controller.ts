import {
  Controller,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  UseGuards,
} from '@nestjs/common';
import {
  ApiCookieAuth,
  ApiOperation,
  ApiParam,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { ApiError } from '../../common/errors/api-error.js';
import {
  ApiNotFoundError,
  ApiUnauthorizedError,
} from '../../common/swagger/swagger.schemas.js';
import {
  CurrentUser,
  SessionAuthGuard,
} from '../identity/guards/session-auth.guard.js';
import type { CurrentUserPayload } from '../identity/identity.schemas.js';
import { BookingPaymentService } from './booking-payment.service.js';
import {
  BOOKING_PASS_DTO_SCHEMA,
  PAYMENT_STATUS_SCHEMA,
} from './booking-payment.swagger.js';
import type {
  BookingPassDto,
  PaymentStatusDto,
} from './booking-payment.types.js';

@ApiTags('Sandbox (Dev Only)')
@ApiCookieAuth('jh_session')
@Controller('sandbox/promptpay')
@UseGuards(SessionAuthGuard)
export class SandboxPromptPayController {
  constructor(private readonly bookingPaymentService: BookingPaymentService) {}

  @Post(':paymentId/confirm')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'จำลองการสแกนจ่าย PromptPay สำเร็จผ่าน Signed Webhook Pipeline (Dev/Demo เท่านั้น)',
    description:
      'ช่วยจำลองการยืนยันชำระเงิน PromptPay สำหรับการพัฒนาและสาธิต โดยระบบจะสร้าง Webhook Payload จริง ลงลายเซ็น HMAC-SHA256 ฝั่ง Server และส่งผ่านกลไกตรวจ Webhook จริงทั้งหมด (ปิดใช้งานอัตโนมัติด้วย 404 เมื่อ `NODE_ENV=production`)',
  })
  @ApiParam({
    name: 'paymentId',
    description: 'รหัสรายการชำระเงิน (UUID) ของผู้ใช้ปัจจุบัน',
    example: '9e20f1c0-6b4d-4c8f-8e7a-31f92a001234',
  })
  @ApiResponse({
    status: 200,
    description: 'จำลองชำระเงินสำเร็จ คืนสถานะการชำระและบัตรผ่าน LPR ล่าสุด',
    schema: {
      type: 'object',
      required: ['received', 'payment', 'booking'],
      properties: {
        received: { type: 'boolean' },
        payment: PAYMENT_STATUS_SCHEMA,
        booking: BOOKING_PASS_DTO_SCHEMA,
      },
      example: {
        received: true,
        payment: PAYMENT_STATUS_SCHEMA.example,
        booking: BOOKING_PASS_DTO_SCHEMA.example,
      },
    },
  })
  @ApiUnauthorizedError()
  @ApiNotFoundError(
    'PAYMENT_NOT_FOUND',
    'ไม่พบรายการชำระเงินที่ระบุ (หรือถูกปิดใช้งานใน Production)',
  )
  confirmSandboxPayment(
    @CurrentUser() user: CurrentUserPayload,
    @Param('paymentId') paymentId: string,
  ): Promise<{
    received: true;
    payment: PaymentStatusDto;
    booking: BookingPassDto;
  }> {
    if (process.env.NODE_ENV === 'production') {
      throw new ApiError(
        HttpStatus.NOT_FOUND,
        'NOT_FOUND',
        'Sandbox endpoint is disabled in production',
      );
    }

    return this.bookingPaymentService.confirmSandboxPayment(
      user.userId,
      paymentId,
    );
  }
}
