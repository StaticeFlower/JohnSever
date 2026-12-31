import type { Brand, UserId } from '../../common/types/branded.js';
import type { ThaiProvince } from './thai-provinces.js';

export type VehicleId = Brand<string, 'VehicleId'>;

export function asVehicleId(value: string): VehicleId {
  return value as VehicleId;
}

export type VehicleType = 'SEDAN' | 'SUV' | 'EV';

export interface Vehicle {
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
  lastUsedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface VehiclesListResponse {
  data: Vehicle[];
  maxVehicles: number;
}

export interface OwnedVehicleSummary {
  id: VehicleId;
  plateNumber: string;
  plateCompact: string;
  province: ThaiProvince;
  vehicleType: VehicleType;
}

export type ActiveBookingChecker = (
  vehicleId: VehicleId,
  userId: UserId,
) => Promise<boolean> | boolean;
