import { createHash, createHmac, randomBytes, randomInt, randomUUID, timingSafeEqual } from 'node:crypto';
import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import { ApiError } from '../../common/errors/api-error.js';
import { asUserId, type UserId } from '../../common/types/branded.js';
import {
  IDENTITY_CLOCK,
  IDENTITY_STORE,
  OTP_HMAC_SECRET,
  OTP_LENGTH,
  OTP_MAX_ATTEMPTS,
  OTP_RATE_LIMIT_MAX_PER_HOUR,
  OTP_RATE_LIMIT_WINDOW_MS,
  OTP_RESEND_COOLDOWN_MS,
  OTP_RESEND_COOLDOWN_SECONDS,
  OTP_TTL_MS,
  OTP_TTL_SECONDS,
  SESSION_TTL_MS,
  SMS_OTP_PROVIDER,
  type IdentityClock,
} from './identity.constants.js';
import type {
  CreateSessionResponse,
  CurrentUserPayload,
  OtpRequestResponse,
  UpdateProfileInput,
  UserProfile,
  VerifyOtpSessionInput,
} from './identity.schemas.js';
import type { IdentityStore, UserRecord } from './identity.store.js';
import type { SmsOtpProvider } from './providers/sms-otp.provider.js';

const REF_LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
const REF_DIGITS = '0123456789';

function toUserProfile(user: UserRecord): UserProfile {
  return {
    id: user.id,
    phoneNumber: user.phoneNumber,
    fullName: user.fullName,
    email: user.email,
    phoneVerified: true,
    createdAt: user.createdAt.toISOString(),
  };
}

export interface VerifyOtpResult {
  response: CreateSessionResponse;
  sessionToken: string;
}

export interface AuthenticatedSession {
  user: CurrentUserPayload;
  sessionId: string;
}

@Injectable()
export class IdentityService {
  constructor(
    @Inject(IDENTITY_STORE) private readonly store: IdentityStore,
    @Inject(SMS_OTP_PROVIDER) private readonly smsProvider: SmsOtpProvider,
    @Inject(IDENTITY_CLOCK) private readonly clock: IdentityClock,
    @Inject(OTP_HMAC_SECRET) private readonly otpSecret: string,
  ) {}

  generateOtpCode(): string {
    const max = 10 ** OTP_LENGTH;
    return randomInt(0, max).toString().padStart(OTP_LENGTH, '0');
  }

  generateRefCode(): string {
    const l1 = REF_LETTERS[randomInt(0, REF_LETTERS.length)];
    const l2 = REF_LETTERS[randomInt(0, REF_LETTERS.length)];
    const d1 = REF_DIGITS[randomInt(0, REF_DIGITS.length)];
    const d2 = REF_DIGITS[randomInt(0, REF_DIGITS.length)];
    return `${l1}${l2}${d1}${d2}`;
  }

  hashOtp(challengeId: string, otpCode: string): string {
    return createHmac('sha256', this.otpSecret)
      .update(`${challengeId}:${otpCode}`)
      .digest('hex');
  }

  verifyOtpHash(
    challengeId: string,
    otpCode: string,
    expectedHash: string,
  ): boolean {
    const actualHash = this.hashOtp(challengeId, otpCode);
    const actualBuf = Buffer.from(actualHash, 'hex');
    const expectedBuf = Buffer.from(expectedHash, 'hex');
    if (actualBuf.length !== expectedBuf.length) {
      return false;
    }
    return timingSafeEqual(actualBuf, expectedBuf);
  }

  hashSessionToken(rawToken: string): string {
    return createHash('sha256').update(rawToken).digest('hex');
  }

