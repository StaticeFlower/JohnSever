import { Body, Controller, Get, Patch, UseGuards } from '@nestjs/common';
import {
  ApiBody,
  ApiCookieAuth,
  ApiOperation,
  ApiResponse,
  ApiTags,
  type SchemaObject,
} from '@nestjs/swagger';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe.js';
import {
  ApiUnauthorizedError,
  ApiValidationError,
} from '../../common/swagger/swagger.schemas.js';
import {
  CurrentUser,
  SessionAuthGuard,
} from './guards/session-auth.guard.js';
import {
  UpdateProfileSchema,
  type CurrentUserPayload,
  type UpdateProfileInput,
  type UserProfile,
} from './identity.schemas.js';
import { IdentityService } from './identity.service.js';

const USER_PROFILE_SCHEMA: SchemaObject = {
  type: 'object',
  required: [
    'id',
    'phoneNumber',
    'fullName',
    'email',
    'phoneVerified',
    'createdAt',
  ],
  properties: {
    id: { type: 'string', format: 'uuid', description: 'รหัสประจำตัวผู้ใช้' },
    phoneNumber: {
      type: 'string',
      description: 'เบอร์มือถือไทยรูปแบบมาตรฐาน E.164 (+66)',
    },
    fullName: {
      type: 'string',
      nullable: true,
      description: 'ชื่อ-นามสกุลผู้ใช้ (อาจเป็น null หากยังไม่กรอก)',
    },
    email: {
      type: 'string',
      format: 'email',
      nullable: true,
      description: 'อีเมลสำหรับรับใบเสร็จอิเล็กทรอนิกส์ (อาจเป็น null)',
    },
    phoneVerified: {
      type: 'boolean',
      description: 'สถานะยืนยันเบอร์มือถือด้วย OTP (เป็น true เสมอ)',
    },
    createdAt: {
      type: 'string',
      format: 'date-time',
      description: 'เวลาที่สร้างบัญชี (ISO-8601 UTC)',
    },
  },
  example: {
    id: '573752e8-d25a-4153-ba85-ef9f61ddbe56',
    phoneNumber: '+66812345678',
    fullName: 'สมชาย ใจดี',
    email: 'somchai@johnhub.th',
    phoneVerified: true,
    createdAt: '2026-06-01T10:00:00.000Z',
  },
};

@ApiTags('Identity')
@ApiCookieAuth('jh_session')
@Controller('users')
@UseGuards(SessionAuthGuard)
export class UsersController {
  constructor(private readonly identityService: IdentityService) {}

  @Get('me')
  @ApiOperation({
    summary: 'ดึงข้อมูลโปรไฟล์ผู้ใช้ปัจจุบัน',
    description:
      'อ่านข้อมูลบัญชีผู้ใช้ที่กำลังเข้าสู่ระบบจากเซสชันคุกกี้ `jh_session` พร้อมขยายอายุเซสชันแบบ Sliding Expiration',
  })
  @ApiResponse({
    status: 200,
    description: 'คืนข้อมูลโปรไฟล์ผู้ใช้ปัจจุบัน',
    schema: USER_PROFILE_SCHEMA,
  })
  @ApiUnauthorizedError()
  getMe(@CurrentUser() user: CurrentUserPayload): Promise<UserProfile> {
    return this.identityService.getProfile(user.userId);
  }

  @Patch('me')
  @ApiOperation({
    summary: 'แก้ไขชื่อ-นามสกุล และอีเมลรับใบเสร็จของผู้ใช้ปัจจุบัน',
    description:
      'อัปเดตฟิลด์ `fullName` และ/หรือ `email` ของผู้ใช้ปัจจุบัน โดยส่งค่า `null` เพื่อล้างฟิลด์ที่ไม่ต้องการเก็บได้',
  })
  @ApiBody({
    description: 'ฟิลด์โปรไฟล์ที่ต้องการแก้ไข (ส่งเฉพาะฟิลด์ที่ต้องการเปลี่ยนได้)',
    schema: {
      type: 'object',
      properties: {
        fullName: {
          type: 'string',
          nullable: true,
          minLength: 1,
          maxLength: 120,
          description: 'ชื่อ-นามสกุลใหม่ หรือ null เพื่อล้างค่า',
        },
        email: {
          type: 'string',
          format: 'email',
          nullable: true,
          maxLength: 254,
          description: 'อีเมลรับใบเสร็จใหม่ หรือ null เพื่อล้างค่า',
        },
      },
      example: {
        fullName: 'สมชาย ใจดี',
        email: 'somchai@johnhub.th',
      },
    },
  })
  @ApiResponse({
    status: 200,
    description: 'อัปเดตโปรไฟล์สำเร็จ คืนข้อมูลโปรไฟล์ล่าสุด',
    schema: USER_PROFILE_SCHEMA,
  })
  @ApiUnauthorizedError()
  @ApiValidationError(
    'รูปแบบอีเมลไม่ถูกต้อง',
    'ข้อมูลชื่อหรืออีเมลไม่ถูกต้องตามเงื่อนไข (422)',
  )
  updateMe(
    @CurrentUser() user: CurrentUserPayload,
    @Body(new ZodValidationPipe(UpdateProfileSchema))
    body: UpdateProfileInput,
  ): Promise<UserProfile> {
    return this.identityService.updateProfile(user.userId, body);
  }
}
