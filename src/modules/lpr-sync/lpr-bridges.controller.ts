import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBody,
  ApiOperation,
  ApiParam,
  ApiQuery,
  ApiResponse,
  ApiSecurity,
  ApiTags,
} from '@nestjs/swagger';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe.js';
import {
  ApiForbiddenError,
  ApiNotFoundError,
  ApiUnauthorizedError,
  ApiValidationError,
} from '../../common/swagger/swagger.schemas.js';
import { BridgeApiKeyGuard } from './guards/bridge-api-key.guard.js';
import {
  BackupVerificationSchema,
  LprCameraEventSchema,
  UpdateWhitelistJobSchema,
  WhitelistJobsQuerySchema,
  type BackupVerificationInput,
  type LprCameraEventInput,
  type UpdateWhitelistJobInput,
  type WhitelistJobsQuery,
} from './lpr-sync.schemas.js';
import { LprSyncService } from './lpr-sync.service.js';
import {
  BACKUP_VERIFICATION_BODY_SCHEMA,
  BACKUP_VERIFICATION_RESPONSE_SCHEMA,
  LPR_CAMERA_EVENT_BODY_SCHEMA,
  LPR_CAMERA_EVENT_RESPONSE_SCHEMA,
  UPDATE_WHITELIST_JOB_BODY_SCHEMA,
  UPDATE_WHITELIST_JOB_RESPONSE_SCHEMA,
  WHITELIST_JOBS_LIST_RESPONSE_SCHEMA,
} from './lpr-sync.swagger.js';
import type {
  BackupVerificationResponse,
  LprCameraEventResponse,
  UpdateWhitelistJobResponse,
  WhitelistJobDto,
} from './lpr-sync.types.js';

@ApiTags('LPR Sync & Bridge')
@ApiSecurity('bridge-api-key')
@Controller('lpr-bridges/:lotId')
@UseGuards(BridgeApiKeyGuard)
export class LprBridgesController {
  constructor(private readonly lprSyncService: LprSyncService) {}

  @Get('whitelist-jobs')
  @ApiOperation({
    summary: 'ดึงคิวคำสั่งซิงก์ Temporary Whitelist สำหรับ Outbound Go LPR Bridge',
    description:
      'Outbound Go Bridge หน้าลานจอดรถเรียก Endpoint นี้ทุก ~2 วินาทีผ่าน HTTPS ขาออก (ไม่ต้องเปิด Inbound Port บน Router) เพื่อดึงงานสถานะ QUEUED (ADD_WHITELIST / EXTEND_WHITELIST / REMOVE_WHITELIST) สำหรับซิงก์เข้ากล้อง LPR เดิมภายใต้แท็ก JH_TEMP_ พร้อมอัปเดต Heartbeat (lastSeenAt) ของ Bridge โดยอัตโนมัติ',
  })
  @ApiParam({
    name: 'lotId',
    description: 'รหัสลานจอดรถ (UUID) ที่ตรงกับสิทธิ์ของ X-Bridge-Api-Key',
    example: '11111111-1111-4111-8111-111111111101',
  })
  @ApiQuery({
    name: 'limit',
    required: false,
    description: 'จำนวนงานสูงสุดที่ดึงต่อรอบ (ค่าเริ่มต้น 20, สูงสุด 100)',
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
    description: 'คืนรายการงานซิงก์สถานะ QUEUED ของลานที่ระบุ',
    schema: WHITELIST_JOBS_LIST_RESPONSE_SCHEMA,
  })
  @ApiUnauthorizedError(
    'UNAUTHORIZED',
    'Bridge API Key ไม่ถูกต้องหรือไม่ได้ระบุใน Header X-Bridge-Api-Key',
  )
  @ApiForbiddenError(
    'FORBIDDEN',
    'Bridge API Key นี้ไม่ได้รับอนุญาตให้เข้าถึงลานจอดรถที่ระบุ',
  )
  @ApiValidationError('พารามิเตอร์ limit ไม่ถูกต้อง (ต้องเป็นจำนวนเต็ม 1–100)', undefined, {
    issues: [{ path: 'limit', message: 'limit ต้องมีค่าอย่างน้อย 1' }],
  })
  getQueuedWhitelistJobs(
    @Param('lotId') lotId: string,
    @Query(new ZodValidationPipe(WhitelistJobsQuerySchema))
    query: WhitelistJobsQuery,
  ): Promise<{ data: WhitelistJobDto[] }> {
    return this.lprSyncService.listQueuedWhitelistJobs(lotId, query.limit);
  }

