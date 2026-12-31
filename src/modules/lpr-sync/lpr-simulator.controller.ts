import {
  Body,
  Controller,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBody,
  ApiCookieAuth,
  ApiOperation,
  ApiParam,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { ApiError } from '../../common/errors/api-error.js';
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
import {
  SandboxTriggerEventSchema,
  type SandboxTriggerEventInput,
} from './lpr-sync.schemas.js';
import { LprSyncService } from './lpr-sync.service.js';
import {
  LPR_CAMERA_EVENT_RESPONSE_SCHEMA,
  SANDBOX_LPR_SYNC_BODY_SCHEMA,
  SANDBOX_LPR_SYNC_RESPONSE_SCHEMA,
  SANDBOX_TRIGGER_EVENT_BODY_SCHEMA,
} from './lpr-sync.swagger.js';
import type {
  LprCameraEventResponse,
  SandboxLprSyncResponse,
} from './lpr-sync.types.js';

@ApiTags('Sandbox (Dev Only)')
@ApiCookieAuth('jh_session')
@Controller('sandbox/lpr-simulator/:lotId')
@UseGuards(SessionAuthGuard)
export class LprSimulatorController {
  constructor(private readonly lprSyncService: LprSyncService) {}

  private assertNotProduction(): void {
    if (process.env.NODE_ENV === 'production') {
      throw new ApiError(
        HttpStatus.NOT_FOUND,
        'NOT_FOUND',
        'LPR Simulator endpoint is disabled in production',
      );
    }
  }

  @Post('sync-now')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'จำลอง Go LPR Bridge ซิงก์งาน Whitelist ในคิวทั้งหมดทันที (Dev/Demo เท่านั้น)',
    description:
      'ใช้สำหรับหน้าแผงจำลองกล้อง LPR บนเว็บเดโม เพื่อดึงงานสถานะ QUEUED ของลานที่ระบุและทำเครื่องหมาย SYNCED ทันทีเสมือน Outbound Go Bridge ทำงานสำเร็จ (ปิดใช้งานอัตโนมัติและคืน 404 เมื่อ NODE_ENV=production)',
  })
  @ApiParam({
    name: 'lotId',
    description: 'รหัสลานจอดรถ (UUID) ที่ต้องการจำลองการซิงก์ Whitelist',
    example: '11111111-1111-4111-8111-111111111101',
  })
  @ApiBody({
    required: false,
    description: 'ไม่จำเป็นต้องส่งฟิลด์เพิ่มเติม (ส่งอ็อบเจกต์ว่าง `{}`)',
    schema: SANDBOX_LPR_SYNC_BODY_SCHEMA,
  })
  @ApiResponse({
    status: HttpStatus.OK,
    description: 'ซิงก์งาน Whitelist ที่รออยู่ในคิวสำเร็จ',
    schema: SANDBOX_LPR_SYNC_RESPONSE_SCHEMA,
  })
  @ApiUnauthorizedError()
  @ApiNotFoundError(
    'NOT_FOUND',
    'LPR Simulator endpoint is disabled in production',
    'Endpoint ถูกปิดใช้งานในโหมด Production (404 Not Found)',
  )
  syncNow(@Param('lotId') lotId: string): Promise<SandboxLprSyncResponse> {
    this.assertNotProduction();
    return this.lprSyncService.syncQueuedJobsForSandbox(lotId);
  }

  @Post('trigger-event')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'จำลองรถขับผ่านกล้อง LPR ขาเข้า-ขาออก หรือจอดเกินเวลา (Dev/Demo เท่านั้น)',
    description:
      'ใช้สำหรับทดสอบโฟลว์บัตรผ่าน LPR แบบ End-to-End บนเบราว์เซอร์ โดยจำลองการอ่านป้ายทะเบียนของรายการจองที่เป็นของผู้ใช้ปัจจุบัน รองรับทั้ง ENTRY, EXIT ปกติ และ EXIT แบบจำลอง Overstay (simulateOverstay: true) ปิดใช้งานอัตโนมัติในโหมด Production',
  })
  @ApiParam({
    name: 'lotId',
    description: 'รหัสลานจอดรถ (UUID) ของรายการจอง',
    example: '11111111-1111-4111-8111-111111111101',
  })
  @ApiBody({
    description: 'รหัสรายการจอง ทิศทางไม้กั้น และตัวเลือกจำลองจอดเกินเวลา',
    schema: SANDBOX_TRIGGER_EVENT_BODY_SCHEMA,
  })
  @ApiResponse({
    status: HttpStatus.OK,
    description: 'ผลลัพธ์การจำลองเหตุการณ์หน้าไม้กั้นและสถานะล่าสุดของรายการจอง',
    schema: LPR_CAMERA_EVENT_RESPONSE_SCHEMA,
  })
  @ApiUnauthorizedError()
  @ApiNotFoundError(
    'BOOKING_NOT_FOUND',
    'ไม่พบรายการจองที่ระบุในลานจอดรถนี้ (หรือ Endpoint ถูกปิดใน Production)',
  )
  @ApiValidationError('ข้อมูลสำหรับจำลองเหตุการณ์กล้อง LPR ไม่ถูกต้อง', undefined, {
    issues: [{ path: 'direction', message: 'direction ต้องเป็น ENTRY หรือ EXIT' }],
  })
  triggerEvent(
    @CurrentUser() user: CurrentUserPayload,
    @Param('lotId') lotId: string,
    @Body(new ZodValidationPipe(SandboxTriggerEventSchema))
    body: SandboxTriggerEventInput,
  ): Promise<LprCameraEventResponse> {
    this.assertNotProduction();
    return this.lprSyncService.triggerSandboxCameraEvent(
      user.userId,
      lotId,
      body,
    );
  }
}
