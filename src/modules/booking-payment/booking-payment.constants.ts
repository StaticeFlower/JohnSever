export const BOOKING_STORE = Symbol('BOOKING_STORE');
export const IDEMPOTENCY_STORE = Symbol('IDEMPOTENCY_STORE');
export const PROMPTPAY_PROVIDER = Symbol('PROMPTPAY_PROVIDER');
export const BOOKING_CLOCK = Symbol('BOOKING_CLOCK');
export const PROMPTPAY_WEBHOOK_SECRET = Symbol('PROMPTPAY_WEBHOOK_SECRET');
export const BOOKING_HOLD_TTL_MS_TOKEN = Symbol('BOOKING_HOLD_TTL_MS_TOKEN');

export const BOOKING_HOLD_TTL_MS = 5 * 60 * 1000;
export const VEHICLE_SWITCH_CUTOFF_MS = 15 * 60 * 1000;
export const EXIT_GRACE_BUFFER_MINS = 10;
export const EXIT_GRACE_BUFFER_MS = EXIT_GRACE_BUFFER_MINS * 60 * 1000;
export const IDEMPOTENCY_TTL_MS = 14 * 24 * 60 * 60 * 1000;
export const DAY_PASS_DURATION_HOURS = 12;

export const ACTIVE_BOOKING_STATUSES = [
  'HOLD',
  'PAID',
  'ACTIVE_IN_LOT',
  'OVERSTAY',
] as const;

export const PAID_BOOKING_STATUSES = [
  'PAID',
  'ACTIVE_IN_LOT',
  'OVERSTAY',
  'COMPLETED',
] as const;

export type BookingClock = () => number;
