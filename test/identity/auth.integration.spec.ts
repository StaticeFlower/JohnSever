import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { configureApp } from '../../src/common/app-setup.js';
import {
  IDENTITY_CLOCK,
  OTP_RESEND_COOLDOWN_MS,
  OTP_TTL_MS,
  SESSION_COOKIE_NAME,
  SMS_OTP_PROVIDER,
} from '../../src/modules/identity/identity.constants.js';
import { IdentityModule } from '../../src/modules/identity/identity.module.js';
import type {
  SendOtpPayload,
  SmsOtpProvider,
} from '../../src/modules/identity/providers/sms-otp.provider.js';

function extractCookieHeader(setCookieHeaders: string[] | string | undefined): string {
  const headers = Array.isArray(setCookieHeaders)
    ? setCookieHeaders
    : setCookieHeaders
      ? [setCookieHeaders]
      : [];
  const sessionCookie = headers.find((header) =>
    header.startsWith(`${SESSION_COOKIE_NAME}=`),
  );
  if (!sessionCookie) {
    throw new Error(`Expected Set-Cookie header for ${SESSION_COOKIE_NAME}`);
  }
  return sessionCookie.split(';')[0];
}

describe('Identity Auth & Profile Integration (/api/v1)', () => {
  let app: INestApplication<App>;
  let sentOtps: SendOtpPayload[];
  let nowMs: number;

  beforeEach(async () => {
    nowMs = Date.parse('2026-06-01T10:00:00.000Z');
    sentOtps = [];

    const mockSmsProvider: SmsOtpProvider = {
      sendOtp: vi.fn(async (payload: SendOtpPayload) => {
        sentOtps.push(payload);
      }),
    };

    const moduleRef = await Test.createTestingModule({
      imports: [IdentityModule],
    })
      .overrideProvider(SMS_OTP_PROVIDER)
      .useValue(mockSmsProvider)
      .overrideProvider(IDENTITY_CLOCK)
      .useValue(() => nowMs)
      .compile();

    app = moduleRef.createNestApplication();
    configureApp(app, { registerGlobalFilter: true });
    await app.init();
  });

  afterEach(async () => {
    await app.close();
  });

  it('completes OTP login -> HttpOnly cookie -> GET/PATCH /users/me -> DELETE logout revocation', async () => {
    // 1. Request OTP with Thai format containing hyphens
    const otpRes = await request(app.getHttpServer())
      .post('/api/v1/auth/otp-requests')
      .send({ phoneNumber: '081-234-5678' })
      .expect(201);

    expect(otpRes.body).toEqual({
      challengeId: expect.any(String),
      phoneNumber: '+66812345678',
      refCode: expect.stringMatching(/^[A-Z]{2}\d{2}$/),
      expiresInSeconds: 300,
      resendAvailableInSeconds: 45,
    });
    expect(otpRes.body.otpCode).toBeUndefined();
    expect(sentOtps).toHaveLength(1);
    expect(sentOtps[0].phoneNumber).toBe('+66812345678');

    // 2. Verify OTP and create session cookie
    const sessionRes = await request(app.getHttpServer())
      .post('/api/v1/auth/sessions')
      .send({
        challengeId: otpRes.body.challengeId,
        otpCode: sentOtps[0].otpCode,
      })
      .expect(201);

    expect(sessionRes.body).toEqual({
      user: {
        id: expect.any(String),
        phoneNumber: '+66812345678',
        fullName: null,
        email: null,
        phoneVerified: true,
        createdAt: '2026-06-01T10:00:00.000Z',
      },
      isNewUser: true,
    });

    const rawSetCookie = sessionRes.headers['set-cookie'];
    const setCookies = Array.isArray(rawSetCookie)
      ? rawSetCookie
      : rawSetCookie
        ? [rawSetCookie]
        : [];
    const sessionSetCookie = setCookies.find((c) =>
      c.startsWith(`${SESSION_COOKIE_NAME}=`),
    );
    expect(sessionSetCookie).toBeDefined();
    expect(sessionSetCookie).toContain('HttpOnly');
    expect(sessionSetCookie).toContain('SameSite=Lax');
    expect(sessionSetCookie).toContain('Path=/');

    const cookieHeader = extractCookieHeader(rawSetCookie);

    // 3. GET /api/v1/users/me with cookie
    const meRes = await request(app.getHttpServer())
      .get('/api/v1/users/me')
      .set('Cookie', cookieHeader)
      .expect(200);

    expect(meRes.body).toEqual(sessionRes.body.user);

    // 4. PATCH /api/v1/users/me to set fullName and email
    const patchRes = await request(app.getHttpServer())
      .patch('/api/v1/users/me')
      .set('Cookie', cookieHeader)
      .send({ fullName: 'สมชาย ใจดี', email: 'somchai@johnhub.th' })
      .expect(200);

    expect(patchRes.body).toEqual({
      ...sessionRes.body.user,
      fullName: 'สมชาย ใจดี',
      email: 'somchai@johnhub.th',
    });

    // 5. PATCH /api/v1/users/me can clear email with null
    const clearEmailRes = await request(app.getHttpServer())
      .patch('/api/v1/users/me')
      .set('Cookie', cookieHeader)
      .send({ email: null })
      .expect(200);

    expect(clearEmailRes.body.email).toBeNull();
    expect(clearEmailRes.body.fullName).toBe('สมชาย ใจดี');

    // 6. PATCH /api/v1/users/me rejects invalid email with 422 VALIDATION_ERROR
    const invalidPatchRes = await request(app.getHttpServer())
      .patch('/api/v1/users/me')
      .set('Cookie', cookieHeader)
      .send({ email: 'not-an-email' })
      .expect(422);

    expect(invalidPatchRes.body).toEqual({
      error: {
        code: 'VALIDATION_ERROR',
        message: expect.any(String),
        details: { issues: expect.any(Array) },
      },
    });

    // 7. DELETE /api/v1/auth/sessions/current revokes session and clears cookie
    const logoutRes = await request(app.getHttpServer())
      .delete('/api/v1/auth/sessions/current')
      .set('Cookie', cookieHeader)
      .expect(204);

    const clearedCookies = Array.isArray(logoutRes.headers['set-cookie'])
      ? logoutRes.headers['set-cookie']
      : logoutRes.headers['set-cookie']
        ? [logoutRes.headers['set-cookie']]
        : [];
    expect(
      clearedCookies.some((c) => c.startsWith(`${SESSION_COOKIE_NAME}=;`)),
    ).toBe(true);

    // 8. Reusing revoked cookie returns 401 UNAUTHENTICATED
    const afterLogoutRes = await request(app.getHttpServer())
      .get('/api/v1/users/me')
      .set('Cookie', cookieHeader)
      .expect(401);

    expect(afterLogoutRes.body).toEqual({
      error: {
        code: 'UNAUTHENTICATED',
        message: expect.any(String),
      },
    });
  });

  it('rejects invalid phone numbers with 422 VALIDATION_ERROR', async () => {
    const res = await request(app.getHttpServer())
      .post('/api/v1/auth/otp-requests')
      .send({ phoneNumber: '021234567' })
      .expect(422);

    expect(res.body).toEqual({
      error: {
        code: 'VALIDATION_ERROR',
        message: expect.any(String),
        details: { issues: expect.any(Array) },
      },
    });
    expect(sentOtps).toHaveLength(0);
  });

  it('enforces 45s cooldown and 5 requests/hour/phone rate limit with 429 OTP_RATE_LIMITED', async () => {
    await request(app.getHttpServer())
      .post('/api/v1/auth/otp-requests')
      .send({ phoneNumber: '0891112222' })
      .expect(201);

    // Immediate retry within 45s -> 429
    nowMs += 5_000;
    const cooldownRes = await request(app.getHttpServer())
      .post('/api/v1/auth/otp-requests')
      .send({ phoneNumber: '+66891112222' })
      .expect(429);

    expect(cooldownRes.body).toEqual({
      error: {
        code: 'OTP_RATE_LIMITED',
        message: expect.any(String),
        details: {
          reason: 'RESEND_COOLDOWN',
          retryAfterSeconds: 40,
        },
      },
    });

    // Make 4 more requests spaced 45s apart (total 5/hr)
    for (let i = 0; i < 4; i += 1) {
      nowMs += OTP_RESEND_COOLDOWN_MS;
      await request(app.getHttpServer())
        .post('/api/v1/auth/otp-requests')
        .send({ phoneNumber: '0891112222' })
        .expect(201);
    }

    // 6th request within the hour -> 429 HOURLY_LIMIT
    nowMs += OTP_RESEND_COOLDOWN_MS;
    const rateLimitRes = await request(app.getHttpServer())
      .post('/api/v1/auth/otp-requests')
      .send({ phoneNumber: '0891112222' })
      .expect(429);

    expect(rateLimitRes.body).toEqual({
      error: {
        code: 'OTP_RATE_LIMITED',
        message: expect.any(String),
        details: {
          reason: 'HOURLY_LIMIT',
          retryAfterSeconds: expect.any(Number),
        },
      },
    });
  });

  it('handles wrong OTP (400), max 5 attempts (429), and expired OTP (410)', async () => {
    const otpRes = await request(app.getHttpServer())
      .post('/api/v1/auth/otp-requests')
      .send({ phoneNumber: '0612345678' })
      .expect(201);

    const realOtp = sentOtps[0].otpCode;
    const wrongOtp = realOtp === '111111' ? '222222' : '111111';

    for (let i = 1; i <= 4; i += 1) {
      const wrongRes = await request(app.getHttpServer())
        .post('/api/v1/auth/sessions')
        .send({ challengeId: otpRes.body.challengeId, otpCode: wrongOtp })
        .expect(400);

      expect(wrongRes.body).toEqual({
        error: {
          code: 'OTP_INVALID',
          message: expect.any(String),
          details: { attemptsRemaining: 5 - i },
        },
      });
    }

    // 5th wrong attempt -> 429 OTP_MAX_ATTEMPTS
    const maxRes = await request(app.getHttpServer())
      .post('/api/v1/auth/sessions')
      .send({ challengeId: otpRes.body.challengeId, otpCode: wrongOtp })
      .expect(429);

    expect(maxRes.body.error.code).toBe('OTP_MAX_ATTEMPTS');

    // Request a new OTP and let it expire after 5 minutes
    nowMs += OTP_RESEND_COOLDOWN_MS;
    const otpRes2 = await request(app.getHttpServer())
      .post('/api/v1/auth/otp-requests')
      .send({ phoneNumber: '0612345678' })
      .expect(201);

    nowMs += OTP_TTL_MS + 1000;
    const expiredRes = await request(app.getHttpServer())
      .post('/api/v1/auth/sessions')
      .send({
        challengeId: otpRes2.body.challengeId,
        otpCode: sentOtps[1].otpCode,
      })
      .expect(410);

    expect(expiredRes.body).toEqual({
      error: {
        code: 'OTP_EXPIRED',
        message: expect.any(String),
      },
    });
  });

  it('requires authentication for /users/me and DELETE /auth/sessions/current', async () => {
    const meRes = await request(app.getHttpServer())
      .get('/api/v1/users/me')
      .expect(401);
    expect(meRes.body.error.code).toBe('UNAUTHENTICATED');

    const logoutRes = await request(app.getHttpServer())
      .delete('/api/v1/auth/sessions/current')
      .expect(401);
    expect(logoutRes.body.error.code).toBe('UNAUTHENTICATED');
  });

  it('configures CORS headers with credentials for configured WEB_ORIGIN', async () => {
    const res = await request(app.getHttpServer())
      .options('/api/v1/auth/otp-requests')
      .set('Origin', 'http://localhost:3000')
      .set('Access-Control-Request-Method', 'POST')
      .expect(204);

    expect(res.headers['access-control-allow-origin']).toBe(
      'http://localhost:3000',
    );
    expect(res.headers['access-control-allow-credentials']).toBe('true');
  });
});
