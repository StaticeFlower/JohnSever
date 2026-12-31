import { Controller, Get, Param, UseGuards } from '@nestjs/common';
import {
  ApiCookieAuth,
  ApiOperation,
  ApiParam,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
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
import { PAYMENT_STATUS_SCHEMA } from './booking-payment.swagger.js';
import type { PaymentStatusDto } from './booking-payment.types.js';

@ApiTags('Booking & Payment')
@ApiCookieAuth('jh_session')
@Controller('payments')
@UseGuards(SessionAuthGuard)
export class PaymentsController {
  constructor(private readonly bookingPaymentService: BookingPaymentService) {}

  @Get(':paymentId')
  @ApiOperation({
    summary: 'ตรวจสอบสถานะรายการชำระเงิน PromptPay (Polling)',
    description:
      'ใช้สำหรับให้หน้าจอรอชำระเงินตรวจสอบสถานะรายการชำระ (`PENDING`, `PAID`, `EXPIRED`) ของผู้ใช้เจ้าของรายการเท่านั้น หากเลยเวลาหมดอายุ 5 นาทีระบบจะอัปเดตสถานะเป็น `EXPIRED` และคืนช่องจอดอัตโนมัติ',
  })
  @ApiParam({
    name: 'paymentId',
    description: 'รหัสรายการชำระเงิน (UUID)',
    example: '9e20f1c0-6b4d-4c8f-8e7a-31f92a001234',
  })
  @ApiResponse({
    status: 200,
    description: 'คืนสถานะล่าสุดของรายการชำระเงิน',
    schema: PAYMENT_STATUS_SCHEMA,
  })
  @ApiUnauthorizedError()
  @ApiNotFoundError(
    'PAYMENT_NOT_FOUND',
    'ไม่พบรายการชำระเงินที่ระบุ',
    'ไม่พบรายการชำระเงินหรือเป็นของผู้ใช้อื่น (404)',
  )
  getPaymentStatus(
    @CurrentUser() user: CurrentUserPayload,
    @Param('paymentId') paymentId: string,
  ): Promise<PaymentStatusDto> {
    return this.bookingPaymentService.getPaymentStatus(user.userId, paymentId);
  }
}
