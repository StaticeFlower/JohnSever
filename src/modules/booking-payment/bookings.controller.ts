import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBody,
  ApiCookieAuth,
  ApiHeader,
  ApiOperation,
  ApiParam,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe.js';
import {
  ApiBadRequestError,
  ApiConflictError,
  ApiNotFoundError,
  ApiUnauthorizedError,
  ApiValidationError,
} from '../../common/swagger/swagger.schemas.js';
import { SEEDED_LOT_IDS } from '../discovery/discovery.seed.js';
import {
  CurrentUser,
  SessionAuthGuard,
} from '../identity/guards/session-auth.guard.js';
import type { CurrentUserPayload } from '../identity/identity.schemas.js';
import {
  CreateBookingSchema,
  CreateExtensionSchema,
  SwitchBookingVehicleSchema,
  type CreateBookingInput,
  type CreateExtensionInput,
  type SwitchBookingVehicleInput,
} from './booking-payment.schemas.js';
import { BookingPaymentService } from './booking-payment.service.js';
import {
  BOOKING_DTO_SCHEMA,
  BOOKING_PASS_DTO_SCHEMA,
  PAYMENT_TRANSACTION_SCHEMA,
} from './booking-payment.swagger.js';
import type {
  BookingPassDto,
  CreateBookingResponseDto,
  CreateExtensionResponseDto,
  CreateOverstayPaymentResponseDto,
} from './booking-payment.types.js';

@ApiTags('Booking & Payment')
@ApiCookieAuth('jh_session')
@Controller('bookings')
@UseGuards(SessionAuthGuard)
export class BookingsController {
  constructor(private readonly bookingPaymentService: BookingPaymentService) {}

  @Post()
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({
    summary: 'สร้างการจองล่วงหน้า ล็อกช่องจอด 5 นาที (HOLD) และสร้าง Dynamic PromptPay QR',
    description:
      'ล็อกช่องจอดแบบ Atomic 1 ช่องทันที (ป้องกันจองซ้อน) คำนวณราคาฝั่ง Server ฟรีค่าธรรมเนียมการจอง `0 บาท` ออกรหัสการจอง `#JH-...` และรหัสสำรอง `Backup QR / backupCode` พร้อมสร้าง EMVCo Thai QR PromptPay อายุ 5 นาที (บังคับแนบ Header `Idempotency-Key` หากไม่ชำระใน 5 นาทีระบบจะหมดอายุ HOLD และคืนช่องจอดอัตโนมัติ)',
  })
  @ApiHeader({
    name: 'Idempotency-Key',
    required: true,
    description:
      'คีย์ป้องกันการส่งคำขอจองซ้ำ (UUID หรือสตริงไม่เกิน 128 ตัวอักษร) ส่งคีย์เดิมพร้อม Payload เดิมจะได้คำตอบเดิมโดยไม่ตัดช่องซ้ำ',
    example: 'book-intent-7b2f8c90-1a2b-4c3d-9e8f-112233445566',
  })
  @ApiBody({
    description: 'ข้อมูลการจองล่วงหน้า (ลานจอด รถยนต์ เวลาเริ่ม และแพ็กเกจ)',
    schema: {
      type: 'object',
      required: ['lotId', 'vehicleId', 'startTime', 'packageType'],
      properties: {
        lotId: {
          type: 'string',
          description: 'รหัส UUID หรือ slug ของลานจอดรถ',
        },
        vehicleId: {
          type: 'string',
          format: 'uuid',
          description: 'รหัสรถยนต์ที่บันทึกไว้ในบัญชีผู้ใช้',
        },
        startTime: {
          type: 'string',
          format: 'date-time',
          description: 'เวลาเริ่มเข้าจอดรูปแบบ ISO-8601',
        },
        packageType: {
          type: 'string',
          enum: ['HOURS_2', 'HOURS_3', 'DAY_PASS'],
          description: 'แพ็กเกจระยะเวลาจอด',
        },
      },
      example: {
        lotId: SEEDED_LOT_IDS.SILOM_PARK_TOWER,
        vehicleId: '2a14c5f8-9c6b-4d4a-9f1b-11a2b3c4d5e6',
        startTime: '2026-06-01T11:00:00.000Z',
        packageType: 'HOURS_2',
      },
    },
  })
  @ApiResponse({
    status: 201,
    description: 'สร้างรายการจองสถานะ HOLD และ PromptPay QR สำเร็จ',
    schema: {
      type: 'object',
      required: ['booking', 'payment'],
      properties: {
        booking: BOOKING_DTO_SCHEMA,
        payment: PAYMENT_TRANSACTION_SCHEMA,
      },
      example: {
        booking: BOOKING_DTO_SCHEMA.example,
        payment: PAYMENT_TRANSACTION_SCHEMA.example,
      },
    },
  })
  @ApiBadRequestError(
    'IDEMPOTENCY_KEY_REQUIRED',
    'กรุณาระบุ Header Idempotency-Key สำหรับคำขอนี้',
    'ไม่ได้แนบ Header Idempotency-Key (400)',
  )
  @ApiUnauthorizedError()
  @ApiNotFoundError(
    'VEHICLE_NOT_FOUND',
    'ไม่พบข้อมูลรถยนต์หรือลานจอดรถที่ระบุ',
    'ไม่พบรถยนต์ของผู้ใช้หรือลานจอดรถ (404)',
  )
  @ApiConflictError(
    'SLOT_UNAVAILABLE',
    'ไม่มีช่องจอดว่างสำหรับการจองในขณะนี้',
    'ช่องจอดเต็ม (`SLOT_UNAVAILABLE`) หรือมีคำขอคีย์เดียวกันกำลังประมวลผล (`IDEMPOTENCY_IN_FLIGHT`) (409)',
  )
  @ApiValidationError(
    'Idempotency-Key เดิมถูกส่งซ้ำด้วยข้อมูลที่ไม่ตรงกับคำขอครั้งแรก',
    'ข้อมูลนำเข้าไม่ถูกต้อง หรือนำ Idempotency-Key เดิมไปใช้กับ Payload อื่น (`IDEMPOTENCY_KEY_REUSED`) (422)',
  )
  create(
    @CurrentUser() user: CurrentUserPayload,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Body(new ZodValidationPipe(CreateBookingSchema))
    body: CreateBookingInput,
  ): Promise<CreateBookingResponseDto> {
    return this.bookingPaymentService.createBooking(
      user.userId,
      idempotencyKey,
      body,
    );
  }