  @Patch('whitelist-jobs/:jobId')
  @ApiOperation({
    summary: 'รายงานผล (ACK) การซิงก์ Whitelist จากกล้อง LPR หน้าลาน',
    description:
      'Outbound Go Bridge เรียกเพื่อยืนยันผลหลังส่งคำสั่งเข้ากล้อง LPR (Hikvision ISAPI / Dahua CGI / Mock Simulator) โดยส่งสถานะ SYNCED หรือ FAILED ระบบจะอัปเดต retryCount, syncedAt และสะท้อนสถานะ lprSyncStatus บนบัตรผ่านของคนขับรถทันที',
  })
  @ApiParam({
    name: 'lotId',
    description: 'รหัสลานจอดรถ (UUID)',
    example: '11111111-1111-4111-8111-111111111101',
  })
  @ApiParam({
    name: 'jobId',
    description: 'รหัสงานซิงก์ Whitelist ที่ต้องการรายงานผล (UUID)',
    example: '9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d',
  })
  @ApiBody({
    description: 'ผลลัพธ์การซิงก์ Whitelist จาก On-Site Go Bridge',
    schema: UPDATE_WHITELIST_JOB_BODY_SCHEMA,
  })
  @ApiResponse({
    status: HttpStatus.OK,
    description: 'อัปเดตสถานะงานซิงก์สำเร็จ',
    schema: UPDATE_WHITELIST_JOB_RESPONSE_SCHEMA,
  })
  @ApiUnauthorizedError(
    'UNAUTHORIZED',
    'Bridge API Key ไม่ถูกต้องหรือไม่ได้ระบุใน Header X-Bridge-Api-Key',
  )
  @ApiForbiddenError(
    'FORBIDDEN',
    'Bridge API Key นี้ไม่ได้รับอนุญาตให้เข้าถึงลานจอดรถที่ระบุ',
  )
  @ApiNotFoundError(
    'JOB_NOT_FOUND',
    'ไม่พบงานซิงก์ Whitelist ที่ระบุสำหรับลานจอดรถนี้',
  )
  @ApiValidationError('ข้อมูลรายงานผลไม่ถูกต้อง (status ต้องเป็น SYNCED หรือ FAILED)', undefined, {
    issues: [{ path: 'status', message: 'status ต้องเป็น SYNCED หรือ FAILED' }],
  })
  acknowledgeWhitelistJob(
    @Param('lotId') lotId: string,
    @Param('jobId') jobId: string,
    @Body(new ZodValidationPipe(UpdateWhitelistJobSchema))
    body: UpdateWhitelistJobInput,
  ): Promise<UpdateWhitelistJobResponse> {
    return this.lprSyncService.acknowledgeWhitelistJob(lotId, jobId, body);
  }

