export type LprVendorType =
  | 'HIKVISION'
  | 'DAHUA'
  | 'HIP'
  | 'ZKTECO'
  | 'MOCK_SIMULATOR';

export type AvailabilityStatus = 'AVAILABLE' | 'LIMITED' | 'FULL';

export type ParkingSortBy = 'distance' | 'priceAsc' | 'slotsDesc';

export type ParkingPackageType = 'HOURS_2' | 'HOURS_3' | 'DAY_PASS';

export interface ParkingLotRecord {
  id: string;
  slug: string;
  name: string;
  areaName: string;
  addressHint: string;
  lat: number;
  lng: number;
  totalSlots: number;
  availableSlots: number;
  limitedThreshold: number;
  hourlyRate: number;
  minBookHours: number;
  dayPassRate: number | null;
  freeBookingFee: boolean;
  gracePeriodMins: number;
  defaultZoneLabel: string;
  is24h: boolean;
  nearTransit: boolean;
  lprEnabled: boolean;
  lprTagLabel: string;
  lprVendorType: LprVendorType;
  bookingOpen: boolean;
  lastHeartbeatAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface ParkingLotSummary {
  id: string;
  slug: string;
  name: string;
  areaName: string;
  addressHint: string;
  lat: number;
  lng: number;
  totalSlots: number;
  availableSlots: number;
  limitedThreshold: number;
  availabilityStatus: AvailabilityStatus;
  hourlyRate: number;
  minBookHours: number;
  minBookPrice: number;
  dayPassRate: number | null;
  freeBookingFee: boolean;
  gracePeriodMins: number;
  defaultZoneLabel: string;
  is24h: boolean;
  nearTransit: boolean;
  lprEnabled: boolean;
  lprTagLabel: string;
  lprVendorType: LprVendorType;
  bookingOpen: boolean;
  canBook: boolean;
  distanceMeters: number;
  distanceKm: number;
  lastHeartbeatAt: string | null;
  updatedAt: string;
}

export interface ParkingPackageOption {
  code: ParkingPackageType;
  packageType: ParkingPackageType;
  label: string;
  hours: number;
  durationHours: number;
  baseAmount: number;
  bookingFee: number;
  totalAmount: number;
  totalPrice: number;
  freeBookingFee: boolean;
  isDayPass: boolean;
}

export interface ParkingLotDetail extends ParkingLotSummary {
  packages: ParkingPackageOption[];
}

export interface LotAvailabilityDto {
  lotId: string;
  availableSlots: number;
  totalSlots: number;
  availabilityStatus: AvailabilityStatus;
  updatedAt: string;
}

export type AvailabilityEvent = LotAvailabilityDto;

export interface BookableLotInfo {
  id: string;
  slug: string;
  name: string;
  areaName: string;
  defaultZoneLabel: string;
  hourlyRate: number;
  minBookHours: number;
  dayPassRate: number | null;
  freeBookingFee: boolean;
  gracePeriodMins: number;
  bookingOpen: boolean;
  totalSlots: number;
  availableSlots: number;
  limitedThreshold: number;
  availabilityStatus: AvailabilityStatus;
  lprEnabled: boolean;
  lprVendorType: LprVendorType;
}

export interface PaginationMeta {
  page: number;
  pageSize: number;
  totalItems: number;
  totalPages: number;
}

export interface PaginatedResponse<T> {
  data: T[];
  pagination: PaginationMeta;
}

export type SlotMutationResult =
  | { ok: true; lot: ParkingLotRecord; changed: boolean }
  | { ok: false; reason: 'NOT_FOUND' | 'SLOT_UNAVAILABLE' | 'BOOKING_CLOSED' };

export interface ParkingLotStore {
  findAll(): Promise<ParkingLotRecord[]>;
  findById(lotId: string): Promise<ParkingLotRecord | null>;
  findBySlug(slug: string): Promise<ParkingLotRecord | null>;
  findByIds(lotIds: string[]): Promise<ParkingLotRecord[]>;
  reserveSlot(lotId: string): Promise<SlotMutationResult>;
  releaseSlot(lotId: string): Promise<SlotMutationResult>;
  setAvailableSlots(lotId: string, availableSlots: number): Promise<SlotMutationResult>;
}

export const PARKING_LOT_STORE = Symbol('PARKING_LOT_STORE');
