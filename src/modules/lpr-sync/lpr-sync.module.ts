import { Module } from '@nestjs/common';
import { BookingPaymentModule } from '../booking-payment/booking-payment.module.js';
import { DiscoveryModule } from '../discovery/discovery.module.js';
import { IdentityModule } from '../identity/identity.module.js';
import { VehiclesModule } from '../vehicles/vehicles.module.js';
import { BridgeApiKeyGuard } from './guards/bridge-api-key.guard.js';
import { InMemoryLprSyncStore } from './in-memory-lpr-sync.store.js';
import { LprBridgesController } from './lpr-bridges.controller.js';
import { LprSimulatorController } from './lpr-simulator.controller.js';
import { LPR_SYNC_CLOCK, LPR_SYNC_STORE } from './lpr-sync.constants.js';
import { LprSyncService } from './lpr-sync.service.js';

@Module({
  imports: [
    IdentityModule,
    DiscoveryModule,
    VehiclesModule,
    BookingPaymentModule,
  ],
  controllers: [LprBridgesController, LprSimulatorController],
  providers: [
    InMemoryLprSyncStore,
    {
      provide: LPR_SYNC_STORE,
      useExisting: InMemoryLprSyncStore,
    },
    {
      provide: LPR_SYNC_CLOCK,
      useValue: () => Date.now(),
    },
    BridgeApiKeyGuard,
    LprSyncService,
  ],
  exports: [LprSyncService, LPR_SYNC_STORE, InMemoryLprSyncStore],
})
export class LprSyncModule {}
