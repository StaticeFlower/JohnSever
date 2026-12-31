import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import {
  createSeedBridgeDefinitions,
  hashBridgeApiKey,
} from './lpr-sync.constants.js';
import type {
  CreateLprSyncJobInput,
  LprBridgeCredentialRecord,
  LprCameraEventResponse,
  LprSyncJobRecord,
  LprSyncStore,
} from './lpr-sync.types.js';

function cloneJob(job: LprSyncJobRecord): LprSyncJobRecord {
  return {
    ...job,
    validFrom: new Date(job.validFrom),
    validUntil: new Date(job.validUntil),
    syncedAt: job.syncedAt ? new Date(job.syncedAt) : null,
    createdAt: new Date(job.createdAt),
    updatedAt: new Date(job.updatedAt),
  };
}

function cloneCredential(
  cred: LprBridgeCredentialRecord,
): LprBridgeCredentialRecord {
  return {
    ...cred,
    lastSeenAt: cred.lastSeenAt ? new Date(cred.lastSeenAt) : null,
    createdAt: new Date(cred.createdAt),
  };
}

@Injectable()
export class InMemoryLprSyncStore implements LprSyncStore {
  private readonly credentialsByLotId = new Map<string, LprBridgeCredentialRecord>();
  private readonly jobs = new Map<string, LprSyncJobRecord>();
  private readonly processedEvents = new Map<string, LprCameraEventResponse>();

  constructor() {
    this.seedCredentials();
  }

  reset(): void {
    this.jobs.clear();
    this.processedEvents.clear();
    this.credentialsByLotId.clear();
    this.seedCredentials();
  }

  private seedCredentials(): void {
    const now = new Date();
    for (const def of createSeedBridgeDefinitions()) {
      this.credentialsByLotId.set(def.lotId, {
        id: randomUUID(),
        lotId: def.lotId,
        apiKeyHash: hashBridgeApiKey(def.rawApiKey),
        bridgeLabel: def.bridgeLabel,
        lastSeenAt: null,
        isActive: true,
        createdAt: now,
      });
    }
  }

  findCredentialByLotId(lotId: string): Promise<LprBridgeCredentialRecord | null> {
    const record = this.credentialsByLotId.get(lotId);
    return Promise.resolve(record ? cloneCredential(record) : null);
  }

  findCredentialByKeyHash(
    apiKeyHash: string,
  ): Promise<LprBridgeCredentialRecord | null> {
    for (const cred of this.credentialsByLotId.values()) {
      if (cred.apiKeyHash === apiKeyHash) {
        return Promise.resolve(cloneCredential(cred));
      }
    }
    return Promise.resolve(null);
  }

  touchBridgeLastSeen(lotId: string, seenAt: Date): Promise<void> {
    const record = this.credentialsByLotId.get(lotId);
    if (record) {
      this.credentialsByLotId.set(lotId, {
        ...record,
        lastSeenAt: new Date(seenAt),
      });
    }
    return Promise.resolve();
  }

  createJob(input: CreateLprSyncJobInput, now: Date): Promise<LprSyncJobRecord> {
    const job: LprSyncJobRecord = {
      id: randomUUID(),
      bookingId: input.bookingId,
      lotId: input.lotId,
      plateCompact: input.plateCompact,
      province: input.province,
      action: input.action,
      validFrom: new Date(input.validFrom),
      validUntil: new Date(input.validUntil),
      status: 'QUEUED',
      retryCount: 0,
      errorMessage: null,
      syncedAt: null,
      createdAt: new Date(now),
      updatedAt: new Date(now),
    };
    this.jobs.set(job.id, job);
    return Promise.resolve(cloneJob(job));
  }

  findJobById(jobId: string): Promise<LprSyncJobRecord | null> {
    const job = this.jobs.get(jobId);
    return Promise.resolve(job ? cloneJob(job) : null);
  }

  listQueuedJobsByLot(lotId: string, limit: number): Promise<LprSyncJobRecord[]> {
    const matching: LprSyncJobRecord[] = [];
    for (const job of this.jobs.values()) {
      if (job.lotId === lotId && job.status === 'QUEUED') {
        matching.push(cloneJob(job));
      }
    }
    matching.sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
    return Promise.resolve(matching.slice(0, limit));
  }

  listJobsByBooking(bookingId: string): Promise<LprSyncJobRecord[]> {
    const matching: LprSyncJobRecord[] = [];
    for (const job of this.jobs.values()) {
      if (job.bookingId === bookingId) {
        matching.push(cloneJob(job));
      }
    }
    matching.sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
    return Promise.resolve(matching);
  }

  updateJobStatus(
    jobId: string,
    status: 'SYNCED' | 'FAILED',
    errorMessage: string | null,
    now: Date,
  ): Promise<LprSyncJobRecord | null> {
    const existing = this.jobs.get(jobId);
    if (!existing) {
      return Promise.resolve(null);
    }

    const updated: LprSyncJobRecord = {
      ...existing,
      status,
      retryCount: status === 'FAILED' ? existing.retryCount + 1 : existing.retryCount,
      errorMessage: status === 'FAILED' ? errorMessage : null,
      syncedAt: status === 'SYNCED' ? new Date(now) : existing.syncedAt,
      updatedAt: new Date(now),
    };
    this.jobs.set(jobId, updated);
    return Promise.resolve(cloneJob(updated));
  }

  getProcessedEvent(
    lotId: string,
    eventId: string,
  ): Promise<LprCameraEventResponse | null> {
    const cached = this.processedEvents.get(`${lotId}:${eventId}`);
    return Promise.resolve(cached ? { ...cached } : null);
  }

  recordProcessedEvent(
    lotId: string,
    eventId: string,
    response: LprCameraEventResponse,
  ): Promise<void> {
    this.processedEvents.set(`${lotId}:${eventId}`, { ...response });
    return Promise.resolve();
  }
}
