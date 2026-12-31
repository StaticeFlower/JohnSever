import { Inject, Injectable } from '@nestjs/common';
import type { VehicleRecord, VehicleStore } from './vehicle.store.js';
import {
  VEHICLE_STORE,
  VEHICLES_CLOCK,
  type VehiclesClock,
} from './vehicles.constants.js';
import type { Vehicle, VehicleId } from './vehicles.types.js';

function toVehicleDto(record: VehicleRecord): Vehicle {
  return {
    id: record.id,
    userId: record.userId,
    plateNumber: record.plateNumber,
    plateCompact: record.plateCompact,
    province: record.province,
    vehicleType: record.vehicleType,
    modelColor: record.modelColor,
    isDefault: record.isDefault,
    lprVerified: record.lprVerified,
    lastUsedLotName: record.lastUsedLotName,
    lastUsedAt: record.lastUsedAt ? record.lastUsedAt.toISOString() : null,
    createdAt: record.createdAt.toISOString(),
    updatedAt: record.updatedAt.toISOString(),
  };
}

@Injectable()
export class VehiclesWriter {
  constructor(
    @Inject(VEHICLE_STORE) private readonly store: VehicleStore,
    @Inject(VEHICLES_CLOCK) private readonly clock: VehiclesClock,
  ) {}

  async markVehicleUsed(
    vehicleId: VehicleId,
    lotName: string,
    verifiedByLpr: boolean,
  ): Promise<Vehicle | null> {
    const updated = await this.store.markVehicleUsed(
      vehicleId,
      lotName,
      verifiedByLpr,
      new Date(this.clock()),
    );
    return updated ? toVehicleDto(updated) : null;
  }
}