  @Get(':bookingId')
  @ApiOperation({
    summary: 'ดึงข้อมูลบัตรผ่าน LPR อัตโนมัติ (Active LPR Pass) ของการจอง',
    description:
      'คืนข้อมูลบัตรผ่านครบชุดของผู้ใช้เจ้าของรายการจอง รวมถึงสถานะซิงก์กล้อง LPR (`lprSyncStatus`, `syncedAt`), ขั้นตอน 3-Step Journey, รหัส Backup QR, ประวัติการชำระเงิน และประมาณการค่าจอดเกินเวลา (หากมี)',
  })
  @ApiParam({
    name: 'bookingId',
    description: 'รหัสการจอง (UUID)',
    example: '8a11c3d0-2c4e-4b6f-9a10-77b88c990001',
  })
  @ApiResponse({
    status: 200,
    description: 'คืนรายละเอียดบัตรผ่าน LPR ของการจอง',
    schema: BOOKING_PASS_DTO_SCHEMA,
  })
  @ApiUnauthorizedError()
  @ApiNotFoundError(
    'BOOKING_NOT_FOUND',
    'ไม่พบรายการจองที่ระบุ',
    'ไม่พบรายการจองหรือรายการจองเป็นของผู้ใช้อื่น (404)',
  )
  getOne(
    @CurrentUser() user: CurrentUserPayload,
    @Param('bookingId') bookingId: string,
  ): Promise<BookingPassDto> {
    return this.bookingPaymentService.getBookingPass(user.userId, bookingId);
  }

