import { Injectable } from '@nestjs/common';
import type { UserId } from '../../common/types/branded.js';
import type {
  CreateUserRecordInput,
  IdentityStore,
  OtpChallengeRecord,
  SessionRecord,
  UpdateNotificationPrefsPatch,
  UpdateUserProfilePatch,
  UserRecord,
} from './identity.store.js';

@Injectable()
export class InMemoryIdentityStore implements IdentityStore {
  private readonly usersById = new Map<UserId, UserRecord>();
  private readonly userIdByPhone = new Map<string, UserId>();
  private readonly challenges = new Map<string, OtpChallengeRecord>();
  private readonly otpTimestampsByPhone = new Map<string, number[]>();
  private readonly sessionsById = new Map<string, SessionRecord>();
  private readonly sessionIdByTokenHash = new Map<string, string>();

  async findUserById(userId: UserId): Promise<UserRecord | null> {
    const user = this.usersById.get(userId);
    return user ? { ...user } : null;
  }

  async findUserByPhone(phoneNumber: string): Promise<UserRecord | null> {
    const userId = this.userIdByPhone.get(phoneNumber);
    if (!userId) {
      return null;
    }
    return this.findUserById(userId);
  }

  async createUser(input: CreateUserRecordInput): Promise<UserRecord> {
    const record: UserRecord = {
      id: input.id,
      phoneNumber: input.phoneNumber,
      fullName: null,
      email: null,
      notifyPreExpirySms: true,
      notifyOverstaySms: true,
      notifyReceiptEmail: true,
      createdAt: new Date(input.now.getTime()),
      updatedAt: new Date(input.now.getTime()),
    };
    this.usersById.set(record.id, record);
    this.userIdByPhone.set(record.phoneNumber, record.id);
    return { ...record };
  }

  async updateUserProfile(
    userId: UserId,
    patch: UpdateUserProfilePatch,
    now: Date,
  ): Promise<UserRecord | null> {
    const existing = this.usersById.get(userId);
    if (!existing) {
      return null;
    }

    const updated: UserRecord = {
      ...existing,
      fullName: patch.fullName !== undefined ? patch.fullName : existing.fullName,
      email: patch.email !== undefined ? patch.email : existing.email,
      updatedAt: new Date(now.getTime()),
    };
    this.usersById.set(userId, updated);
    return { ...updated };
  }

  async updateNotificationPreferences(
    userId: UserId,
    patch: UpdateNotificationPrefsPatch,
    now: Date,
  ): Promise<UserRecord | null> {
    const existing = this.usersById.get(userId);
    if (!existing) {
      return null;
    }

    const updated: UserRecord = {
      ...existing,
      notifyPreExpirySms:
        patch.notifyPreExpirySms !== undefined
          ? patch.notifyPreExpirySms
          : existing.notifyPreExpirySms,
      notifyOverstaySms:
        patch.notifyOverstaySms !== undefined
          ? patch.notifyOverstaySms
          : existing.notifyOverstaySms,
      notifyReceiptEmail:
        patch.notifyReceiptEmail !== undefined
          ? patch.notifyReceiptEmail
          : existing.notifyReceiptEmail,
      updatedAt: new Date(now.getTime()),
    };
    this.usersById.set(userId, updated);
    return { ...updated };
  }

  async saveOtpChallenge(challenge: OtpChallengeRecord): Promise<void> {
    this.challenges.set(challenge.challengeId, { ...challenge });
  }

  async findOtpChallenge(
    challengeId: string,
  ): Promise<OtpChallengeRecord | null> {
    const challenge = this.challenges.get(challengeId);
    return challenge ? { ...challenge } : null;
  }

  async updateOtpChallenge(challenge: OtpChallengeRecord): Promise<void> {
    this.challenges.set(challenge.challengeId, { ...challenge });
  }

  async getRecentOtpRequestTimestamps(
    phoneNumber: string,
    sinceMs: number,
  ): Promise<number[]> {
    const existing = this.otpTimestampsByPhone.get(phoneNumber) ?? [];
    const recent = existing.filter((ts) => ts > sinceMs);
    if (recent.length > 0) {
      this.otpTimestampsByPhone.set(phoneNumber, recent);
    } else {
      this.otpTimestampsByPhone.delete(phoneNumber);
    }
    return [...recent];
  }

  async recordOtpRequestTimestamp(
    phoneNumber: string,
    timestampMs: number,
    windowMs: number,
  ): Promise<void> {
    const sinceMs = timestampMs - windowMs;
    const existing = this.otpTimestampsByPhone.get(phoneNumber) ?? [];
    const recent = existing.filter((ts) => ts > sinceMs);
    recent.push(timestampMs);
    this.otpTimestampsByPhone.set(phoneNumber, recent);
  }

  async createSession(session: SessionRecord): Promise<void> {
    this.sessionsById.set(session.id, { ...session });
    this.sessionIdByTokenHash.set(session.tokenHash, session.id);
  }

  async findSessionByTokenHash(
    tokenHash: string,
  ): Promise<SessionRecord | null> {
    const sessionId = this.sessionIdByTokenHash.get(tokenHash);
    if (!sessionId) {
      return null;
    }
    const session = this.sessionsById.get(sessionId);
    return session ? { ...session } : null;
  }

  async touchSessionExpiry(sessionId: string, expiresAt: Date): Promise<void> {
    const existing = this.sessionsById.get(sessionId);
    if (!existing) {
      return;
    }
    this.sessionsById.set(sessionId, {
      ...existing,
      expiresAt: new Date(expiresAt.getTime()),
    });
  }

  async revokeSession(sessionId: string, revokedAt: Date): Promise<void> {
    const existing = this.sessionsById.get(sessionId);
    if (!existing) {
      return;
    }
    this.sessionsById.set(sessionId, {
      ...existing,
      revokedAt: new Date(revokedAt.getTime()),
    });
  }

  clear(): void {
    this.usersById.clear();
    this.userIdByPhone.clear();
    this.challenges.clear();
    this.otpTimestampsByPhone.clear();
    this.sessionsById.clear();
    this.sessionIdByTokenHash.clear();
  }
}
