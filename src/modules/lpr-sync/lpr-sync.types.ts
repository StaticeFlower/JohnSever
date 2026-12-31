export type LprSyncAction =
  | 'ADD_WHITELIST'
  | 'EXTEND_WHITELIST'
  | 'REMOVE_WHITELIST';

export type LprSyncStatus = 'QUEUED' | 'SYNCED' | 'FAILED';

export type LprGateDirection = 'ENTRY' | 'EXIT';

export type LprEventReason =
  | 'WHITELIST_OK'
  | 'OVERSTAY_UNPAID'
  | 'WALK_IN_PASS_THROUGH';

export type BackupVerifyReason =
  | 'BACKUP_VERIFIED'
  | 'BOOKING_NOT_FOUND'
  | 'WRONG_LOT'
  | 'BOOKING_ALREADY_CLOSED'
  | 'BOOKING_NOT_PAID'
  | 'OVERSTAY_UNPAID'
  | 'ALREADY_ENTERED'
  | 'NOT_IN_LOT';

export type PlateMatchType = 'EXACT' | 'FUZZY' | 'NONE';

export interface LprSyncJobRecord {
  id: string;
  bookingId: string;
  lotId: string;
  plateCompact: string;
  province: string;
  action: LprSyncAction;
  validFrom: Date;
  validUntil: Date;
  status: LprSyncStatus;
  retryCount: number;
  errorMessage: string | null;
  syncedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface WhitelistJobDto {
  id: string;
  bookingId: string;
  lotId: string;
  plateCompact: string;
  province: string;
  action: LprSyncAction;
  validFrom: string;
  validUntil: string;
  status: LprSyncStatus;
  retryCount: number;
  errorMessage: string | null;
  syncedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface LprBridgeCredentialRecord {
  id: string;
  lotId: string;
  apiKeyHash: string;
  bridgeLabel: string;
  lastSeenAt: Date | null;
  isActive: boolean;
  createdAt: Date;
}

export interface UpdateWhitelistJobResponse {
  id: string;
  status: LprSyncStatus;
  retryCount: number;
  errorMessage: string | null;
  syncedAt: string | null;
}

export interface LprCameraEventResponse {
  matchedBookingId: string | null;
  allowGateOpen: boolean;
  reason: LprEventReason;
  bookingStatus?: string;
  matchType?: PlateMatchType;
}

export interface BackupVerificationResponse {
  valid: boolean;
  bookingCode: string | null;
  plateNumber: string | null;
  allowGateOpen: boolean;
  reason: BackupVerifyReason;
}

export interface SandboxLprSyncResponse {
  syncedCount: number;
  jobs: Array<{
    id: string;
    status: LprSyncStatus;
    syncedAt: string | null;
  }>;
}

export interface LprSyncClock {
  (): number;
}

export interface CreateLprSyncJobInput {
  bookingId: string;
  lotId: string;
  plateCompact: string;
  province: string;
  action: LprSyncAction;
  validFrom: Date;
  validUntil: Date;
}

export interface LprSyncStore {
  findCredentialByLotId(lotId: string): Promise<LprBridgeCredentialRecord | null>;
  findCredentialByKeyHash(apiKeyHash: string): Promise<LprBridgeCredentialRecord | null>;
  touchBridgeLastSeen(lotId: string, seenAt: Date): Promise<void>;

  createJob(input: CreateLprSyncJobInput, now: Date): Promise<LprSyncJobRecord>;
  findJobById(jobId: string): Promise<LprSyncJobRecord | null>;
  listQueuedJobsByLot(lotId: string, limit: number): Promise<LprSyncJobRecord[]>;
  listJobsByBooking(bookingId: string): Promise<LprSyncJobRecord[]>;
  updateJobStatus(
    jobId: string,
    status: 'SYNCED' | 'FAILED',
    errorMessage: string | null,
    now: Date,
  ): Promise<LprSyncJobRecord | null>;

  getProcessedEvent(lotId: string, eventId: string): Promise<LprCameraEventResponse | null>;
  recordProcessedEvent(
    lotId: string,
    eventId: string,
    response: LprCameraEventResponse,
  ): Promise<void>;
}
