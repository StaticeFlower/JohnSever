import {
  Body,
  Controller,
  Delete,
  HttpCode,
  HttpStatus,
  Post,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBody,
  ApiCookieAuth,
  ApiNoContentResponse,
  ApiOperation,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import type { CookieOptions, Request, Response } from 'express';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe.js';
import {
  ApiBadRequestError,
  ApiGoneError,
  ApiRateLimitError,
  ApiUnauthorizedError,
  ApiValidationError,
} from '../../common/swagger/swagger.schemas.js';
import {
  type AuthenticatedRequest,
  SessionAuthGuard,
} from './guards/session-auth.guard.js';
import {
  SESSION_COOKIE_NAME,
  SESSION_TTL_MS,
} from './identity.constants.js';
import {
  CreateOtpRequestSchema,
  VerifyOtpSessionSchema,
  type CreateOtpRequestInput,
  type CreateSessionResponse,
  type OtpRequestResponse,
  type VerifyOtpSessionInput,
} from './identity.schemas.js';
import { IdentityService } from './identity.service.js';

function baseCookieOptions(): CookieOptions {
  return {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/',
  };
}

@ApiTags('Identity')
@Controller('auth')
export class AuthController {
  constructor(private readonly identityService: IdentityService) {}

  @Post('otp-requests')
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({
    summary: 'ขอรหัส SMS OTP 6 หลักสำหรับเข้าสู่ระบบด้วยเบอร์มือถือไทย',
    description:
      'ตรวจสอบและแปลงเบอร์มือถือไทย (`06`/`08`/`09` หรือ `+66`) เป็นรูปแบบ E.164 (`+66XXXXXXXXX`) จากนั้นสร้างรหัส OTP 6 หลักพร้อมรหัสอ้างอิง 4 ตัวอักษร (`refCode`) อายุ 5 นาที มีช่วงหน่วงการขอซ้ำ 45 วินาที และจำกัดสูงสุด 5 ครั้งต่อชั่วโมงต่อหมายเลข (ไม่ส่งรหัส OTP ดิบกลับใน HTTP Response โดยเด็ดขาด ในโหมดพัฒนาให้ดูจาก Server Console)',
  })
  @ApiBody({
    description: 'หมายเลขโทรศัพท์มือถือไทย 10 หลัก หรือรูปแบบ +66',
    schema: {
      type: 'object',
      required: ['phoneNumber'],
      properties: {
        phoneNumber: {
          type: 'string',
          description: 'เบอร์มือถือไทย เช่น 0812345678, 081-234-5678 หรือ +66812345678',
          example: '081-234-5678',
        },
      },
      example: {
        phoneNumber: '081-234-5678',
      },
    },
  })
  @ApiResponse({
    status: 201,
    description: 'ส่งรหัส OTP สำเร็จและคืนข้อมูลอ้างอิง Challenge',
    schema: {
      type: 'object',
      required: [
        'challengeId',
        'phoneNumber',
        'refCode',
        'expiresInSeconds',
        'resendAvailableInSeconds',
      ],
      properties: {
        challengeId: {
          type: 'string',
          format: 'uuid',
          description: 'รหัสคำขอ OTP สำหรับใช้ยืนยันในขั้นตอนสร้างเซสชัน',
        },
        phoneNumber: {
          type: 'string',
          description: 'เบอร์มือถือที่แปลงเป็นรูปแบบมาตรฐาน E.164 (+66)',
        },
        refCode: {
          type: 'string',
          description: 'รหัสอ้างอิง 4 ตัวอักษรสำหรับเทียบกับ SMS',
        },
        expiresInSeconds: {
          type: 'integer',
          description: 'อายุของรหัส OTP เป็นวินาที (300 วินาที = 5 นาที)',
        },
        resendAvailableInSeconds: {
          type: 'integer',
          description: 'ระยะเวลานับถอยหลังก่อนขอรหัสใหม่ (45 วินาที)',
        },
      },
      example: {
        challengeId: '514bbfa9-3fd7-406d-932a-f4ace8c993b8',
        phoneNumber: '+66812345678',
        refCode: 'JH42',
        expiresInSeconds: 300,
        resendAvailableInSeconds: 45,
      },
    },
  })
  @ApiValidationError(
    'กรุณากรอกเบอร์โทรศัพท์มือถือไทย 10 หลักให้ถูกต้อง',
    'รูปแบบเบอร์มือถือไทยไม่ถูกต้อง (422)',
    {
      issues: [
        {
          path: 'phoneNumber',
          message: 'กรุณากรอกเบอร์โทรศัพท์มือถือไทย 10 หลักให้ถูกต้อง',
        },
      ],
    },
  )
  @ApiRateLimitError(
    'OTP_RATE_LIMITED',
    'กรุณารอ 45 วินาทีก่อนขอรหัส OTP ใหม่',
    'ติดช่วงหน่วง 45 วินาที หรือขอ OTP เกิน 5 ครั้งต่อชั่วโมง (429)',
    { reason: 'RESEND_COOLDOWN', retryAfterSeconds: 45 },
  )
  requestOtp(
    @Body(new ZodValidationPipe(CreateOtpRequestSchema))
    body: CreateOtpRequestInput,
  ): Promise<OtpRequestResponse> {
    return this.identityService.requestOtp(body.phoneNumber);
  }

  @Post('sessions')
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({
    summary: 'ยืนยันรหัส OTP 6 หลักและสร้างเซสชันผู้ใช้ (Set-Cookie jh_session)',
    description:
      'ตรวจสอบรหัส OTP ด้วยการเทียบแฮช HMAC-SHA256 แบบ Constant-time (เดาผิดได้สูงสุด 5 ครั้ง) หากถูกต้องจะสร้างหรือดึงบัญชีผู้ใช้โดยอัตโนมัติ บันทึกเซสชันอายุ 30 วัน และตั้งค่าคุกกี้ `jh_session` (`HttpOnly; SameSite=Lax; Path=/`)',
  })
  @ApiBody({
    description: 'รหัส Challenge และรหัส OTP 6 หลักที่ได้รับจาก SMS',
    schema: {
      type: 'object',
      required: ['challengeId', 'otpCode'],
      properties: {
        challengeId: {
          type: 'string',
          format: 'uuid',
          description: 'รหัส challengeId จากขั้นตอนขอ OTP',
        },
        otpCode: {
          type: 'string',
          pattern: '^\\d{6}$',
          description: 'รหัส OTP ตัวเลข 6 หลัก',
        },
      },
      example: {
        challengeId: '514bbfa9-3fd7-406d-932a-f4ace8c993b8',
        otpCode: '482910',
      },
    },
  })
  @ApiResponse({
    status: 201,
    description:
      'ยืนยันตัวตนสำเร็จ คืนข้อมูลโปรไฟล์ผู้ใช้และตั้งค่า Cookie `jh_session`',
    schema: {
      type: 'object',
      required: ['user', 'isNewUser'],
      properties: {
        user: {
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
            id: { type: 'string', format: 'uuid' },
            phoneNumber: { type: 'string' },
            fullName: { type: 'string', nullable: true },
            email: { type: 'string', nullable: true },
            phoneVerified: { type: 'boolean' },
            createdAt: { type: 'string', format: 'date-time' },
          },
        },
        isNewUser: {
          type: 'boolean',
          description: 'true หากเพิ่งสร้างบัญชีผู้ใช้ใหม่เป็นครั้งแรก',
        },
      },
      example: {
        user: {
          id: '573752e8-d25a-4153-ba85-ef9f61ddbe56',
          phoneNumber: '+66812345678',
          fullName: null,
          email: null,
          phoneVerified: true,
          createdAt: '2026-06-01T10:00:00.000Z',
        },
        isNewUser: true,
      },
    },
  })
  @ApiBadRequestError(
    'OTP_INVALID',
    'รหัส OTP ไม่ถูกต้อง กรุณาลองใหม่อีกครั้ง',
    'รหัส OTP หรือ challengeId ไม่ถูกต้อง (400)',
    { attemptsRemaining: 4 },
  )
  @ApiGoneError(
    'OTP_EXPIRED',
    'รหัส OTP หมดอายุหรือถูกใช้งานไปแล้ว กรุณาขอรหัสใหม่',
    'รหัส OTP หมดอายุเกิน 5 นาที หรือถูกใช้งานไปแล้ว (410)',
  )
  @ApiValidationError(
    'รหัส OTP ต้องเป็นตัวเลข 6 หลัก',
    'ข้อมูลที่ส่งมาไม่ถูกต้องตามรูปแบบ (422)',
  )
  @ApiRateLimitError(
    'OTP_MAX_ATTEMPTS',
    'กรอกรหัส OTP ผิดครบ 5 ครั้ง รหัสถูกยกเลิกแล้ว กรุณาขอรหัส OTP ใหม่',
    'กรอกรหัส OTP ผิดครบ 5 ครั้งและ Challenge ถูกยกเลิกแล้ว (429)',
    { attemptsRemaining: 0 },
  )
  async createSession(
    @Body(new ZodValidationPipe(VerifyOtpSessionSchema))
    body: VerifyOtpSessionInput,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<CreateSessionResponse> {
    const { response, sessionToken } =
      await this.identityService.verifyOtpAndCreateSession(
        body,
        req.header('user-agent'),
      );

    res.cookie(SESSION_COOKIE_NAME, sessionToken, {
      ...baseCookieOptions(),
      maxAge: SESSION_TTL_MS,
    });

    return response;
  }

  @Delete('sessions/current')
  @UseGuards(SessionAuthGuard)
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiCookieAuth('jh_session')
  @ApiOperation({
    summary: 'ออกจากระบบและเพิกถอนเซสชันปัจจุบัน',
    description:
      'เพิกถอนเซสชันที่ใช้งานอยู่ในระบบทันทีและสั่งล้างคุกกี้ `jh_session` ทำให้โทเค็นเดิมไม่สามารถใช้เรียก API ที่ต้องยืนยันตัวตนได้อีกต่อไป',
  })
  @ApiNoContentResponse({
    description: 'ออกจากระบบและล้างคุกกี้ `jh_session` สำเร็จ (204 No Content)',
  })
  @ApiUnauthorizedError()
  async revokeCurrentSession(
    @Req() req: AuthenticatedRequest,
    @Res({ passthrough: true }) res: Response,
  ): Promise<void> {
    await this.identityService.revokeSession(req.authSession.sessionId);
    res.clearCookie(SESSION_COOKIE_NAME, baseCookieOptions());
  }
}