  @Patch(':bookingId')
  @ApiOperation({
    summary: 'สลับป้ายทะเบียนรถของการจองก่อนถึงเวลาเข้าจอด',
    description:
      'อนุญาตให้เปลี่ยนรถที่ผูกกับการจองฟรีเมื่อสถานะเป็น `PAID` และเวลาปัจจุบันยังอยู่ก่อนเวลาเริ่มจอดอย่างน้อย 15 นาที (`now <= startTime - 15 mins`) ระบบจะปล่อยอีเวนต์ `booking.vehicle_switched` เพื่อลบทะเบียนเก่าและเพิ่มทะเบียนใหม่เข้ากล้อง LPR อัตโนมัติ',
  })
  @ApiParam({
    name: 'bookingId',
    description: 'รหัสการจอง (UUID)',
    example: '8a11c3d0-2c4e-4b6f-9a10-77b88c990001',
  })
  @ApiBody({
    description: 'รหัสรถยนต์คันใหม่ที่บันทึกไว้ในบัญชีผู้ใช้',
    schema: {
      type: 'object',
      required: ['vehicleId'],
      properties: {
        vehicleId: {
          type: 'string',
          format: 'uuid',
          description: 'รหัสรถยนต์คันใหม่',
        },
      },
      example: {
        vehicleId: '3b25d6e9-1d7c-4e5b-8a2c-22b3c4d5e6f7',
      },
    },
  })
  @ApiResponse({
    status: 200,
    description: 'สลับรถยนต์สำเร็จ คืนข้อมูลบัตรผ่าน LPR ที่อัปเดตแล้ว',
    schema: BOOKING_PASS_DTO_SCHEMA,
  })
  @ApiUnauthorizedError()
  @ApiNotFoundError(
    'BOOKING_NOT_FOUND',
    'ไม่พบรายการจองหรือรถยนต์ที่ระบุ',
    'ไม่พบรายการจองหรือรถยนต์ของผู้ใช้ (404)',
  )
  @ApiConflictError(
    'SWITCH_WINDOW_CLOSED',
    'ไม่สามารถสลับรถได้ ต้องดำเนินการก่อนเวลาเริ่มจอดอย่างน้อย 15 นาทีและยังไม่ได้เข้าลาน',
    'พ้นช่วงเวลาอนุญาตสลับรถแล้วหรือรถเข้าลานแล้ว (409)',
  )
  @ApiValidationError()
  switchVehicle(
    @CurrentUser() user: CurrentUserPayload,
    @Param('bookingId') bookingId: string,
    @Body(new ZodValidationPipe(SwitchBookingVehicleSchema))
    body: SwitchBookingVehicleInput,
  ): Promise<BookingPassDto> {
    return this.bookingPaymentService.switchBookingVehicle(
      user.userId,
      bookingId,
      body,
    );
  }

  @Post(':bookingId/extensions')
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({
    summary: 'สร้างรายการชำระ PromptPay สำหรับต่อเวลาจอด (+1 หรือ +2 ชม.)',
    description:
      'คำนวณค่าต่อเวลาตามอัตรารายชั่วโมงของลาน (`additionalHours * lotHourlyRate`) และสร้าง Dynamic PromptPay QR ประเภท `EXTEND` (บังคับแนบ `Idempotency-Key`) เมื่อชำระสำเร็จจะขยายเวลา `endTime`, ซิงก์ `EXTEND_WHITELIST` เข้ากล้อง LPR และเลื่อนการแจ้งเตือนก่อนหมดเวลา 15 นาทีโดยอัตโนมัติ',
  })
  @ApiParam({
    name: 'bookingId',
    description: 'รหัสการจอง (UUID)',
    example: '8a11c3d0-2c4e-4b6f-9a10-77b88c990001',
  })
  @ApiHeader({
    name: 'Idempotency-Key',
    required: true,
    description: 'คีย์ป้องกันการสร้างบิลต่อเวลาซ้ำ',
    example: 'extend-intent-11223344',
  })
  @ApiBody({
    description: 'จำนวนชั่วโมงที่ต้องการต่อเวลาเพิ่ม (1 หรือ 2 ชม.)',
    schema: {
      type: 'object',
      required: ['additionalHours'],
      properties: {
        additionalHours: {
          type: 'integer',
          enum: [1, 2],
          description: 'จำนวนชั่วโมงที่ต้องการต่อเพิ่ม',
        },
      },
      example: {
        additionalHours: 1,
      },
    },
  })
  @ApiResponse({
    status: 201,
    description: 'สร้าง QR PromptPay สำหรับต่อเวลาจอดสำเร็จ',
    schema: {
      type: 'object',
      required: ['payment', 'proposedEndTime'],
      properties: {
        payment: PAYMENT_TRANSACTION_SCHEMA,
        proposedEndTime: {
          type: 'string',
          format: 'date-time',
          description: 'เวลาสิ้นสุดการจอดใหม่ที่จะได้รับเมื่อชำระเงินสำเร็จ',
        },
      },
      example: {
        payment: {
          ...(PAYMENT_TRANSACTION_SCHEMA.example as Record<string, unknown>),
          type: 'EXTEND',
          amount: 30,
        },
        proposedEndTime: '2026-06-01T14:00:00.000Z',
      },
    },
  })
  @ApiBadRequestError(
    'IDEMPOTENCY_KEY_REQUIRED',
    'กรุณาระบุ Header Idempotency-Key สำหรับคำขอนี้',
  )
  @ApiUnauthorizedError()
  @ApiNotFoundError('BOOKING_NOT_FOUND', 'ไม่พบรายการจองที่ระบุ')
  @ApiConflictError(
    'EXTENSION_NOT_ALLOWED',
    'ไม่สามารถต่อเวลาจอดได้ในสถานะการจองปัจจุบัน',
    'สถานะการจองไม่อนุญาตให้ต่อเวลา (ต้องเป็น PAID หรือ ACTIVE_IN_LOT) (409)',
  )
  @ApiValidationError()
  createExtension(
    @CurrentUser() user: CurrentUserPayload,
    @Param('bookingId') bookingId: string,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Body(new ZodValidationPipe(CreateExtensionSchema))
    body: CreateExtensionInput,
  ): Promise<CreateExtensionResponseDto> {
    return this.bookingPaymentService.createExtensionPayment(
      user.userId,
      bookingId,
      idempotencyKey,
      body,
    );
  }

