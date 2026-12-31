import { Module } from '@nestjs/common';
import { IdentityModule } from '../identity/identity.module.js';
import { ActiveBookingCheckerRegistry } from './active-booking-checker.registry.js';
import { InMemoryVehicleStore } from './in-memory-vehicle.store.js';
import {
  ACTIVE_BOOKING_CHECKER,
  VEHICLE_STORE,
  VEHICLES_CLOCK,
} from './vehicles.constants.js';
import { VehiclesController } from './vehicles.controller.js';
import { VehiclesReader } from './vehicles.reader.js';
import { VehiclesService } from './vehicles.service.js';
import { VehiclesWriter } from './vehicles.writer.js';
import type { ActiveBookingChecker } from './vehicles.types.js';

@Module({
  imports: [IdentityModule],
  controllers: [VehiclesController],
  providers: [
    InMemoryVehicleStore,
    {
      provide: VEHICLE_STORE,
      useExisting: InMemoryVehicleStore,
    },
    ActiveBookingCheckerRegistry,
    {
      provide: ACTIVE_BOOKING_CHECKER,
      inject: [ActiveBookingCheckerRegistry],
      useFactory:
        (registry: ActiveBookingCheckerRegistry): ActiveBookingChecker =>
        (vehicleId, userId) =>
          registry.hasActiveBooking(vehicleId, userId),
    },
    {
      provide: VEHICLES_CLOCK,
      useValue: () => Date.now(),
    },
    VehiclesService,
    VehiclesReader,
    VehiclesWriter,
  ],
  exports: [
    VehiclesReader,
    VehiclesWriter,
    VehiclesService,
    ActiveBookingCheckerRegistry,
  ],
})
export class VehiclesModule {}
