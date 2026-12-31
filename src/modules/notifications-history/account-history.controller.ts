import {
  Body,
  Controller,
  Get,
  HttpStatus,
  Param,
  Patch,
  Query,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBody,
  ApiCookieAuth,
  ApiOperation,
  ApiParam,
  ApiQuery,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe.js';
import {
  ApiNotFoundError,
  ApiUnauthorizedError,
  ApiValidationError,
} from '../../common/swagger/swagger.schemas.js';
import {
  CurrentUser,
  SessionAuthGuard,
} from '../identity/guards/session-auth.guard.js';
import type { CurrentUserPayload } from '../identity/identity.schemas.js';
import { HistoryReceiptService } from './history-receipt.service.js';
import {
  BookingHistoryQuerySchema,
  ListNotificationsQuerySchema,
  UpdateNotificationPreferencesSchema,
  type BookingHistoryQueryInput,
  type ListNotificationsQueryInput,
  type UpdateNotificationPreferencesInput,
} from './notifications-history.schemas.js';
import {
  BOOKING_HISTORY_PAGINATED_RESPONSE_SCHEMA,
  NOTIFICATION_LOG_LIST_RESPONSE_SCHEMA,
  NOTIFICATION_PREFERENCES_SCHEMA,
  PARKING_SUMMARY_RESPONSE_SCHEMA,
  RECEIPT_RESPONSE_SCHEMA,
  UPDATE_NOTIFICATION_PREFERENCES_BODY_SCHEMA,
} from './notifications-history.swagger.js';
import type {
  BookingHistoryItemDto,
  NotificationLogListResponse,
  NotificationPreferencesDto,
  PaginatedResponse,
  ParkingSummaryDto,
  ReceiptDto,
} from './notifications-history.types.js';
import { NotificationsService } from './notifications.service.js';

@ApiTags('Notifications & History')
@ApiCookieAuth('jh_session')
@Controller()
@UseGuards(SessionAuthGuard)
export class AccountHistoryController {
  constructor(
    private readonly historyReceiptService: HistoryReceiptService,
    private readonly notificationsService: NotificationsService,
  ) {}

  @Get('bookings')
  @ApiOperation({
    summary: 'ดูประวัติการจองที่จอดรถแบบแบ่งหน้า',
    description:
      'ดึงรายการจองของผู้ใช้ที่เข้าสู่ระบบเรียงจากใหม่ไปเก่า รองรับการกรองสถานะ `ALL` (ทั้งหมด), `ACTIVE` (รวมสถานะ `HOLD`, `PAID`, `ACTIVE_IN_LOT`, `OVERSTAY`) และ `COMPLETED` (เสร็จสิ้น) พร้อมข้อมูลแบ่งหน้า (Pagination) และเลขที่ใบเสร็จอิเล็กทรอนิกส์',
  })
  @ApiQuery({
    name: 'status',
    required: false,
    description:
      'ตัวกรองสถานะการจอง (`ACTIVE` รวม HOLD, PAID, ACTIVE_IN_LOT, OVERSTAY)',
    schema: {
      type: 'string',
      enum: ['ALL', 'ACTIVE', 'COMPLETED'],
      default: 'ALL',
      example: 'ALL',
    },
  })
  @ApiQuery({
    name: 'page',
    required: false,
    description: 'หมายเลขหน้า (เริ่มจาก 1)',
    schema: {
      type: 'integer',
      minimum: 1,
      default: 1,
      example: 1,
    },
  })
  @ApiQuery({
    name: 'pageSize',
    required: false,
    description: 'จำนวนรายการต่อหน้า (สูงสุด 100 รายการ)',
    schema: {
      type: 'integer',
      minimum: 1,
      maximum: 100,
      default: 20,
      example: 20,
    },
  })
  @ApiResponse({
    status: HttpStatus.OK,
    description: 'ดึงรายการประวัติการจองสำเร็จ',
    schema: BOOKING_HISTORY_PAGINATED_RESPONSE_SCHEMA,
  })
  @ApiUnauthorizedError()
  @ApiValidationError(
    'พารามิเตอร์ค้นหาประวัติการจองไม่ถูกต้อง',
    'พารามิเตอร์ Query ไม่ผ่านการตรวจสอบ (422 Unprocessable Entity)',
    { issues: [{ path: 'page', message: 'หน้าต้องมากกว่าหรือเท่ากับ 1' }] },
  )
  listBookings(
    @CurrentUser() user: CurrentUserPayload,
    @Query(new ZodValidationPipe(BookingHistoryQuerySchema))
    query: BookingHistoryQueryInput,
  ): Promise<PaginatedResponse<BookingHistoryItemDto>> {
    return this.historyReceiptService.listBookingHistory(user.userId, query);
  }

  @Get('users/me/parking-summary')
  @ApiOperation({
    summary: 'ดูสถิติการจอดรถสะสมและยอดประหยัดค่าธรรมเนียมจอง',
    description:
      'สรุปจำนวนการจองที่ชำระเงินสำเร็จแล้ว (`PAID`, `ACTIVE_IN_LOT`, `OVERSTAY`, `COMPLETED`) ชั่วโมงจอดรถสะสม (รวมชั่วโมงที่ต่อเวลา) และยอดประหยัดค่าธรรมเนียมการจองโดยอ้างอิงเรตกลางตลาด `30 บาท/ครั้ง` อย่างโปร่งใส (ไม่นับรายการ `HOLD` ที่ยังไม่ชำระหรือ `EXPIRED`)',
  })
  @ApiResponse({
    status: HttpStatus.OK,
    description: 'ดึงข้อมูลสถิติการจอดรถสะสมสำเร็จ',
    schema: PARKING_SUMMARY_RESPONSE_SCHEMA,
  })
  @ApiUnauthorizedError()
  getParkingSummary(
    @CurrentUser() user: CurrentUserPayload,
  ): Promise<ParkingSummaryDto> {
    return this.historyReceiptService.getParkingSummary(user.userId);
  }

  @Get('bookings/:bookingId/receipt')
  @ApiOperation({
    summary: 'ดูใบเสร็จรับเงินอิเล็กทรอนิกส์ (e-Receipt)',
    description:
      'ดึงรายละเอียดใบเสร็จรับเงินอิเล็กทรอนิกส์ (`RCP-YYYYMM-XXXXX`) สำหรับการจองที่ชำระเงินแล้ว แสดงรายการชำระแยกประเภท (`INITIAL`, `EXTEND`, `OVERSTAY`), ค่าธรรมเนียมจอง `0 บาท`, ยอดรวมสุทธิ และช่องทาง `Thai QR PromptPay` โดยตรวจสอบสิทธิ์เจ้าของใบจองอย่างเข้มงวด (คืนค่า `404 BOOKING_NOT_FOUND` หากเข้าถึงใบจองของผู้อื่น)',
  })
  @ApiParam({
    name: 'bookingId',
    required: true,
    description: 'รหัสอ้างอิงรายการจอง (Booking ID)',
    schema: {
      type: 'string',
      format: 'uuid',
      example: '8c5a8b60-2c1e-4b92-a3f0-1d4e9a7c2b10',
    },
  })
  @ApiResponse({
    status: HttpStatus.OK,
    description: 'ดึงข้อมูลใบเสร็จอิเล็กทรอนิกส์สำเร็จ',
    schema: RECEIPT_RESPONSE_SCHEMA,
  })
  @ApiUnauthorizedError()
  @ApiNotFoundError(
    'BOOKING_NOT_FOUND',
    'ไม่พบรายการจองหรือใบเสร็จรับเงิน',
    'ไม่พบรายการจอง ไม่ใช่เจ้าของใบจอง หรือการจองยังไม่ได้ชำระเงิน (BOOKING_NOT_FOUND / RECEIPT_NOT_FOUND)',
  )
  getReceipt(
    @CurrentUser() user: CurrentUserPayload,
    @Param('bookingId') bookingId: string,
  ): Promise<ReceiptDto> {
    return this.historyReceiptService.getReceipt(user.userId, bookingId);
  }

  @Get('users/me/notification-preferences')
  @ApiOperation({
    summary: 'ดูการตั้งค่าการแจ้งเตือนผ่านเว็บ SMS และอีเมล',
    description:
      'ดึงค่าสวิตช์การแจ้งเตือนทั้ง 3 รายการของผู้ใช้ ได้แก่ SMS เตือนก่อนหมดเวลา 15 นาที (`notifyPreExpirySms`), SMS แจ้งบิลจอดเกินเวลาพร้อมลิงก์จ่าย PromptPay ทันที (`notifyOverstaySms`) และส่งใบเสร็จอิเล็กทรอนิกส์ทางอีเมลอัตโนมัติ (`notifyReceiptEmail`)',
  })
  @ApiResponse({
    status: HttpStatus.OK,
    description: 'ดึงค่าการตั้งค่าการแจ้งเตือนสำเร็จ',
    schema: NOTIFICATION_PREFERENCES_SCHEMA,
  })
  @ApiUnauthorizedError()
  getNotificationPreferences(
    @CurrentUser() user: CurrentUserPayload,
  ): Promise<NotificationPreferencesDto> {
    return this.notificationsService.getNotificationPreferences(user.userId);
  }

  @Patch('users/me/notification-preferences')
  @ApiOperation({
    summary: 'อัปเดตการตั้งค่าการแจ้งเตือน (Web / SMS / Email)',
    description:
      'เปิดหรือปิดสวิตช์การแจ้งเตือนรายช่องทาง (ส่งเฉพาะฟิลด์ที่ต้องการเปลี่ยนได้) มีผลทันทีกับการส่ง SMS เตือนก่อนหมดเวลา 15 นาที, SMS แจ้งจอดเกินเวลา และอีเมลใบเสร็จ โดยหากปิดสวิตช์ระบบจะไม่ยิงผู้ให้บริการภายนอกและบันทึกสถานะเป็น `SKIPPED_BY_PREF`',
  })
  @ApiBody({
    required: true,
    description: 'ค่าสวิตช์การแจ้งเตือนที่ต้องการอัปเดต (ส่งเฉพาะฟิลด์ที่เปลี่ยนแปลงได้)',
    schema: UPDATE_NOTIFICATION_PREFERENCES_BODY_SCHEMA,
  })
  @ApiResponse({
    status: HttpStatus.OK,
    description: 'บันทึกการตั้งค่าการแจ้งเตือนสำเร็จ',
    schema: NOTIFICATION_PREFERENCES_SCHEMA,
  })
  @ApiUnauthorizedError()
  @ApiValidationError(
    'ค่าการตั้งค่าการแจ้งเตือนไม่ถูกต้อง',
    'รูปแบบข้อมูลไม่ถูกต้องหรือส่งฟิลด์ที่ไม่รองรับ (422 Unprocessable Entity)',
    {
      issues: [
        { path: 'notifyPreExpirySms', message: 'Invalid input: expected boolean' },
      ],
    },
  )
  updateNotificationPreferences(
    @CurrentUser() user: CurrentUserPayload,
    @Body(new ZodValidationPipe(UpdateNotificationPreferencesSchema))
    body: UpdateNotificationPreferencesInput,
  ): Promise<NotificationPreferencesDto> {
    return this.notificationsService.updateNotificationPreferences(
      user.userId,
      body,
    );
  }

  @Get('users/me/notifications')
  @ApiOperation({
    summary: 'ดูรายการประวัติการแจ้งเตือนล่าสุด (Web / SMS / Email)',
    description:
      'ดึงฟีดบันทึกการแจ้งเตือนล่าสุดของผู้ใช้สำหรับแสดงผลบนหน้าบัตรผ่านและบัญชีผู้ใช้ โดยปกปิดเบอร์โทรศัพท์ (`081-xxx-5678`) และอีเมล (`so***@example.com`) ทุกครั้งก่อนส่งออก สามารถกรองตาม `bookingId` และกำหนดจำนวนสูงสุดด้วย `limit` ได้',
  })
  @ApiQuery({
    name: 'bookingId',
    required: false,
    description: 'กรองเฉพาะการแจ้งเตือนของการจองที่ระบุ',
    schema: {
      type: 'string',
      format: 'uuid',
      example: '8c5a8b60-2c1e-4b92-a3f0-1d4e9a7c2b10',
    },
  })
  @ApiQuery({
    name: 'limit',
    required: false,
    description: 'จำนวนรายการแจ้งเตือนสูงสุดที่ต้องการดึง (1–100, ค่าเริ่มต้น 20)',
    schema: {
      type: 'integer',
      minimum: 1,
      maximum: 100,
      default: 20,
      example: 20,
    },
  })
  @ApiResponse({
    status: HttpStatus.OK,
    description: 'ดึงรายการบันทึกการแจ้งเตือนสำเร็จ',
    schema: NOTIFICATION_LOG_LIST_RESPONSE_SCHEMA,
  })
  @ApiUnauthorizedError()
  @ApiValidationError(
    'พารามิเตอร์กรองรายการแจ้งเตือนไม่ถูกต้อง',
    'พารามิเตอร์ Query ไม่ผ่านการตรวจสอบ (422 Unprocessable Entity)',
    { issues: [{ path: 'limit', message: 'limit ต้องไม่เกิน 100' }] },
  )
  listNotifications(
    @CurrentUser() user: CurrentUserPayload,
    @Query(new ZodValidationPipe(ListNotificationsQuerySchema))
    query: ListNotificationsQueryInput,
  ): Promise<NotificationLogListResponse> {
    return this.notificationsService.listUserNotifications(user.userId, query);
  }
}
