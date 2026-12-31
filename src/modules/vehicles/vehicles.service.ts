import { randomUUID } from 'node:crypto';
import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import { ApiError } from '../../common/errors/api-error.js';
import type { UserId } from '../../common/types/branded.js';
import { normalizeThaiPlate } from './plate-normalizer.js';
import type { VehicleRecord, VehicleStore } from './vehicle.store.js';
import {
  ACTIVE_BOOKING_CHECKER,
  MAX_VEHICLES_PER_USER,
  VEHICLE_STORE,
  VEHICLES_CLOCK,
  type VehiclesClock,
} from './vehicles.constants.js';
import type {
  CreateVehicleInput,
  UpdateVehicleInput,
} from './vehicles.schemas.js';
import {
  asVehicleId,
  type ActiveBookingChecker,
  type Vehicle,
  type VehicleId,
  type VehiclesListResponse,
} from './vehicles.types.js';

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
export class VehiclesService {
  constructor(
    @Inject(VEHICLE_STORE) private readonly store: VehicleStore,
    @Inject(ACTIVE_BOOKING_CHECKER)
    private readonly activeBookingChecker: ActiveBookingChecker,
    @Inject(VEHICLES_CLOCK) private readonly clock: VehiclesClock,
  ) {}

  async listVehicles(userId: UserId): Promise<VehiclesListResponse> {
    const records = await this.store.listByUserId(userId);
    return {
      data: records.map(toVehicleDto),
      maxVehicles: MAX_VEHICLES_PER_USER,
    };
  }

  async createVehicle(
    userId: UserId,
    input: CreateVehicleInput,
  ): Promise<Vehicle> {
    const normalized = normalizeThaiPlate(input.plateNumber);
    if (!normalized) {
      throw new ApiError(
        HttpStatus.UNPROCESSABLE_ENTITY,
        'VALIDATION_ERROR',
        'รูปแบบป้ายทะเบียนไม่ถูกต้อง (ตัวอย่างที่ถูกต้อง: กข 4829 หรือ 1กก 2345)',
      );
    }

    const currentCount = await this.store.countByUserId(userId);
    if (currentCount >= MAX_VEHICLES_PER_USER) {
      throw new ApiError(
        HttpStatus.UNPROCESSABLE_ENTITY,
        'VEHICLE_LIMIT_REACHED',
        `บันทึกป้ายทะเบียนรถได้สูงสุด ${MAX_VEHICLES_PER_USER} คันต่อบัญชี กรุณาลบคันเดิมก่อนเพิ่มใหม่`,
        { maxVehicles: MAX_VEHICLES_PER_USER },
      );
    }

    const existingDuplicate = await this.store.findByUserAndPlate(
      userId,
      normalized.compact,
      input.province,
    );
    if (existingDuplicate) {
      throw new ApiError(
        HttpStatus.CONFLICT,
        'VEHICLE_DUPLICATE',
        `ป้ายทะเบียน ${normalized.display} ${input.province} มีอยู่ในบัญชีของคุณแล้ว`,
      );
    }

    const isDefault = currentCount === 0 ? true : Boolean(input.isDefault);
    const created = await this.store.createAtomic({
      id: asVehicleId(randomUUID()),
      userId,
      plateNumber: normalized.display,
      plateCompact: normalized.compact,
      province: input.province,
      vehicleType: input.vehicleType,
      modelColor: input.modelColor,
      isDefault,
      now: new Date(this.clock()),
    });

    return toVehicleDto(created);
  }

  async updateVehicle(
    userId: UserId,
    vehicleId: VehicleId,
    input: UpdateVehicleInput,
  ): Promise<Vehicle> {
    const existing = await this.store.findByIdForUser(userId, vehicleId);
    if (!existing) {
      throw new ApiError(
        HttpStatus.NOT_FOUND,
        'VEHICLE_NOT_FOUND',
        'ไม่พบข้อมูลรถยนต์ที่ระบุ',
      );
    }

    let nextPlateNumber = existing.plateNumber;
    let nextPlateCompact = existing.plateCompact;
    if (input.plateNumber !== undefined) {
      const normalized = normalizeThaiPlate(input.plateNumber);
      if (!normalized) {
        throw new ApiError(
          HttpStatus.UNPROCESSABLE_ENTITY,
          'VALIDATION_ERROR',
          'รูปแบบป้ายทะเบียนไม่ถูกต้อง (ตัวอย่างที่ถูกต้อง: กข 4829 หรือ 1กก 2345)',
        );
      }
      nextPlateNumber = normalized.display;
      nextPlateCompact = normalized.compact;
    }

    const nextProvince = input.province ?? existing.province;
    if (
      nextPlateCompact !== existing.plateCompact ||
      nextProvince !== existing.province
    ) {
      const duplicate = await this.store.findByUserAndPlate(
        userId,
        nextPlateCompact,
        nextProvince,
      );
      if (duplicate && duplicate.id !== existing.id) {
        throw new ApiError(
          HttpStatus.CONFLICT,
          'VEHICLE_DUPLICATE',
          `ป้ายทะเบียน ${nextPlateNumber} ${nextProvince} มีอยู่ในบัญชีของคุณแล้ว`,
        );
      }
    }

    const updated = await this.store.updateAtomic(
      userId,
      vehicleId,
      {
        plateNumber: nextPlateNumber,
        plateCompact: nextPlateCompact,
        province: nextProvince,
        vehicleType: input.vehicleType,
        modelColor: input.modelColor,
        promoteToDefault: input.isDefault === true,
      },
      new Date(this.clock()),
    );

    if (!updated) {
      throw new ApiError(
        HttpStatus.NOT_FOUND,
        'VEHICLE_NOT_FOUND',
        'ไม่พบข้อมูลรถยนต์ที่ระบุ',
      );
    }

    return toVehicleDto(updated);
  }

  async deleteVehicle(userId: UserId, vehicleId: VehicleId): Promise<void> {
    const existing = await this.store.findByIdForUser(userId, vehicleId);
    if (!existing) {
      return;
    }

    const hasActiveBooking = await this.activeBookingChecker(vehicleId, userId);
    if (hasActiveBooking) {
      throw new ApiError(
        HttpStatus.CONFLICT,
        'VEHICLE_HAS_ACTIVE_BOOKING',
        'ไม่สามารถลบรถคันนี้ได้ เนื่องจากกำลังมีการจองที่ยังไม่เสร็จสิ้น',
      );
    }

    await this.store.deleteAndPromoteDefaultAtomic(
      userId,
      vehicleId,
      new Date(this.clock()),
    );
  }
}
