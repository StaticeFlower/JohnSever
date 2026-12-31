import { Inject, Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import {
  NOTIFICATIONS_CLOCK,
  PRE_EXPIRY_LEAD_MS,
  PRE_EXPIRY_TIMER_ADAPTER,
  type NotificationsClock,
} from './notifications-history.constants.js';

export interface TimerHandle {
  unref?: () => void;
}

export interface TimerAdapter {
  setTimeout(callback: () => void, delayMs: number): TimerHandle;
  clearTimeout(handle: TimerHandle): void;
}

export const defaultTimerAdapter: TimerAdapter = {
  setTimeout(callback: () => void, delayMs: number): TimerHandle {
    const handle = setTimeout(callback, delayMs);
    if (typeof handle.unref === 'function') {
      handle.unref();
    }
    return handle;
  },
  clearTimeout(handle: TimerHandle): void {
    clearTimeout(handle as ReturnType<typeof setTimeout>);
  },
};

export interface ScheduledPreExpiryEntry {
  bookingId: string;
  endTime: Date;
  triggerAt: Date;
  delayMs: number;
  handle: TimerHandle;
}

export interface SchedulePreExpiryResult {
  bookingId: string;
  endTime: Date;
  triggerAt: Date;
  delayMs: number;
  replacedExisting: boolean;
}

@Injectable()
export class ExpiryReminderScheduler implements OnModuleDestroy {
  private readonly logger = new Logger(ExpiryReminderScheduler.name);
  private readonly scheduledByBookingId = new Map<
    string,
    ScheduledPreExpiryEntry
  >();

  constructor(
    @Inject(NOTIFICATIONS_CLOCK)
    private readonly clock: NotificationsClock,
    @Inject(PRE_EXPIRY_TIMER_ADAPTER)
    private readonly timerAdapter: TimerAdapter,
  ) {}

  calculateDelayMs(endTime: Date, nowMs = this.clock()): number {
    const triggerAtMs = endTime.getTime() - PRE_EXPIRY_LEAD_MS;
    return Math.max(0, triggerAtMs - nowMs);
  }

  schedulePreExpiryReminder(
    bookingId: string,
    endTime: Date,
    onTrigger: () => Promise<void> | void,
  ): SchedulePreExpiryResult {
    const replacedExisting = this.cancelPreExpiryReminder(bookingId);

    const nowMs = this.clock();
    const triggerAtMs = endTime.getTime() - PRE_EXPIRY_LEAD_MS;
    const delayMs = Math.max(0, triggerAtMs - nowMs);
    const triggerAt = new Date(triggerAtMs);

    const handle = this.timerAdapter.setTimeout(() => {
      const current = this.scheduledByBookingId.get(bookingId);
      if (current?.handle === handle) {
        this.scheduledByBookingId.delete(bookingId);
      }

      Promise.resolve()
        .then(() => onTrigger())
        .catch((err: unknown) => {
          const message = err instanceof Error ? err.message : String(err);
          this.logger.error(
            `Failed to execute pre-expiry reminder for booking ${bookingId}: ${message}`,
          );
        });
    }, delayMs);

    this.scheduledByBookingId.set(bookingId, {
      bookingId,
      endTime: new Date(endTime.getTime()),
      triggerAt,
      delayMs,
      handle,
    });

    return {
      bookingId,
      endTime: new Date(endTime.getTime()),
      triggerAt,
      delayMs,
      replacedExisting,
    };
  }

  cancelPreExpiryReminder(bookingId: string): boolean {
    const existing = this.scheduledByBookingId.get(bookingId);
    if (!existing) {
      return false;
    }
    this.timerAdapter.clearTimeout(existing.handle);
    this.scheduledByBookingId.delete(bookingId);
    return true;
  }

  getScheduledReminder(
    bookingId: string,
  ): Omit<ScheduledPreExpiryEntry, 'handle'> | null {
    const entry = this.scheduledByBookingId.get(bookingId);
    if (!entry) {
      return null;
    }
    return {
      bookingId: entry.bookingId,
      endTime: new Date(entry.endTime.getTime()),
      triggerAt: new Date(entry.triggerAt.getTime()),
      delayMs: entry.delayMs,
    };
  }

  getActiveTimerCount(): number {
    return this.scheduledByBookingId.size;
  }

  clearAll(): void {
    for (const entry of this.scheduledByBookingId.values()) {
      this.timerAdapter.clearTimeout(entry.handle);
    }
    this.scheduledByBookingId.clear();
  }

  onModuleDestroy(): void {
    this.clearAll();
  }
}
