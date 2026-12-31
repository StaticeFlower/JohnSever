import { createHash } from 'node:crypto';
import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import { ApiError } from '../../common/errors/api-error.js';
import {
  BOOKING_CLOCK,
  IDEMPOTENCY_STORE,
  IDEMPOTENCY_TTL_MS,
  type BookingClock,
} from './booking-payment.constants.js';

export type IdempotencyState = 'IN_PROGRESS' | 'SUCCEEDED';

export interface IdempotencyRecord {
  key: string;
  userId: string;
  endpoint: string;
  requestHash: string;
  state: IdempotencyState;
  statusCode: number | null;
  response: unknown;
  expiresAt: Date;
  createdAt: Date;
}

export interface IdempotencyStore {
  tryClaim(record: IdempotencyRecord, nowMs: number): IdempotencyRecord | null;
  markSucceeded(key: string, statusCode: number, response: unknown): void;
  release(key: string): void;
}

@Injectable()
export class InMemoryIdempotencyStore implements IdempotencyStore {
  private readonly records = new Map<string, IdempotencyRecord>();

  tryClaim(record: IdempotencyRecord, nowMs: number): IdempotencyRecord | null {
    const existing = this.records.get(record.key);
    if (existing && existing.expiresAt.getTime() > nowMs) {
      return { ...existing };
    }
    this.records.set(record.key, { ...record });
    return null;
  }

  markSucceeded(key: string, statusCode: number, response: unknown): void {
    const existing = this.records.get(key);
    if (!existing) {
      return;
    }
    this.records.set(key, {
      ...existing,
      state: 'SUCCEEDED',
      statusCode,
      response,
    });
  }

  release(key: string): void {
    this.records.delete(key);
  }

  clear(): void {
    this.records.clear();
  }
}

function canonicalStringify(value: unknown): string {
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map((item) => canonicalStringify(item)).join(',')}]`;
  }
  const obj = value as Record<string, unknown>;
  const sortedKeys = Object.keys(obj).sort();
  const pairs = sortedKeys
    .filter((k) => obj[k] !== undefined)
    .map((k) => `${JSON.stringify(k)}:${canonicalStringify(obj[k])}`);
  return `{${pairs.join(',')}}`;
}

export function computeRequestHash(body: unknown): string {
  return createHash('sha256')
    .update(canonicalStringify(body ?? null))
    .digest('hex');
}

@Injectable()
export class IdempotencyService {
  constructor(
    @Inject(IDEMPOTENCY_STORE) private readonly store: IdempotencyStore,
    @Inject(BOOKING_CLOCK) private readonly clock: BookingClock,
  ) {}

  requireKey(rawKey: string | undefined): string {
    const key = rawKey?.trim() ?? '';
    if (key.length === 0) {
      throw new ApiError(
        HttpStatus.BAD_REQUEST,
        'IDEMPOTENCY_KEY_REQUIRED',
        'กรุณาระบุ Header Idempotency-Key สำหรับคำขอนี้',
      );
    }
    if (key.length > 128) {
      throw new ApiError(
        HttpStatus.UNPROCESSABLE_ENTITY,
        'VALIDATION_ERROR',
        'Idempotency-Key ต้องมีความยาวไม่เกิน 128 ตัวอักษร',
      );
    }
    return key;
  }

  async claimOrReplay<T>(
    rawKey: string | undefined,
    userId: string,
    endpoint: string,
    body: unknown,
    work: () => Promise<{ statusCode: number; data: T }>,
  ): Promise<{ statusCode: number; data: T; replayed: boolean }> {
    const key = this.requireKey(rawKey);
    const nowMs = this.clock();
    const requestHash = computeRequestHash(body);

    const existing = this.store.tryClaim(
      {
        key,
        userId,
        endpoint,
        requestHash,
        state: 'IN_PROGRESS',
        statusCode: null,
        response: null,
        expiresAt: new Date(nowMs + IDEMPOTENCY_TTL_MS),
        createdAt: new Date(nowMs),
      },
      nowMs,
    );

    if (existing) {
      if (
        existing.userId !== userId ||
        existing.endpoint !== endpoint ||
        existing.requestHash !== requestHash
      ) {
        throw new ApiError(
          HttpStatus.UNPROCESSABLE_ENTITY,
          'IDEMPOTENCY_KEY_REUSED',
          'Idempotency-Key เดิมถูกส่งซ้ำด้วยข้อมูลที่ไม่ตรงกับคำขอครั้งแรก',
        );
      }

      if (existing.state === 'IN_PROGRESS') {
        throw new ApiError(
          HttpStatus.CONFLICT,
          'IDEMPOTENCY_IN_FLIGHT',
          'กำลังประมวลผลรายการนี้อยู่ กรุณารอสักครู่',
        );
      }

      return {
        statusCode: existing.statusCode ?? HttpStatus.OK,
        data: existing.response as T,
        replayed: true,
      };
    }

    try {
      const result = await work();
      this.store.markSucceeded(key, result.statusCode, result.data);
      return {
        ...result,
        replayed: false,
      };
    } catch (error) {
      this.store.release(key);
      throw error;
    }
  }
}
