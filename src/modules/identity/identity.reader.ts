import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import { ApiError } from '../../common/errors/api-error.js';
import type { UserId } from '../../common/types/branded.js';
import {
  IDENTITY_CLOCK,
  IDENTITY_STORE,
  type IdentityClock,
} from './identity.constants.js';
import type { UserContact, UserNotificationPrefs } from './identity.schemas.js';
import type {
  IdentityStore,
  UpdateNotificationPrefsPatch,
} from './identity.store.js';

@Injectable()
export class IdentityReader {
  constructor(
    @Inject(IDENTITY_STORE) private readonly store: IdentityStore,
    @Inject(IDENTITY_CLOCK) private readonly clock: IdentityClock,
  ) {}

  async getUserContact(userId: UserId): Promise<UserContact | null> {
    const user = await this.store.findUserById(userId);
    if (!user) {
      return null;
    }

    return {
      userId: user.id,
      phoneNumber: user.phoneNumber,
      fullName: user.fullName,
      email: user.email,
      notificationPrefs: {
        notifyPreExpirySms: user.notifyPreExpirySms,
        notifyOverstaySms: user.notifyOverstaySms,
        notifyReceiptEmail: user.notifyReceiptEmail,
      },
    };
  }

  async getNotificationPreferences(
    userId: UserId,
  ): Promise<UserNotificationPrefs> {
    const user = await this.store.findUserById(userId);
    if (!user) {
      throw new ApiError(
        HttpStatus.UNAUTHORIZED,
        'UNAUTHENTICATED',
        'ไม่พบบัญชีผู้ใช้ กรุณาเข้าสู่ระบบใหม่',
      );
    }

    return {
      notifyPreExpirySms: user.notifyPreExpirySms,
      notifyOverstaySms: user.notifyOverstaySms,
      notifyReceiptEmail: user.notifyReceiptEmail,
    };
  }

  async updateNotificationPreferences(
    userId: UserId,
    patch: UpdateNotificationPrefsPatch,
  ): Promise<UserNotificationPrefs> {
    const updated = await this.store.updateNotificationPreferences(
      userId,
      patch,
      new Date(this.clock()),
    );
    if (!updated) {
      throw new ApiError(
        HttpStatus.UNAUTHORIZED,
        'UNAUTHENTICATED',
        'ไม่พบบัญชีผู้ใช้ กรุณาเข้าสู่ระบบใหม่',
      );
    }

    return {
      notifyPreExpirySms: updated.notifyPreExpirySms,
      notifyOverstaySms: updated.notifyOverstaySms,
      notifyReceiptEmail: updated.notifyReceiptEmail,
    };
  }
}
