import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import type {
  LotDetailQuery,
  SearchParkingLotsQuery,
} from './discovery.schemas.js';
import {
  PARKING_LOT_STORE,
  type PaginatedResponse,
  type ParkingLotDetail,
  type ParkingLotRecord,
  type ParkingLotStore,
  type ParkingLotSummary,
} from './discovery.types.js';
import {
  DEFAULT_REFERENCE_COORDS,
  toParkingLotDetail,
  toParkingLotSummary,
} from './discovery.utils.js';

function matchesSearchText(lot: ParkingLotRecord, rawQuery?: string): boolean {
  if (!rawQuery) {
    return true;
  }

  const tokens = rawQuery
    .toLowerCase()
    .split(/[\s–—-]+/)
    .map((token) => token.trim())
    .filter((token) => token.length > 0);

  if (tokens.length === 0) {
    return true;
  }

  const haystack = [
    lot.name,
    lot.areaName,
    lot.addressHint,
    lot.slug,
    lot.defaultZoneLabel,
    lot.lprTagLabel,
  ]
    .join(' ')
    .toLowerCase();

  return tokens.every((token) => haystack.includes(token));
}

@Injectable()
export class DiscoveryService {
  constructor(
    @Inject(PARKING_LOT_STORE)
    private readonly store: ParkingLotStore,
  ) {}

  async searchParkingLots(
    query: SearchParkingLotsQuery,
  ): Promise<PaginatedResponse<ParkingLotSummary>> {
    const refLat = query.lat ?? DEFAULT_REFERENCE_COORDS.lat;
    const refLng = query.lng ?? DEFAULT_REFERENCE_COORDS.lng;
    const maxDistanceMeters = query.radiusKm * 1000;

    const allLots = await this.store.findAll();

    const filtered: ParkingLotSummary[] = [];
    for (const lot of allLots) {
      if (!matchesSearchText(lot, query.q)) {
        continue;
      }
      if (query.availableOnly && (!lot.bookingOpen || lot.availableSlots <= 0)) {
        continue;
      }
      if (query.lprOnly && !lot.lprEnabled) {
        continue;
      }
      if (query.freeBookingOnly && !lot.freeBookingFee) {
        continue;
      }
      if (query.nearTransit && !lot.nearTransit) {
        continue;
      }
      if (query.is24h && !lot.is24h) {
        continue;
      }

      const summary = toParkingLotSummary(lot, refLat, refLng);
      if (summary.distanceMeters > maxDistanceMeters) {
        continue;
      }

      filtered.push(summary);
    }

    filtered.sort((a, b) => {
      switch (query.sortBy) {
        case 'priceAsc':
          return (
            a.hourlyRate - b.hourlyRate ||
            a.distanceMeters - b.distanceMeters ||
            a.id.localeCompare(b.id)
          );
        case 'slotsDesc':
          return (
            b.availableSlots - a.availableSlots ||
            a.distanceMeters - b.distanceMeters ||
            a.id.localeCompare(b.id)
          );
        case 'distance':
        default:
          return (
            a.distanceMeters - b.distanceMeters ||
            a.hourlyRate - b.hourlyRate ||
            a.id.localeCompare(b.id)
          );
      }
    });

    const totalItems = filtered.length;
    const totalPages =
      totalItems === 0 ? 0 : Math.ceil(totalItems / query.pageSize);
    const startIndex = (query.page - 1) * query.pageSize;
    const data = filtered.slice(startIndex, startIndex + query.pageSize);

    return {
      data,
      pagination: {
        page: query.page,
        pageSize: query.pageSize,
        totalItems,
        totalPages,
      },
    };
  }

  async getParkingLotDetail(
    lotId: string,
    query?: LotDetailQuery,
  ): Promise<ParkingLotDetail> {
    const lot =
      (await this.store.findById(lotId)) ??
      (await this.store.findBySlug(lotId));
    if (!lot) {
      throw new NotFoundException({
        error: {
          code: 'LOT_NOT_FOUND',
          message: 'ไม่พบลานจอดรถที่ต้องการ',
        },
      });
    }

    const refLat = query?.lat ?? DEFAULT_REFERENCE_COORDS.lat;
    const refLng = query?.lng ?? DEFAULT_REFERENCE_COORDS.lng;
    return toParkingLotDetail(lot, refLat, refLng);
  }
}
