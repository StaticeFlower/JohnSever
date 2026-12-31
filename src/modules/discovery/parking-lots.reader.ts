import { Inject, Injectable } from '@nestjs/common';
import {
  PARKING_LOT_STORE,
  type BookableLotInfo,
  type ParkingLotStore,
} from './discovery.types.js';
import { computeAvailabilityStatus } from './discovery.utils.js';

@Injectable()
export class ParkingLotsReader {
  constructor(
    @Inject(PARKING_LOT_STORE)
    private readonly store: ParkingLotStore,
  ) {}

  async getBookableLot(lotId: string): Promise<BookableLotInfo | null> {
    const lot = await this.store.findById(lotId);
    if (!lot) {
      return null;
    }

    return {
      id: lot.id,
      slug: lot.slug,
      name: lot.name,
      areaName: lot.areaName,
      defaultZoneLabel: lot.defaultZoneLabel,
      hourlyRate: lot.hourlyRate,
      minBookHours: lot.minBookHours,
      dayPassRate: lot.dayPassRate,
      freeBookingFee: lot.freeBookingFee,
      gracePeriodMins: lot.gracePeriodMins,
      bookingOpen: lot.bookingOpen,
      totalSlots: lot.totalSlots,
      availableSlots: lot.availableSlots,
      limitedThreshold: lot.limitedThreshold,
      availabilityStatus: computeAvailabilityStatus(
        lot.availableSlots,
        lot.limitedThreshold,
        lot.bookingOpen,
      ),
      lprEnabled: lot.lprEnabled,
      lprVendorType: lot.lprVendorType,
    };
  }
}
