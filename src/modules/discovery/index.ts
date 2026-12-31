export { DiscoveryModule } from './discovery.module.js';
export {
  AvailabilityStreamQuerySchema,
  LotDetailQuerySchema,
  SearchParkingLotsQuerySchema,
} from './discovery.schemas.js';
export type {
  AvailabilityStreamQuery,
  LotDetailQuery,
  SearchParkingLotsQuery,
  SearchParkingLotsQueryInput,
} from './discovery.schemas.js';
export { SEEDED_LOT_IDS, createSeedParkingLots } from './discovery.seed.js';
export { DiscoveryService } from './discovery.service.js';
export { PARKING_LOT_STORE } from './discovery.types.js';
export type {
  AvailabilityEvent,
  AvailabilityStatus,
  BookableLotInfo,
  LotAvailabilityDto,
  LprVendorType,
  PaginatedResponse,
  PaginationMeta,
  ParkingLotDetail,
  ParkingLotRecord,
  ParkingLotStore,
  ParkingLotSummary,
  ParkingPackageOption,
  ParkingPackageType,
  ParkingSortBy,
  SlotMutationResult,
} from './discovery.types.js';
export {
  DEFAULT_REFERENCE_COORDS,
  buildParkingPackages,
  calculateHaversineDistanceMeters,
  calculateMinBookPrice,
  computeAvailabilityStatus,
  toLotAvailabilityDto,
  toParkingLotDetail,
  toParkingLotSummary,
} from './discovery.utils.js';
export { InMemoryParkingLotStore } from './in-memory-parking-lot.store.js';
export { ParkingLotsController } from './parking-lots.controller.js';
export { ParkingLotsReader } from './parking-lots.reader.js';
export { SlotAvailabilityService } from './slot-availability.service.js';
