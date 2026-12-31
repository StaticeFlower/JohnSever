import { Injectable } from '@nestjs/common';
import type { UserId } from '../../common/types/branded.js';
import type {
  CreateNotificationLogInput,
  NotificationsHistoryStore,
  UpsertReceiptInput,
} from './notifications-history.store.js';
import type {
  NotificationChannel,
  NotificationEventType,
  NotificationLogRecord,
  ReceiptRecord,
} from './notifications-history.types.js';

function buildDedupKey(
  bookingId: string,
  channel: NotificationChannel,
  eventType: NotificationEventType,
  payloadText: string,
): string {
  return `${bookingId}\u0000${channel}\u0000${eventType}\u0000${payloadText}`;
}

function formatYearMonth(date: Date): string {
  const bangkokMs = date.getTime() + 7 * 60 * 60 * 1000;
  const shifted = new Date(bangkokMs);
  const year = shifted.getUTCFullYear();
  const month = String(shifted.getUTCMonth() + 1).padStart(2, '0');
  return `${year}${month}`;
}

@Injectable()
export class InMemoryNotificationsHistoryStore
  implements NotificationsHistoryStore
{
  private readonly logsById = new Map<string, NotificationLogRecord>();
  private readonly logIdByDedupKey = new Map<string, string>();
  private readonly receiptsByBookingId = new Map<string, ReceiptRecord>();
  private receiptSequence = 0;

  async hasNotificationLog(
    bookingId: string,
    channel: NotificationChannel,
    eventType: NotificationEventType,
    payloadText: string,
  ): Promise<boolean> {
    const key = buildDedupKey(bookingId, channel, eventType, payloadText);
    return this.logIdByDedupKey.has(key);
  }

  async saveNotificationLog(
    input: CreateNotificationLogInput,
  ): Promise<{ created: boolean; record: NotificationLogRecord }> {
    const key = buildDedupKey(
      input.bookingId,
      input.channel,
      input.eventType,
      input.payloadText,
    );
    const existingId = this.logIdByDedupKey.get(key);
    if (existingId) {
      const existing = this.logsById.get(existingId);
      if (existing) {
        return {
          created: false,
          record: this.cloneLog(existing),
        };
      }
    }

    const record: NotificationLogRecord = {
      id: input.id,
      userId: input.userId,
      bookingId: input.bookingId,
      channel: input.channel,
      eventType: input.eventType,
      recipient: input.recipient,
      payloadText: input.payloadText,
      status: input.status,
      sentAt: input.sentAt ? new Date(input.sentAt.getTime()) : null,
      createdAt: new Date(input.createdAt.getTime()),
    };

    this.logsById.set(record.id, record);
    this.logIdByDedupKey.set(key, record.id);

    return {
      created: true,
      record: this.cloneLog(record),
    };
  }

  async listNotificationLogsByUser(
    userId: UserId,
    options?: { bookingId?: string; limit?: number },
  ): Promise<NotificationLogRecord[]> {
    const filtered: NotificationLogRecord[] = [];
    for (const log of this.logsById.values()) {
      if (log.userId !== userId) {
        continue;
      }
      if (options?.bookingId && log.bookingId !== options.bookingId) {
        continue;
      }
      filtered.push(this.cloneLog(log));
    }

    filtered.sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());

    if (options?.limit !== undefined) {
      return filtered.slice(0, options.limit);
    }
    return filtered;
  }

  async listNotificationLogsByBooking(
    bookingId: string,
  ): Promise<NotificationLogRecord[]> {
    const filtered: NotificationLogRecord[] = [];
    for (const log of this.logsById.values()) {
      if (log.bookingId === bookingId) {
        filtered.push(this.cloneLog(log));
      }
    }
    filtered.sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
    return filtered;
  }

  async upsertReceipt(input: UpsertReceiptInput): Promise<ReceiptRecord> {
    const existing = this.receiptsByBookingId.get(input.bookingId);
    if (existing) {
      const updated: ReceiptRecord = {
        ...existing,
        totalAmount: input.totalAmount,
        bookingFee: input.bookingFee,
        updatedAt: new Date(input.now.getTime()),
      };
      this.receiptsByBookingId.set(input.bookingId, updated);
      return this.cloneReceipt(updated);
    }

    this.receiptSequence += 1;
    const seqStr = String(this.receiptSequence).padStart(5, '0');
    const receiptNumber = `RCP-${formatYearMonth(input.now)}-${seqStr}`;

    const created: ReceiptRecord = {
      id: input.id,
      receiptNumber,
      bookingId: input.bookingId,
      userId: input.userId,
      totalAmount: input.totalAmount,
      bookingFee: input.bookingFee,
      issuedAt: new Date(input.now.getTime()),
      updatedAt: new Date(input.now.getTime()),
    };
    this.receiptsByBookingId.set(input.bookingId, created);
    return this.cloneReceipt(created);
  }

  async findReceiptByBookingId(
    bookingId: string,
  ): Promise<ReceiptRecord | null> {
    const receipt = this.receiptsByBookingId.get(bookingId);
    return receipt ? this.cloneReceipt(receipt) : null;
  }

  async listReceiptsByUser(userId: UserId): Promise<ReceiptRecord[]> {
    const result: ReceiptRecord[] = [];
    for (const receipt of this.receiptsByBookingId.values()) {
      if (receipt.userId === userId) {
        result.push(this.cloneReceipt(receipt));
      }
    }
    result.sort((a, b) => b.issuedAt.getTime() - a.issuedAt.getTime());
    return result;
  }

  clear(): void {
    this.logsById.clear();
    this.logIdByDedupKey.clear();
    this.receiptsByBookingId.clear();
    this.receiptSequence = 0;
  }

  private cloneLog(record: NotificationLogRecord): NotificationLogRecord {
    return {
      ...record,
      sentAt: record.sentAt ? new Date(record.sentAt.getTime()) : null,
      createdAt: new Date(record.createdAt.getTime()),
    };
  }

  private cloneReceipt(record: ReceiptRecord): ReceiptRecord {
    return {
      ...record,
      issuedAt: new Date(record.issuedAt.getTime()),
      updatedAt: new Date(record.updatedAt.getTime()),
    };
  }
}
