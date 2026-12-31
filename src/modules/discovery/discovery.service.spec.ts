import { NotFoundException } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { SearchParkingLotsQuerySchema } from './discovery.schemas.js';
import { SEEDED_LOT_IDS, createSeedParkingLots } from './discovery.seed.js';
import { DiscoveryService } from './discovery.service.js';
import { PARKING_LOT_STORE } from './discovery.types.js';
import {
  buildParkingPackages,
  calculateHaversineDistanceMeters,
  calculateMinBookPrice,
  computeAvailabilityStatus,
} from './discovery.utils.js';
import { InMemoryParkingLotStore } from './in-memory-parking-lot.store.js';
import { ParkingLotsReader } from './parking-lots.reader.js';

describe('discovery.utils & schemas', () => {
  it('computes availabilityStatus across AVAILABLE, LIMITED, FULL, and closed booking', () => {
    expect(computeAvailabilityStatus(18, 5, true)).toBe('AVAILABLE');
    expect(computeAvailabilityStatus(6, 5, true)).toBe('AVAILABLE');
    expect(computeAvailabilityStatus(5, 5, true)).toBe('LIMITED');
    expect(computeAvailabilityStatus(1, 5, true)).toBe('LIMITED');
    expect(computeAvailabilityStatus(0, 5, true)).toBe('FULL');
    expect(computeAvailabilityStatus(25, 5, false)).toBe('FULL');
  });

  it('calculates minBookPrice and packages accurately', () => {
    expect(calculateMinBookPrice(30, 2)).toBe(60);
    expect(calculateMinBookPrice(20, 2)).toBe(40);

    const freePackages = buildParkingPackages({
      hourlyRate: 30,
      minBookHours: 2,
      dayPassRate: 150,
      freeBookingFee: true,
      is24h: false,
    });
    expect(freePackages).toEqual([
      {
        code: 'HOURS_2',
        packageType: 'HOURS_2',
        label: '2 ชม.',
        hours: 2,
        durationHours: 2,
        baseAmount: 60,
        bookingFee: 0,
        totalAmount: 60,
        totalPrice: 60,
        freeBookingFee: true,
        isDayPass: false,
      },
      {
        code: 'HOURS_3',
        packageType: 'HOURS_3',
        label: '3 ชม.',
        hours: 3,
        durationHours: 3,
        baseAmount: 90,
        bookingFee: 0,
        totalAmount: 90,
        totalPrice: 90,
        freeBookingFee: true,
        isDayPass: false,
      },
      {
        code: 'DAY_PASS',
        packageType: 'DAY_PASS',
        label: 'เหมาวัน',
        hours: 12,
        durationHours: 12,
        baseAmount: 150,
        bookingFee: 0,
        totalAmount: 150,
        totalPrice: 150,
        freeBookingFee: true,
        isDayPass: true,
      },
    ]);

    const noDayPassPackages = buildParkingPackages({
      hourlyRate: 25,
      minBookHours: 2,
      dayPassRate: null,
      freeBookingFee: false,
      is24h: false,
    });
    expect(noDayPassPackages).toHaveLength(2);
    expect(noDayPassPackages[0]).toMatchObject({
      packageType: 'HOURS_2',
      baseAmount: 50,
      bookingFee: 20,
      totalAmount: 70,
      freeBookingFee: false,
    });
  });

  it('calculates Haversine distance accurately in meters', () => {
    expect(
      calculateHaversineDistanceMeters(13.7285, 100.534, 13.7285, 100.534),
    ).toBe(0);

    // BTS Sala Daeng south exit (13.7269, 100.5335) -> Silom Park Tower (13.7289, 100.5342) ~235m
    const btsToSilomPark = calculateHaversineDistanceMeters(
      13.7269,
      100.5335,
      13.7289,
      100.5342,
    );
    expect(btsToSilomPark).toBeGreaterThan(200);
    expect(btsToSilomPark).toBeLessThan(260);

    // Default Silom ref (13.7285, 100.5340) -> Talad Ruamjai Sathorn (13.7252, 100.5368) ~475m
    const silomToRuamjai = calculateHaversineDistanceMeters(
      13.7285,
      100.534,
      13.7252,
      100.5368,
    );
    expect(silomToRuamjai).toBeGreaterThan(430);
    expect(silomToRuamjai).toBeLessThan(510);
  });

  it('validates SearchParkingLotsQuerySchema with strict stringbool and bounds', () => {
    const defaults = SearchParkingLotsQuerySchema.parse({});
    expect(defaults).toEqual({
      q: undefined,
      lat: undefined,
      lng: undefined,
      radiusKm: 5,
      startTime: undefined,
      endTime: undefined,
      availableOnly: false,
      lprOnly: false,
      freeBookingOnly: false,
      nearTransit: false,
      is24h: false,
      sortBy: 'distance',
      page: 1,
      pageSize: 20,
    });

    const falseStrings = SearchParkingLotsQuerySchema.parse({
      availableOnly: 'false',
      lprOnly: '0',
      nearTransit: 'true',
      is24h: '1',
      page: '2',
      pageSize: '10',
    });
    expect(falseStrings.availableOnly).toBe(false);
    expect(falseStrings.lprOnly).toBe(false);
    expect(falseStrings.nearTransit).toBe(true);
    expect(falseStrings.is24h).toBe(true);

    expect(
      SearchParkingLotsQuerySchema.safeParse({ pageSize: '51' }).success,
    ).toBe(false);
    expect(
      SearchParkingLotsQuerySchema.safeParse({ lat: '13.7285' }).success,
    ).toBe(false);
    expect(
      SearchParkingLotsQuerySchema.safeParse({ availableOnly: 'maybe' })
        .success,
    ).toBe(false);
    expect(
      SearchParkingLotsQuerySchema.safeParse({ radiusKm: '0.1' }).success,
    ).toBe(false);
  });
});