  async requestOtp(phoneNumber: string): Promise<OtpRequestResponse> {
    const nowMs = this.clock();
    const windowStartMs = nowMs - OTP_RATE_LIMIT_WINDOW_MS;
    const recentTimestamps = await this.store.getRecentOtpRequestTimestamps(
      phoneNumber,
      windowStartMs,
    );

    if (recentTimestamps.length >= OTP_RATE_LIMIT_MAX_PER_HOUR) {
      const oldestInWindow = recentTimestamps[0];
      const retryAfterSeconds = Math.max(
        1,
        Math.ceil((oldestInWindow + OTP_RATE_LIMIT_WINDOW_MS - nowMs) / 1000),
      );
      throw new ApiError(
        HttpStatus.TOO_MANY_REQUESTS,
        'OTP_RATE_LIMITED',
        'คุณขอรหัส OTP เกินจำนวนที่กำหนด (5 ครั้ง/ชั่วโมง) กรุณาลองใหม่ภายหลัง',
        { reason: 'HOURLY_LIMIT', retryAfterSeconds },
      );
    }

    const latestTimestamp = recentTimestamps[recentTimestamps.length - 1];
    if (
      latestTimestamp !== undefined &&
      nowMs - latestTimestamp < OTP_RESEND_COOLDOWN_MS
    ) {
      const retryAfterSeconds = Math.max(
        1,
        Math.ceil((latestTimestamp + OTP_RESEND_COOLDOWN_MS - nowMs) / 1000),
      );
      throw new ApiError(
        HttpStatus.TOO_MANY_REQUESTS,
        'OTP_RATE_LIMITED',
        `กรุณารอ ${retryAfterSeconds} วินาทีก่อนขอรหัส OTP ใหม่`,
        { reason: 'RESEND_COOLDOWN', retryAfterSeconds },
      );
    }

    const challengeId = randomUUID();
    const otpCode = this.generateOtpCode();
    const refCode = this.generateRefCode();
    const otpHash = this.hashOtp(challengeId, otpCode);
    const createdAt = new Date(nowMs);
    const expiresAt = new Date(nowMs + OTP_TTL_MS);

    await this.store.saveOtpChallenge({
      challengeId,
      phoneNumber,
      otpHash,
      refCode,
      attempts: 0,
      expiresAt,
      consumedAt: null,
      invalidatedAt: null,
      createdAt,
    });

    await this.store.recordOtpRequestTimestamp(
      phoneNumber,
      nowMs,
      OTP_RATE_LIMIT_WINDOW_MS,
    );

    await this.smsProvider.sendOtp({
      phoneNumber,
      otpCode,
      refCode,
      expiresInSeconds: OTP_TTL_SECONDS,
    });

    return {
      challengeId,
      phoneNumber,
      refCode,
      expiresInSeconds: OTP_TTL_SECONDS,
      resendAvailableInSeconds: OTP_RESEND_COOLDOWN_SECONDS,
    };
  }

  async verifyOtpAndCreateSession(
    input: VerifyOtpSessionInput,
    userAgent?: string,
  ): Promise<VerifyOtpResult> {
    const nowMs = this.clock();
    const challenge = await this.store.findOtpChallenge(input.challengeId);

    if (!challenge) {
      throw new ApiError(
        HttpStatus.BAD_REQUEST,
        'OTP_INVALID',
        'รหัส OTP หรือรหัสอ้างอิงไม่ถูกต้อง กรุณาตรวจสอบอีกครั้ง',
      );
    }

    if (
      challenge.invalidatedAt !== null ||
      challenge.attempts >= OTP_MAX_ATTEMPTS
    ) {
      throw new ApiError(
        HttpStatus.TOO_MANY_REQUESTS,
        'OTP_MAX_ATTEMPTS',
        'กรอกรหัส OTP ผิดครบ 5 ครั้ง รหัสถูกยกเลิกแล้ว กรุณาขอรหัส OTP ใหม่',
        { attemptsRemaining: 0 },
      );
    }

    if (
      challenge.consumedAt !== null ||
      nowMs >= challenge.expiresAt.getTime()
    ) {
      throw new ApiError(
        HttpStatus.GONE,
        'OTP_EXPIRED',
        'รหัส OTP หมดอายุหรือถูกใช้งานไปแล้ว กรุณาขอรหัสใหม่',
      );
    }

    const isMatch = this.verifyOtpHash(
      challenge.challengeId,
      input.otpCode,
      challenge.otpHash,
    );

    if (!isMatch) {
      const nextAttempts = challenge.attempts + 1;
      if (nextAttempts >= OTP_MAX_ATTEMPTS) {
        await this.store.updateOtpChallenge({
          ...challenge,
          attempts: nextAttempts,
          invalidatedAt: new Date(nowMs),
        });
        throw new ApiError(
          HttpStatus.TOO_MANY_REQUESTS,
          'OTP_MAX_ATTEMPTS',
          'กรอกรหัส OTP ผิดครบ 5 ครั้ง รหัสถูกยกเลิกแล้ว กรุณาขอรหัส OTP ใหม่',
          { attemptsRemaining: 0 },
        );
      }

      await this.store.updateOtpChallenge({
        ...challenge,
        attempts: nextAttempts,
      });
      throw new ApiError(
        HttpStatus.BAD_REQUEST,
        'OTP_INVALID',
        'รหัส OTP ไม่ถูกต้อง กรุณาลองใหม่อีกครั้ง',
        { attemptsRemaining: OTP_MAX_ATTEMPTS - nextAttempts },
      );
    }

    await this.store.updateOtpChallenge({
      ...challenge,
      consumedAt: new Date(nowMs),
    });

    const nowDate = new Date(nowMs);
    let user = await this.store.findUserByPhone(challenge.phoneNumber);
    let isNewUser = false;

    if (!user) {
      isNewUser = true;
      user = await this.store.createUser({
        id: asUserId(randomUUID()),
        phoneNumber: challenge.phoneNumber,
        now: nowDate,
      });
    }

    const sessionToken = randomBytes(32).toString('base64url');
    const tokenHash = this.hashSessionToken(sessionToken);

    await this.store.createSession({
      id: randomUUID(),
      userId: user.id,
      tokenHash,
      expiresAt: new Date(nowMs + SESSION_TTL_MS),
      revokedAt: null,
      userAgent: userAgent ?? null,
      createdAt: nowDate,
    });

    return {
      response: {
        user: toUserProfile(user),
        isNewUser,
      },
      sessionToken,
    };
  }

