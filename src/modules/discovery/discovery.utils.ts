import type {
  AvailabilityStatus,
  LotAvailabilityDto,
  ParkingLotDetail,
  ParkingLotRecord,
  ParkingLotSummary,
  ParkingPackageOption,
} from './discovery.types.js';

export const DEFAULT_REFERENCE_COORDS = {
  lat: 13.7285,
  lng: 100.534,
} as const;

const EARTH_RADIUS_METERS = 6_371_000;
const STANDARD_BOOKING_FEE_THB = 20;

const toRadians = (degrees: number): number => (degrees * Math.PI) / 180;

export function calculateHaversineDistanceMeters(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number,
): number {
  const deltaLat = toRadians(lat2 - lat1);
  const deltaLng = toRadians(lng2 - lng1);
  const sinHalfLat = Math.sin(deltaLat / 2);
  const sinHalfLng = Math.sin(deltaLng / 2);

  const a =
    sinHalfLat * sinHalfLat +
    Math.cos(toRadians(lat1)) *
      Math.cos(toRadians(lat2)) *
      sinHalfLng *
      sinHalfLng;
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(Math.max(0, 1 - a)));

  return Math.round(EARTH_RADIUS_METERS * c);
}

export function computeAvailabilityStatus(
  availableSlots: number,
  limitedThreshold: number,
  bookingOpen: boolean,
): AvailabilityStatus {
  if (!bookingOpen || availableSlots <= 0) {
    return 'FULL';
  }
  if (availableSlots <= limitedThreshold) {
    return 'LIMITED';
  }
  return 'AVAILABLE';
}

export function calculateMinBookPrice(
  hourlyRate: number,
  minBookHours: number,
): number {
  return hourlyRate * minBookHours;
}

export function buildParkingPackages(
  lot: Pick<
    ParkingLotRecord,
    'hourlyRate' | 'minBookHours' | 'dayPassRate' | 'freeBookingFee' | 'is24h'
  >,
): ParkingPackageOption[] {
  const bookingFee = lot.freeBookingFee ? 0 : STANDARD_BOOKING_FEE_THB;
  const packages: ParkingPackageOption[] = [];

  if (lot.minBookHours <= 2) {
    const base2h = lot.hourlyRate * 2;
    const total2h = base2h + bookingFee;
    packages.push({
      code: 'HOURS_2',
      packageType: 'HOURS_2',
      label: '2 ชม.',
      hours: 2,
      durationHours: 2,
      baseAmount: base2h,
      bookingFee,
      totalAmount: total2h,
      totalPrice: total2h,
      freeBookingFee: lot.freeBookingFee,
      isDayPass: false,
    });
  }

  const base3h = lot.hourlyRate * 3;
  const total3h = base3h + bookingFee;
  packages.push({
    code: 'HOURS_3',
    packageType: 'HOURS_3',
    label: '3 ชม.',
    hours: 3,
    durationHours: 3,
    baseAmount: base3h,
    bookingFee,
    totalAmount: total3h,
    totalPrice: total3h,
    freeBookingFee: lot.freeBookingFee,
    isDayPass: false,
  });

  if (lot.dayPassRate !== null) {
    const dayHours = lot.is24h ? 24 : 12;
    const totalDay = lot.dayPassRate + bookingFee;
    packages.push({
      code: 'DAY_PASS',
      packageType: 'DAY_PASS',
      label: 'เหมาวัน',
      hours: dayHours,
      durationHours: dayHours,
      baseAmount: lot.dayPassRate,
      bookingFee,
      totalAmount: totalDay,
      totalPrice: totalDay,
      freeBookingFee: lot.freeBookingFee,
      isDayPass: true,
    });
  }

  return packages;
}

export function toLotAvailabilityDto(
  lot: ParkingLotRecord,
): LotAvailabilityDto {
  return {
    lotId: lot.id,
    availableSlots: lot.availableSlots,
    totalSlots: lot.totalSlots,
    availabilityStatus: computeAvailabilityStatus(
      lot.availableSlots,
      lot.limitedThreshold,
      lot.bookingOpen,
    ),
    updatedAt: lot.updatedAt.toISOString(),
  };
}

export function toParkingLotSummary(
  lot: ParkingLotRecord,
  refLat: number,
  refLng: number,
): ParkingLotSummary {
  const distanceMeters = calculateHaversineDistanceMeters(
    refLat,
    refLng,
    lot.lat,
    lot.lng,
  );
  const availabilityStatus = computeAvailabilityStatus(
    lot.availableSlots,
    lot.limitedThreshold,
    lot.bookingOpen,
  );

  return {
    id: lot.id,
    slug: lot.slug,
    name: lot.name,
    areaName: lot.areaName,
    addressHint: lot.addressHint,
    lat: lot.lat,
    lng: lot.lng,
    totalSlots: lot.totalSlots,
    availableSlots: lot.availableSlots,
    limitedThreshold: lot.limitedThreshold,
    availabilityStatus,
    hourlyRate: lot.hourlyRate,
    minBookHours: lot.minBookHours,
    minBookPrice: calculateMinBookPrice(lot.hourlyRate, lot.minBookHours),
    dayPassRate: lot.dayPassRate,
    freeBookingFee: lot.freeBookingFee,
    gracePeriodMins: lot.gracePeriodMins,
    defaultZoneLabel: lot.defaultZoneLabel,
    is24h: lot.is24h,
    nearTransit: lot.nearTransit,
    lprEnabled: lot.lprEnabled,
    lprTagLabel: lot.lprTagLabel,
    lprVendorType: lot.lprVendorType,
    bookingOpen: lot.bookingOpen,
    canBook: lot.bookingOpen && lot.availableSlots > 0,
    distanceMeters,
    distanceKm: Number((distanceMeters / 1000).toFixed(2)),
    lastHeartbeatAt: lot.lastHeartbeatAt
      ? lot.lastHeartbeatAt.toISOString()
      : null,
    updatedAt: lot.updatedAt.toISOString(),
  };
}

export function toParkingLotDetail(
  lot: ParkingLotRecord,
  refLat: number,
  refLng: number,
): ParkingLotDetail {
  return {
    ...toParkingLotSummary(lot, refLat, refLng),
    packages: buildParkingPackages(lot),
  };
}
