import { Inject, Injectable } from '@nestjs/common';
import type { UserId } from '../../common/types/branded.js';
import type { VehicleStore } from './vehicle.store.js';
import { VEHICLE_STORE } from './vehicles.constants.js';
import type { OwnedVehicleSummary, VehicleId } from './vehicles.types.js';

@Injectable()
export class VehiclesReader {
  constructor(
    @Inject(VEHICLE_STORE) private readonly store: VehicleStore,
  ) {}

  async getOwnedVehicle(
    userId: UserId,
    vehicleId: VehicleId,
  ): Promise<OwnedVehicleSummary | null> {
    const record = await this.store.findByIdForUser(userId, vehicleId);
    if (!record) {
      return null;
    }

    return {
      id: record.id,
      plateNumber: record.plateNumber,
      plateCompact: record.plateCompact,
      province: record.province,
      vehicleType: record.vehicleType,
    };
  }
}
