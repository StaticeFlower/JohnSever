import type { UserId } from '../../common/types/branded.js';
import type { ThaiProvince } from './thai-provinces.js';
import type { VehicleId, VehicleType } from './vehicles.types.js';

export interface VehicleRecord {
  id: VehicleId;
  userId: UserId;
  plateNumber: string;
  plateCompact: string;
  province: ThaiProvince;
  vehicleType: VehicleType;
  modelColor: string | null;
  isDefault: boolean;
  lprVerified: boolean;
  lastUsedLotName: string | null;
  lastUsedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface CreateVehicleStoreInput {
  id: VehicleId;
  userId: UserId;
  plateNumber: string;
  plateCompact: string;
  province: ThaiProvince;
  vehicleType: VehicleType;
  modelColor: string | null;
  isDefault: boolean;
  now: Date;
}

export interface UpdateVehicleStorePatch {
  plateNumber?: string;
  plateCompact?: string;
  province?: ThaiProvince;
  vehicleType?: VehicleType;
  modelColor?: string | null;
  promoteToDefault?: boolean;
}

export interface VehicleStore {
  listByUserId(userId: UserId): Promise<VehicleRecord[]>;
  findById(vehicleId: VehicleId): Promise<VehicleRecord | null>;
  findByIdForUser(
    userId: UserId,
    vehicleId: VehicleId,
  ): Promise<VehicleRecord | null>;
  countByUserId(userId: UserId): Promise<number>;
  findByUserAndPlate(
    userId: UserId,
    plateCompact: string,
    province: ThaiProvince,
  ): Promise<VehicleRecord | null>;
  createAtomic(input: CreateVehicleStoreInput): Promise<VehicleRecord>;
  updateAtomic(
    userId: UserId,
    vehicleId: VehicleId,
    patch: UpdateVehicleStorePatch,
    now: Date,
  ): Promise<VehicleRecord | null>;
  deleteAndPromoteDefaultAtomic(
    userId: UserId,
    vehicleId: VehicleId,
    now: Date,
  ): Promise<boolean>;
  markVehicleUsed(
    vehicleId: VehicleId,
    lotName: string,
    verifiedByLpr: boolean,
    now: Date,
  ): Promise<VehicleRecord | null>;
}
