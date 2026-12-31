import { Injectable } from '@nestjs/common';
import type { UserId } from '../../common/types/branded.js';
import type { ActiveBookingChecker, VehicleId } from './vehicles.types.js';

@Injectable()
export class ActiveBookingCheckerRegistry {
  private checker: ActiveBookingChecker = () => false;

  register(checker: ActiveBookingChecker): void {
    this.checker = checker;
  }

  hasActiveBooking(
    vehicleId: VehicleId,
    userId: UserId,
  ): Promise<boolean> | boolean {
    return this.checker(vehicleId, userId);
  }
}
