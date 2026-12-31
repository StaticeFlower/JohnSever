import type { UserId } from '../../common/types/branded.js';

export interface UserRecord {
  id: UserId;
  phoneNumber: string;
  fullName: string | null;
  email: string | null;
  notifyPreExpirySms: boolean;
  notifyOverstaySms: boolean;
  notifyReceiptEmail: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export interface CreateUserRecordInput {
  id: UserId;
  phoneNumber: string;
  now: Date;
}

export interface UpdateUserProfilePatch {
  fullName?: string | null;
  email?: string | null;
}

export interface UpdateNotificationPrefsPatch {
  notifyPreExpirySms?: boolean;
  notifyOverstaySms?: boolean;
  notifyReceiptEmail?: boolean;
}

export interface OtpChallengeRecord {
  challengeId: string;
  phoneNumber: string;
  otpHash: string;
  refCode: string;
  attempts: number;
  expiresAt: Date;
  consumedAt: Date | null;
  invalidatedAt: Date | null;
  createdAt: Date;
}

export interface SessionRecord {
  id: string;
  userId: UserId;
  tokenHash: string;
  expiresAt: Date;
  revokedAt: Date | null;
  userAgent: string | null;
  createdAt: Date;
}

export interface IdentityStore {
  findUserById(userId: UserId): Promise<UserRecord | null>;
  findUserByPhone(phoneNumber: string): Promise<UserRecord | null>;
  createUser(input: CreateUserRecordInput): Promise<UserRecord>;
  updateUserProfile(
    userId: UserId,
    patch: UpdateUserProfilePatch,
    now: Date,
  ): Promise<UserRecord | null>;
  updateNotificationPreferences(
    userId: UserId,
    patch: UpdateNotificationPrefsPatch,
    now: Date,
  ): Promise<UserRecord | null>;

  saveOtpChallenge(challenge: OtpChallengeRecord): Promise<void>;
  findOtpChallenge(challengeId: string): Promise<OtpChallengeRecord | null>;
  updateOtpChallenge(challenge: OtpChallengeRecord): Promise<void>;

  getRecentOtpRequestTimestamps(
    phoneNumber: string,
    sinceMs: number,
  ): Promise<number[]>;
  recordOtpRequestTimestamp(
    phoneNumber: string,
    timestampMs: number,
    windowMs: number,
  ): Promise<void>;

  createSession(session: SessionRecord): Promise<void>;
  findSessionByTokenHash(tokenHash: string): Promise<SessionRecord | null>;
  touchSessionExpiry(sessionId: string, expiresAt: Date): Promise<void>;
  revokeSession(sessionId: string, revokedAt: Date): Promise<void>;
}
