import {
  CreateOtpRequestSchema,
  ThaiPhoneSchema,
  UpdateProfileSchema,
  VerifyOtpSessionSchema,
} from './identity.schemas.js';

describe('ThaiPhoneSchema', () => {
  it.each([
    ['0812345678', '+66812345678'],
    ['081-234-5678', '+66812345678'],
    ['081 234 5678', '+66812345678'],
    [' 061-999-0001 ', '+66619990001'],
    ['0991112222', '+66991112222'],
    ['+66812345678', '+66812345678'],
    ['+66 81-234-5678', '+66812345678'],
    ['+66612345678', '+66612345678'],
    ['+66912345678', '+66912345678'],
  ])('normalizes valid Thai mobile %s to %s', (input, expected) => {
    expect(ThaiPhoneSchema.parse(input)).toBe(expected);
  });

  it.each([
    '021234567',
    '0212345678',
    '0712345678',
    '0112345678',
    '081234567',
    '08123456789',
    '+6621234567',
    '+14155552671',
    'abcdefghij',
    '',
  ])('rejects invalid phone number %s', (input) => {
    const result = ThaiPhoneSchema.safeParse(input);
    expect(result.success).toBe(false);
  });
});

describe('CreateOtpRequestSchema', () => {
  it('parses and normalizes phoneNumber', () => {
    expect(
      CreateOtpRequestSchema.parse({ phoneNumber: '081-234-5678' }),
    ).toEqual({
      phoneNumber: '+66812345678',
    });
  });
});

describe('VerifyOtpSessionSchema', () => {
  it('accepts valid challengeId and 6-digit otpCode', () => {
    expect(
      VerifyOtpSessionSchema.parse({
        challengeId: 'ch-123',
        otpCode: '482910',
      }),
    ).toEqual({
      challengeId: 'ch-123',
      otpCode: '482910',
    });
  });

  it('rejects non-6-digit otpCode or blank challengeId', () => {
    expect(
      VerifyOtpSessionSchema.safeParse({
        challengeId: 'ch-123',
        otpCode: '12345',
      }).success,
    ).toBe(false);
    expect(
      VerifyOtpSessionSchema.safeParse({
        challengeId: 'ch-123',
        otpCode: '12ab56',
      }).success,
    ).toBe(false);
    expect(
      VerifyOtpSessionSchema.safeParse({
        challengeId: '   ',
        otpCode: '123456',
      }).success,
    ).toBe(false);
  });
});

describe('UpdateProfileSchema', () => {
  it('accepts valid fullName, email, and nullable email', () => {
    expect(
      UpdateProfileSchema.parse({
        fullName: '  สมชาย ใจดี  ',
        email: '  somchai@example.com ',
      }),
    ).toEqual({
      fullName: 'สมชาย ใจดี',
      email: 'somchai@example.com',
    });

    expect(
      UpdateProfileSchema.parse({
        fullName: null,
        email: null,
      }),
    ).toEqual({
      fullName: null,
      email: null,
    });
  });

  it('strips unknown keys and rejects malformed email or blank fullName', () => {
    expect(
      UpdateProfileSchema.parse({
        fullName: 'สมหญิง',
        phoneNumber: '+66999999999',
      }),
    ).toEqual({ fullName: 'สมหญิง' });

    expect(
      UpdateProfileSchema.safeParse({ email: 'not-an-email' }).success,
    ).toBe(false);
    expect(UpdateProfileSchema.safeParse({ fullName: '   ' }).success).toBe(
      false,
    );
  });
});