  @Post(':bookingId/overstay-payments')
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({
    summary: 'คำนวณและสร้าง PromptPay QR สำหรับชำระค่าจอดเกินเวลา (Overstay)',
    description:
      'คำนวณจำนวนชั่วโมงที่จอดเกินจาก `endTime + 10 นาที (Exit Grace Buffer)` ปัดขึ้นเป็นชั่วโมงเต็มคูณ `lotHourlyRate` และสร้าง QR PromptPay ประเภท `OVERSTAY` (บังคับแนบ `Idempotency-Key`) เมื่อชำระสำเร็จจะอัปเดตสิทธิ์และซิงก์ `EXTEND_WHITELIST` เพื่อให้ไม้กั้นขาออกเปิดทันที',
  })
  @ApiParam({
    name: 'bookingId',
    description: 'รหัสการจอง (UUID)',
    example: '8a11c3d0-2c4e-4b6f-9a10-77b88c990001',
  })
  @ApiHeader({
    name: 'Idempotency-Key',
    required: true,
    description: 'คีย์ป้องกันการสร้างบิล Overstay ซ้ำ',
    example: 'overstay-intent-55667788',
  })
  @ApiBody({
    required: false,
    description: 'ส่ง Object ว่าง `{}` (Server คำนวณชั่วโมงและยอดชำระเองทั้งหมด)',
    schema: {
      type: 'object',
      additionalProperties: false,
      example: {},
    },
  })
  @ApiResponse({
    status: 201,
    description: 'สร้าง QR PromptPay สำหรับชำระค่าจอดเกินเวลาสำเร็จ',
    schema: {
      type: 'object',
      required: ['overstayHours', 'amount', 'payment'],
      properties: {
        overstayHours: {
          type: 'integer',
          minimum: 1,
          description: 'จำนวนชั่วโมงที่จอดเกินเวลา (ปัดขึ้น)',
        },
        amount: {
          type: 'integer',
          description: 'ยอดค่าจอดเกินเวลาสุทธิ (บาท)',
        },
        payment: PAYMENT_TRANSACTION_SCHEMA,
      },
      example: {
        overstayHours: 1,
        amount: 30,
        payment: {
          ...(PAYMENT_TRANSACTION_SCHEMA.example as Record<string, unknown>),
          type: 'OVERSTAY',
          amount: 30,
        },
      },
    },
  })
  @ApiBadRequestError(
    'IDEMPOTENCY_KEY_REQUIRED',
    'กรุณาระบุ Header Idempotency-Key สำหรับคำขอนี้',
  )
  @ApiUnauthorizedError()
  @ApiNotFoundError('BOOKING_NOT_FOUND', 'ไม่พบรายการจองที่ระบุ')
  @ApiConflictError(
    'NO_OVERSTAY_BALANCE',
    'ยังไม่มียอดค่าจอดเกินเวลาที่ต้องชำระในขณะนี้',
    'ไม่มียอดค้างชำระ Overstay (409)',
  )
  createOverstayPayment(
    @CurrentUser() user: CurrentUserPayload,
    @Param('bookingId') bookingId: string,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
  ): Promise<CreateOverstayPaymentResponseDto> {
    return this.bookingPaymentService.createOverstayPayment(
      user.userId,
      bookingId,
      idempotencyKey,
    );
  }
}