  @Post('events')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'รับเหตุการณ์กล้อง LPR อ่านป้ายทะเบียนรถขาเข้า-ขาออก (ENTRY / EXIT)',
    description:
      'Outbound Go Bridge ส่งผล OCR จากกล้องไม้กั้นเข้า Cloud API แบบ Idempotent ตาม (lotId, eventId) ระบบรองรับการเทียบป้ายแบบ Exact และ Fuzzy 1 อักษรไทยสับสน (ก/ถ/ภ, ข/ช/ซ, ค/ด/ต, ผ/พ/ฝ/ฟ) เมื่อเลขท้ายตรงกันทุกหลัก หากเป็นรถ Walk-in/สมาชิกเดิมจะส่ง WALK_IN_PASS_THROUGH โดยไม่รบกวนระบบเดิมของลาน พร้อมอัปเดตจำนวนช่องว่างสดหากแนบ availableSlotsSnapshot มาด้วย',
  })
  @ApiParam({
    name: 'lotId',
    description: 'รหัสลานจอดรถ (UUID)',
    example: '11111111-1111-4111-8111-111111111101',
  })
  @ApiBody({
    description: 'ข้อมูลเหตุการณ์อ่านป้ายทะเบียนจากกล้อง LPR หน้าไม้กั้น',
    schema: LPR_CAMERA_EVENT_BODY_SCHEMA,
  })
  @ApiResponse({
    status: HttpStatus.OK,
    description:
      'ผลการจับคู่รายการจองและคำตัดสินใจเปิดไม้กั้น (WHITELIST_OK, OVERSTAY_UNPAID หรือ WALK_IN_PASS_THROUGH)',
    schema: LPR_CAMERA_EVENT_RESPONSE_SCHEMA,
  })
  @ApiUnauthorizedError(
    'UNAUTHORIZED',
    'Bridge API Key ไม่ถูกต้องหรือไม่ได้ระบุใน Header X-Bridge-Api-Key',
  )
  @ApiForbiddenError(
    'FORBIDDEN',
    'Bridge API Key นี้ไม่ได้รับอนุญาตให้เข้าถึงลานจอดรถที่ระบุ',
  )
  @ApiValidationError('ข้อมูลเหตุการณ์กล้อง LPR ไม่ครบถ้วนหรือไม่ถูกต้อง', undefined, {
    issues: [{ path: 'direction', message: 'direction ต้องเป็น ENTRY หรือ EXIT' }],
  })
  reportCameraEvent(
    @Param('lotId') lotId: string,
    @Body(new ZodValidationPipe(LprCameraEventSchema))
    body: LprCameraEventInput,
  ): Promise<LprCameraEventResponse> {
    return this.lprSyncService.handleCameraEvent(lotId, body);
  }

  @Post('backup-verifications')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'ตรวจสอบ Backup QR หรือรหัสสำรอง 7 หลักที่หน้าป้อมไม้กั้น',
    description:
      'ใช้เป็นแผนสำรองกรณีฝนตกหนักหรือป้ายทะเบียนเลอะจนกล้อง LPR อ่านไม่ได้ เจ้าหน้าที่หรือเครื่องสแกนหน้าป้อมส่งโทเคน Backup QR หรือรหัสสำรอง 7 หลัก (เช่น 849-4829) เพื่อยืนยันสิทธิ์เข้า-ออก ป้องกันการนำรหัสของรายการที่ COMPLETED หรือ EXPIRED แล้วกลับมาสแกนซ้ำ',
  })
  @ApiParam({
    name: 'lotId',
    description: 'รหัสลานจอดรถ (UUID)',
    example: '11111111-1111-4111-8111-111111111101',
  })
  @ApiBody({
    description: 'โทเคน Backup QR หรือรหัสสำรอง 7 หลัก และทิศทางไม้กั้น',
    schema: BACKUP_VERIFICATION_BODY_SCHEMA,
  })
  @ApiResponse({
    status: HttpStatus.OK,
    description: 'ผลการตรวจสอบสิทธิ์สำรองและคำอนุญาตเปิดไม้กั้น',
    schema: BACKUP_VERIFICATION_RESPONSE_SCHEMA,
  })
  @ApiUnauthorizedError(
    'UNAUTHORIZED',
    'Bridge API Key ไม่ถูกต้องหรือไม่ได้ระบุใน Header X-Bridge-Api-Key',
  )
  @ApiForbiddenError(
    'FORBIDDEN',
    'Bridge API Key นี้ไม่ได้รับอนุญาตให้เข้าถึงลานจอดรถที่ระบุ',
  )
  @ApiValidationError('ข้อมูลตรวจสอบรหัสสำรองไม่ถูกต้อง', undefined, {
    issues: [{ path: 'tokenOrCode', message: 'tokenOrCode ต้องไม่ว่าง' }],
  })
  verifyBackupPass(
    @Param('lotId') lotId: string,
    @Body(new ZodValidationPipe(BackupVerificationSchema))
    body: BackupVerificationInput,
  ): Promise<BackupVerificationResponse> {
    return this.lprSyncService.verifyBackupPass(lotId, body);
  }
}
