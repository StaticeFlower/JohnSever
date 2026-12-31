import { Module } from '@nestjs/common';
import { DiscoveryService } from './discovery.service.js';
import { PARKING_LOT_STORE } from './discovery.types.js';
import { InMemoryParkingLotStore } from './in-memory-parking-lot.store.js';
import { ParkingLotsController } from './parking-lots.controller.js';
import { ParkingLotsReader } from './parking-lots.reader.js';
import { SlotAvailabilityService } from './slot-availability.service.js';

@Module({
  controllers: [ParkingLotsController],
  providers: [
    InMemoryParkingLotStore,
    {
      provide: PARKING_LOT_STORE,
      useExisting: InMemoryParkingLotStore,
    },
    DiscoveryService,
    SlotAvailabilityService,
    ParkingLotsReader,
  ],
  exports: [ParkingLotsReader, SlotAvailabilityService, DiscoveryService],
})
export class DiscoveryModule {}