  async authenticateSessionToken(
    rawToken: string | undefined,
  ): Promise<AuthenticatedSession> {
    if (!rawToken || rawToken.trim().length === 0) {
      throw new ApiError(
        HttpStatus.UNAUTHORIZED,
        'UNAUTHENTICATED',
        'กรุณาเข้าสู่ระบบก่อนใช้งาน',
      );
    }

    const nowMs = this.clock();
    const tokenHash = this.hashSessionToken(rawToken);
    const session = await this.store.findSessionByTokenHash(tokenHash);

    if (
      !session ||
      session.revokedAt !== null ||
      nowMs >= session.expiresAt.getTime()
    ) {
      throw new ApiError(
        HttpStatus.UNAUTHORIZED,
        'UNAUTHENTICATED',
        'เซสชันหมดอายุหรือไม่ถูกต้อง กรุณาเข้าสู่ระบบใหม่',
      );
    }

    const user = await this.store.findUserById(session.userId);
    if (!user) {
      throw new ApiError(
        HttpStatus.UNAUTHORIZED,
        'UNAUTHENTICATED',
        'ไม่พบบัญชีผู้ใช้ กรุณาเข้าสู่ระบบใหม่',
      );
    }

    await this.store.touchSessionExpiry(
      session.id,
      new Date(nowMs + SESSION_TTL_MS),
    );

    return {
      user: {
        userId: user.id,
        phoneNumber: user.phoneNumber,
      },
      sessionId: session.id,
    };
  }

  async revokeSession(sessionId: string): Promise<void> {
    await this.store.revokeSession(sessionId, new Date(this.clock()));
  }

  async getProfile(userId: UserId): Promise<UserProfile> {
    const user = await this.store.findUserById(userId);
    if (!user) {
      throw new ApiError(
        HttpStatus.UNAUTHORIZED,
        'UNAUTHENTICATED',
        'ไม่พบบัญชีผู้ใช้ กรุณาเข้าสู่ระบบใหม่',
      );
    }
    return toUserProfile(user);
  }

  async updateProfile(
    userId: UserId,
    input: UpdateProfileInput,
  ): Promise<UserProfile> {
    const updated = await this.store.updateUserProfile(
      userId,
      input,
      new Date(this.clock()),
    );
    if (!updated) {
      throw new ApiError(
        HttpStatus.UNAUTHORIZED,
        'UNAUTHENTICATED',
        'ไม่พบบัญชีผู้ใช้ กรุณาเข้าสู่ระบบใหม่',
      );
    }
    return toUserProfile(updated);
  }
}