describe('DiscoveryService & ParkingLotsReader', () => {
  let service: DiscoveryService;
  let reader: ParkingLotsReader;
  let store: InMemoryParkingLotStore;

  beforeEach(async () => {
    store = new InMemoryParkingLotStore();
    const moduleRef = await Test.createTestingModule({
      providers: [
        { provide: PARKING_LOT_STORE, useValue: store },
        DiscoveryService,
        ParkingLotsReader,
      ],
    }).compile();

    service = moduleRef.get(DiscoveryService);
    reader = moduleRef.get(ParkingLotsReader);
  });

  it('returns seeded lots sorted by distance from default Silom coordinates', async () => {
    const query = SearchParkingLotsQuerySchema.parse({});
    const result = await service.searchParkingLots(query);

    expect(result.pagination).toEqual({
      page: 1,
      pageSize: 20,
      totalItems: 8,
      totalPages: 1,
    });
    expect(result.data[0]?.id).toBe(SEEDED_LOT_IDS.SILOM_PARK_TOWER);
    expect(result.data[0]?.availabilityStatus).toBe('AVAILABLE');
    expect(result.data[0]?.minBookPrice).toBe(60);

    for (let i = 1; i < result.data.length; i += 1) {
      expect(result.data[i]!.distanceMeters).toBeGreaterThanOrEqual(
        result.data[i - 1]!.distanceMeters,
      );
    }
  });

  it('filters by availableOnly, lprOnly, freeBookingOnly, nearTransit, is24h, and radiusKm', async () => {
    const availableOnly = await service.searchParkingLots(
      SearchParkingLotsQuerySchema.parse({ availableOnly: true }),
    );
    expect(
      availableOnly.data.every((lot) => lot.availabilityStatus !== 'FULL'),
    ).toBe(true);
    expect(availableOnly.pagination.totalItems).toBe(7);

    const lprOnly = await service.searchParkingLots(
      SearchParkingLotsQuerySchema.parse({ lprOnly: true }),
    );
    expect(lprOnly.data.every((lot) => lot.lprEnabled)).toBe(true);
    expect(lprOnly.pagination.totalItems).toBe(7);

    const freeOnly = await service.searchParkingLots(
      SearchParkingLotsQuerySchema.parse({ freeBookingOnly: true }),
    );
    expect(freeOnly.data.every((lot) => lot.freeBookingFee)).toBe(true);
    expect(freeOnly.pagination.totalItems).toBe(7);

    const transitOnly = await service.searchParkingLots(
      SearchParkingLotsQuerySchema.parse({ nearTransit: true }),
    );
    expect(transitOnly.data.every((lot) => lot.nearTransit)).toBe(true);
    expect(transitOnly.pagination.totalItems).toBe(6);

    const open24h = await service.searchParkingLots(
      SearchParkingLotsQuerySchema.parse({ is24h: true }),
    );
    expect(open24h.data.every((lot) => lot.is24h)).toBe(true);
    expect(open24h.pagination.totalItems).toBe(4);

    const tightRadius = await service.searchParkingLots(
      SearchParkingLotsQuerySchema.parse({ radiusKm: 0.5 }),
    );
    expect(tightRadius.data.length).toBeGreaterThan(0);
    expect(tightRadius.data.every((lot) => lot.distanceMeters <= 500)).toBe(
      true,
    );
  });

  it('matches Thai search query tokens and handles unmatched queries cleanly', async () => {
    const silomSathorn = await service.searchParkingLots(
      SearchParkingLotsQuerySchema.parse({ q: 'สีลม – สาทร' }),
    );
    expect(silomSathorn.pagination.totalItems).toBe(6);

    const market = await service.searchParkingLots(
      SearchParkingLotsQuerySchema.parse({ q: 'ตลาดร่วมใจ' }),
    );
    expect(market.data).toHaveLength(1);
    expect(market.data[0]?.id).toBe(SEEDED_LOT_IDS.TALAD_RUAMJAI_SATHORN);

    const empty = await service.searchParkingLots(
      SearchParkingLotsQuerySchema.parse({ q: 'ไม่พบย่านนี้แน่นอน' }),
    );
    expect(empty.data).toEqual([]);
    expect(empty.pagination).toEqual({
      page: 1,
      pageSize: 20,
      totalItems: 0,
      totalPages: 0,
    });
  });

  it('sorts by priceAsc and slotsDesc and paginates deterministically', async () => {
    const byPrice = await service.searchParkingLots(
      SearchParkingLotsQuerySchema.parse({ sortBy: 'priceAsc' }),
    );
    expect(byPrice.data[0]?.id).toBe(SEEDED_LOT_IDS.TALAD_RUAMJAI_SATHORN);
    expect(byPrice.data[0]?.hourlyRate).toBe(20);
    for (let i = 1; i < byPrice.data.length; i += 1) {
      expect(byPrice.data[i]!.hourlyRate).toBeGreaterThanOrEqual(
        byPrice.data[i - 1]!.hourlyRate,
      );
    }

    const bySlots = await service.searchParkingLots(
      SearchParkingLotsQuerySchema.parse({ sortBy: 'slotsDesc' }),
    );
    expect(bySlots.data[0]?.availableSlots).toBe(58);
    expect(bySlots.data.at(-1)?.availableSlots).toBe(0);

    const page2 = await service.searchParkingLots(
      SearchParkingLotsQuerySchema.parse({ page: 2, pageSize: 3 }),
    );
    expect(page2.data).toHaveLength(3);
    expect(page2.pagination).toEqual({
      page: 2,
      pageSize: 3,
      totalItems: 8,
      totalPages: 3,
    });
  });

  it('returns ParkingLotDetail with packages and throws 404 LOT_NOT_FOUND when missing', async () => {
    const detail = await service.getParkingLotDetail(
      SEEDED_LOT_IDS.SILOM_PARK_TOWER,
    );
    expect(detail.name).toBe('อาคารสีลม พาร์ค ทาวเวอร์ (เกรด B)');
    expect(detail.defaultZoneLabel).toBe('โซน B ชั้น 2');
    expect(detail.packages.map((p) => p.packageType)).toEqual([
      'HOURS_2',
      'HOURS_3',
      'DAY_PASS',
    ]);
    expect(detail.canBook).toBe(true);

    const bySlug = await service.getParkingLotDetail('silom-complex-park');
    expect(bySlug.availabilityStatus).toBe('FULL');
    expect(bySlug.canBook).toBe(false);

    await expect(
      service.getParkingLotDetail('missing-lot-id'),
    ).rejects.toThrow(NotFoundException);

    try {
      await service.getParkingLotDetail('missing-lot-id');
    } catch (error) {
      expect(error).toBeInstanceOf(NotFoundException);
      expect((error as NotFoundException).getResponse()).toMatchObject({
        error: {
          code: 'LOT_NOT_FOUND',
        },
      });
    }
  });

  it('exposes ParkingLotsReader.getBookableLot for downstream modules', async () => {
    const bookable = await reader.getBookableLot(
      SEEDED_LOT_IDS.SILOM_PARK_TOWER,
    );
    expect(bookable).toMatchObject({
      id: SEEDED_LOT_IDS.SILOM_PARK_TOWER,
      hourlyRate: 30,
      minBookHours: 2,
      dayPassRate: 150,
      gracePeriodMins: 20,
      bookingOpen: true,
      availableSlots: 18,
      availabilityStatus: 'AVAILABLE',
    });

    const missing = await reader.getBookableLot('does-not-exist');
    expect(missing).toBeNull();

    // Respects bookingOpen = false as FULL
    const lots = createSeedParkingLots();
    lots[0]!.bookingOpen = false;
    store.reset(lots);
    const closedLot = await reader.getBookableLot(
      SEEDED_LOT_IDS.SILOM_PARK_TOWER,
    );
    expect(closedLot?.bookingOpen).toBe(false);
    expect(closedLot?.availabilityStatus).toBe('FULL');
  });
});
