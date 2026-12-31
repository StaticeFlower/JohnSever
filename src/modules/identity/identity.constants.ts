export const IDENTITY_STORE = Symbol('IDENTITY_STORE');
export const SMS_OTP_PROVIDER = Symbol('SMS_OTP_PROVIDER');
export const IDENTITY_CLOCK = Symbol('IDENTITY_CLOCK');
export const OTP_HMAC_SECRET = Symbol('OTP_HMAC_SECRET');

export const SESSION_COOKIE_NAME = 'jh_session';

export const OTP_LENGTH = 6;
export const OTP_TTL_SECONDS = 300;
export const OTP_TTL_MS = OTP_TTL_SECONDS * 1000;

export const OTP_RESEND_COOLDOWN_SECONDS = 45;
export const OTP_RESEND_COOLDOWN_MS = OTP_RESEND_COOLDOWN_SECONDS * 1000;

export const OTP_RATE_LIMIT_MAX_PER_HOUR = 5;
export const OTP_RATE_LIMIT_WINDOW_SECONDS = 3600;
export const OTP_RATE_LIMIT_WINDOW_MS = OTP_RATE_LIMIT_WINDOW_SECONDS * 1000;

export const OTP_MAX_ATTEMPTS = 5;

export const SESSION_TTL_DAYS = 30;
export const SESSION_TTL_SECONDS = SESSION_TTL_DAYS * 24 * 60 * 60;
export const SESSION_TTL_MS = SESSION_TTL_SECONDS * 1000;

export type IdentityClock = () => number;
