import { HttpStatus } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { ApiError } from '../../common/errors/api-error.js';
import { asUserId } from '../../common/types/branded.js';
import {
  IDENTITY_CLOCK,
  IDENTITY_STORE,
  OTP_HMAC_SECRET,
  OTP_RATE_LIMIT_WINDOW_MS,
  OTP_RESEND_COOLDOWN_MS,
  OTP_TTL_MS,
  SESSION_TTL_MS,
  SMS_OTP_PROVIDER,
} from './identity.constants.js';
import { IdentityReader } from './identity.reader.js';
import { IdentityService } from './identity.service.js';
import { InMemoryIdentityStore } from './in-memory-identity.store.js';
import type { SendOtpPayload, SmsOtpProvider } from './providers/sms-otp.provider.js';

describe('IdentityService & IdentityReader', () => {
  let service: IdentityService;
  let reader: IdentityReader;
  let store: InMemoryIdentityStore;
  let sentOtps: SendOtpPayload[];
  let sendOtpMock: ReturnType<typeof vi.fn<(payload: SendOtpPayload) => Promise<void>>>;
  let nowMs: number;

  beforeEach(async () => {
    nowMs = Date.parse('2026-06-01T10:00:00.000Z');
    sentOtps = [];
    sendOtpMock = vi.fn(async (payload: SendOtpPayload) => {
      sentOtps.push(payload);
    });
    const smsProvider: SmsOtpProvider = {
      sendOtp: sendOtpMock,
    };

    const moduleRef = await Test.createTestingModule({
      providers: [
        InMemoryIdentityStore,
        { provide: IDENTITY_STORE, useExisting: InMemoryIdentityStore },
        { provide: SMS_OTP_PROVIDER, useValue: smsProvider },
        { provide: IDENTITY_CLOCK, useValue: () => nowMs },
        { provide: OTP_HMAC_SECRET, useValue: 'unit-test-hmac-secret' },
        IdentityService,
        IdentityReader,
      ],
    }).compile();

    service = moduleRef.get(IdentityService);
    reader = moduleRef.get(IdentityReader);
    store = moduleRef.get(InMemoryIdentityStore);
  });

  it('generates 6-digit OTP and 4-char refCode', () => {
    for (let i = 0; i < 20; i += 1) {
      expect(service.generateOtpCode()).toMatch(/^\d{6}$/);
      expect(service.generateRefCode()).toMatch(/^[A-Z]{2}\d{2}$/);
    }
  });

  it('verifies OTP hash in constant time and binds to challengeId', () => {
    const hash = service.hashOtp('challenge-1', '482910');
    expect(hash).not.toContain('482910');
    expect(service.verifyOtpHash('challenge-1', '482910', hash)).toBe(true);
    expect(service.verifyOtpHash('challenge-1', '482911', hash)).toBe(false);
    expect(service.verifyOtpHash('challenge-2', '482910', hash)).toBe(false);
    expect(service.verifyOtpHash('challenge-1', '482910', 'deadbeef')).toBe(
      false,
    );
  });

  it('stores only hashed OTP, sends SMS, and never exposes raw OTP in response', async () => {
    const result = await service.requestOtp('+66812345678');

    expect(result).toEqual({
      challengeId: expect.any(String),
      phoneNumber: '+66812345678',
      refCode: expect.stringMatching(/^[A-Z]{2}\d{2}$/),
      expiresInSeconds: 300,
      resendAvailableInSeconds: 45,
    });
    expect('otpCode' in result).toBe(false);
    expect(sendOtpMock).toHaveBeenCalledTimes(1);

    const stored = await store.findOtpChallenge(result.challengeId);
    expect(stored).not.toBeNull();
    expect(stored?.otpHash).not.toBe(sentOtps[0].otpCode);
    expect(stored?.otpHash).toMatch(/^[a-f0-9]{64}$/);
  });

  it('enforces 45-second resend cooldown and 5 requests per hour rate limit', async () => {
    await service.requestOtp('+66812345678');

    // Immediate retry within 45s -> 429 OTP_RATE_LIMITED
    nowMs += 10_000;
    await expect(service.requestOtp('+66812345678')).rejects.toMatchObject({
      code: 'OTP_RATE_LIMITED',
      details: { reason: 'RESEND_COOLDOWN', retryAfterSeconds: 35 },
    });

    // Advance past 45s and make 4 more requests (total 5 in the hour)
    for (let i = 0; i < 4; i += 1) {
      nowMs += OTP_RESEND_COOLDOWN_MS;
      await service.requestOtp('+66812345678');
    }

    // 6th request within the same hour (even after 45s cooldown) -> 429 HOURLY_LIMIT
    nowMs += OTP_RESEND_COOLDOWN_MS;
    await expect(service.requestOtp('+66812345678')).rejects.toMatchObject({
      code: 'OTP_RATE_LIMITED',
      details: { reason: 'HOURLY_LIMIT' },
    });

    // Once the first request falls out of the 1-hour window, a new request succeeds
    nowMs = Date.parse('2026-06-01T10:00:00.000Z') + OTP_RATE_LIMIT_WINDOW_MS + 1;
    const allowed = await service.requestOtp('+66812345678');
    expect(allowed.phoneNumber).toBe('+66812345678');
  });

  it('invalidates challenge on 5th failed attempt and blocks further attempts', async () => {
    const req = await service.requestOtp('+66812345678');
    const realOtp = sentOtps[0].otpCode;
    const wrongOtp = realOtp === '000000' ? '999999' : '000000';

    for (let attempt = 1; attempt <= 4; attempt += 1) {
      await expect(
        service.verifyOtpAndCreateSession({
          challengeId: req.challengeId,
          otpCode: wrongOtp,
        }),
      ).rejects.toMatchObject({
        code: 'OTP_INVALID',
        details: { attemptsRemaining: 5 - attempt },
      });
    }

    // 5th wrong attempt -> 429 OTP_MAX_ATTEMPTS
    await expect(
      service.verifyOtpAndCreateSession({
        challengeId: req.challengeId,
        otpCode: wrongOtp,
      }),
    ).rejects.toMatchObject({
      code: 'OTP_MAX_ATTEMPTS',
      details: { attemptsRemaining: 0 },
    });

    // Even the real OTP is now rejected with OTP_MAX_ATTEMPTS
    await expect(
      service.verifyOtpAndCreateSession({
        challengeId: req.challengeId,
        otpCode: realOtp,
      }),
    ).rejects.toMatchObject({
      code: 'OTP_MAX_ATTEMPTS',
    });
  });

  it('rejects expired OTP with 410 OTP_EXPIRED and prevents OTP replay', async () => {
    const first = await service.requestOtp('+66812345678');
    const firstOtp = sentOtps[0].otpCode;

    nowMs += OTP_TTL_MS;
    try {
      await service.verifyOtpAndCreateSession({
        challengeId: first.challengeId,
        otpCode: firstOtp,
      });
      expect.unreachable('should have thrown OTP_EXPIRED');
    } catch (error) {
      expect(error).toBeInstanceOf(ApiError);
      expect((error as ApiError).getStatus()).toBe(HttpStatus.GONE);
      expect((error as ApiError).code).toBe('OTP_EXPIRED');
    }

    const second = await service.requestOtp('+66812345678');
    const secondOtp = sentOtps[1].otpCode;
    const verified = await service.verifyOtpAndCreateSession({
      challengeId: second.challengeId,
      otpCode: secondOtp,
    });
    expect(verified.response.isNewUser).toBe(true);

    // Replaying the same OTP fails with 410 OTP_EXPIRED
    await expect(
      service.verifyOtpAndCreateSession({
        challengeId: second.challengeId,
        otpCode: secondOtp,
      }),
    ).rejects.toMatchObject({
      code: 'OTP_EXPIRED',
    });
  });

  it('authenticates sessions with sliding expiration, supports revocation, and exposes IdentityReader', async () => {
    const req = await service.requestOtp('+66891112222');
    const { response, sessionToken } = await service.verifyOtpAndCreateSession(
      {
        challengeId: req.challengeId,
        otpCode: sentOtps[0].otpCode,
      },
      'vitest-agent',
    );

    expect(response.isNewUser).toBe(true);
    expect(response.user.phoneVerified).toBe(true);

    // Advance 20 days; session should still be valid and slide forward another 30 days
    nowMs += 20 * 24 * 60 * 60 * 1000;
    const auth1 = await service.authenticateSessionToken(sessionToken);
    expect(auth1.user).toEqual({
      userId: response.user.id,
      phoneNumber: '+66891112222',
    });

    // Advance another 20 days (40 days since login, 20 days since last touch) -> still valid!
    nowMs += 20 * 24 * 60 * 60 * 1000;
    const auth2 = await service.authenticateSessionToken(sessionToken);
    expect(auth2.sessionId).toBe(auth1.sessionId);

    // Update profile & verify IdentityReader.getUserContact
    await service.updateProfile(response.user.id, {
      fullName: 'สมชาย ใจดี',
      email: 'somchai@example.com',
    });

    const contact = await reader.getUserContact(response.user.id);
    expect(contact).toEqual({
      userId: response.user.id,
      phoneNumber: '+66891112222',
      fullName: 'สมชาย ใจดี',
      email: 'somchai@example.com',
      notificationPrefs: {
        notifyPreExpirySms: true,
        notifyOverstaySms: true,
        notifyReceiptEmail: true,
      },
    });
    expect(await reader.getUserContact(asUserId('missing-user'))).toBeNull();

    // Revoke session -> subsequent auth fails with 401 UNAUTHENTICATED
    await service.revokeSession(auth2.sessionId);
    await expect(
      service.authenticateSessionToken(sessionToken),
    ).rejects.toMatchObject({
      code: 'UNAUTHENTICATED',
    });

    // New login for same phone returns isNewUser: false and expires after 30 days idle
    nowMs += OTP_RESEND_COOLDOWN_MS;
    const req2 = await service.requestOtp('+66891112222');
    const login2 = await service.verifyOtpAndCreateSession({
      challengeId: req2.challengeId,
      otpCode: sentOtps[1].otpCode,
    });
    expect(login2.response.isNewUser).toBe(false);

    nowMs += SESSION_TTL_MS;
    await expect(
      service.authenticateSessionToken(login2.sessionToken),
    ).rejects.toMatchObject({
      code: 'UNAUTHENTICATED',
    });
  });
});
