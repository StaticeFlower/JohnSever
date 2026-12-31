import { Injectable } from '@nestjs/common';
import type { UserId } from '../../common/types/branded.js';
import type { ThaiProvince } from './thai-provinces.js';
import type {
  CreateVehicleStoreInput,
  UpdateVehicleStorePatch,
  VehicleRecord,
  VehicleStore,
} from './vehicle.store.js';
import type { VehicleId } from './vehicles.types.js';

function cloneRecord(record: VehicleRecord): VehicleRecord {
  return {
    ...record,
    lastUsedAt: record.lastUsedAt ? new Date(record.lastUsedAt.getTime()) : null,
    createdAt: new Date(record.createdAt.getTime()),
    updatedAt: new Date(record.updatedAt.getTime()),
  };
}

function compareVehicles(a: VehicleRecord, b: VehicleRecord): number {
  if (a.isDefault !== b.isDefault) {
    return a.isDefault ? -1 : 1;
  }
  const timeDiff = a.createdAt.getTime() - b.createdAt.getTime();
  if (timeDiff !== 0) {
    return timeDiff;
  }
  return a.id.localeCompare(b.id);
}

@Injectable()
export class InMemoryVehicleStore implements VehicleStore {
  private readonly vehiclesById = new Map<VehicleId, VehicleRecord>();

  async listByUserId(userId: UserId): Promise<VehicleRecord[]> {
    const owned: VehicleRecord[] = [];
    for (const vehicle of this.vehiclesById.values()) {
      if (vehicle.userId === userId) {
        owned.push(cloneRecord(vehicle));
      }
    }
    owned.sort(compareVehicles);
    return owned;
  }

  async findById(vehicleId: VehicleId): Promise<VehicleRecord | null> {
    const record = this.vehiclesById.get(vehicleId);
    return record ? cloneRecord(record) : null;
  }

  async findByIdForUser(
    userId: UserId,
    vehicleId: VehicleId,
  ): Promise<VehicleRecord | null> {
    const record = this.vehiclesById.get(vehicleId);
    if (!record || record.userId !== userId) {
      return null;
    }
    return cloneRecord(record);
  }

  async countByUserId(userId: UserId): Promise<number> {
    let count = 0;
    for (const vehicle of this.vehiclesById.values()) {
      if (vehicle.userId === userId) {
        count += 1;
      }
    }
    return count;
  }

  async findByUserAndPlate(
    userId: UserId,
    plateCompact: string,
    province: ThaiProvince,
  ): Promise<VehicleRecord | null> {
    for (const vehicle of this.vehiclesById.values()) {
      if (
        vehicle.userId === userId &&
        vehicle.plateCompact === plateCompact &&
        vehicle.province === province
      ) {
        return cloneRecord(vehicle);
      }
    }
    return null;
  }

  async createAtomic(input: CreateVehicleStoreInput): Promise<VehicleRecord> {
    const nowTime = input.now.getTime();
    if (input.isDefault) {
      for (const [id, existing] of this.vehiclesById.entries()) {
        if (existing.userId === input.userId && existing.isDefault) {
          this.vehiclesById.set(id, {
            ...existing,
            isDefault: false,
            updatedAt: new Date(nowTime),
          });
        }
      }
    }

    const created: VehicleRecord = {
      id: input.id,
      userId: input.userId,
      plateNumber: input.plateNumber,
      plateCompact: input.plateCompact,
      province: input.province,
      vehicleType: input.vehicleType,
      modelColor: input.modelColor,
      isDefault: input.isDefault,
      lprVerified: false,
      lastUsedLotName: null,
      lastUsedAt: null,
      createdAt: new Date(nowTime),
      updatedAt: new Date(nowTime),
    };

    this.vehiclesById.set(created.id, created);
    return cloneRecord(created);
  }

  async updateAtomic(
    userId: UserId,
    vehicleId: VehicleId,
    patch: UpdateVehicleStorePatch,
    now: Date,
  ): Promise<VehicleRecord | null> {
    const existing = this.vehiclesById.get(vehicleId);
    if (!existing || existing.userId !== userId) {
      return null;
    }

    const nowTime = now.getTime();
    if (patch.promoteToDefault) {
      for (const [id, other] of this.vehiclesById.entries()) {
        if (other.userId === userId && id !== vehicleId && other.isDefault) {
          this.vehiclesById.set(id, {
            ...other,
            isDefault: false,
            updatedAt: new Date(nowTime),
          });
        }
      }
    }

    const updated: VehicleRecord = {
      ...existing,
      plateNumber: patch.plateNumber ?? existing.plateNumber,
      plateCompact: patch.plateCompact ?? existing.plateCompact,
      province: patch.province ?? existing.province,
      vehicleType: patch.vehicleType ?? existing.vehicleType,
      modelColor:
        patch.modelColor !== undefined ? patch.modelColor : existing.modelColor,
      isDefault: patch.promoteToDefault ? true : existing.isDefault,
      updatedAt: new Date(nowTime),
    };

    this.vehiclesById.set(vehicleId, updated);
    return cloneRecord(updated);
  }

  async deleteAndPromoteDefaultAtomic(
    userId: UserId,
    vehicleId: VehicleId,
    now: Date,
  ): Promise<boolean> {
    const existing = this.vehiclesById.get(vehicleId);
    if (!existing || existing.userId !== userId) {
      return false;
    }

    this.vehiclesById.delete(vehicleId);

    if (existing.isDefault) {
      const remaining: VehicleRecord[] = [];
      for (const candidate of this.vehiclesById.values()) {
        if (candidate.userId === userId) {
          remaining.push(candidate);
        }
      }

      if (remaining.length > 0) {
        remaining.sort((a, b) => {
          const diff = a.createdAt.getTime() - b.createdAt.getTime();
          return diff !== 0 ? diff : a.id.localeCompare(b.id);
        });
        const nextDefault = remaining[0];
        this.vehiclesById.set(nextDefault.id, {
          ...nextDefault,
          isDefault: true,
          updatedAt: new Date(now.getTime()),
        });
      }
    }

    return true;
  }

  async markVehicleUsed(
    vehicleId: VehicleId,
    lotName: string,
    verifiedByLpr: boolean,
    now: Date,
  ): Promise<VehicleRecord | null> {
    const existing = this.vehiclesById.get(vehicleId);
    if (!existing) {
      return null;
    }

    const nowTime = now.getTime();
    const updated: VehicleRecord = {
      ...existing,
      lastUsedLotName: lotName,
      lastUsedAt: new Date(nowTime),
      lprVerified: existing.lprVerified || verifiedByLpr,
      updatedAt: new Date(nowTime),
    };
    this.vehiclesById.set(vehicleId, updated);
    return cloneRecord(updated);
  }

  clear(): void {
    this.vehiclesById.clear();
  }
}
