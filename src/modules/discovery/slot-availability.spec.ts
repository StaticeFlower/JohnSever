import { ConflictException, NotFoundException } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { firstValueFrom, take, toArray } from 'rxjs';
import { SEEDED_LOT_IDS, createSeedParkingLots } from './discovery.seed.js';
import { PARKING_LOT_STORE, type AvailabilityEvent } from './discovery.types.js';
import { InMemoryParkingLotStore } from './in-memory-parking-lot.store.js';
import { SlotAvailabilityService } from './slot-availability.service.js';

describe('SlotAvailabilityService', () => {
  let service: SlotAvailabilityService;
  let store: InMemoryParkingLotStore;

  beforeEach(async () => {
    store = new InMemoryParkingLotStore();
    const moduleRef = await Test.createTestingModule({
      providers: [
        { provide: PARKING_LOT_STORE, useValue: store },
        SlotAvailabilityService,
      ],
    }).compile();

    service = moduleRef.get(SlotAvailabilityService);
  });

  afterEach(() => {
    service.onModuleDestroy();
  });

  it('returns current availability and throws 404 LOT_NOT_FOUND for unknown lot', async () => {
    const status = await service.getAvailability(
      SEEDED_LOT_IDS.TALAD_RUAMJAI_SATHORN,
    );
    expect(status).toMatchObject({
      lotId: SEEDED_LOT_IDS.TALAD_RUAMJAI_SATHORN,
      availableSlots: 4,
      totalSlots: 45,
      availabilityStatus: 'LIMITED',
    });

    await expect(service.getAvailability('unknown-id')).rejects.toThrow(
      NotFoundException,
    );
  });

  it('reserves and releases slots atomically while enforcing 0 <= availableSlots <= totalSlots', async () => {
    const lotId = SEEDED_LOT_IDS.TALAD_RUAMJAI_SATHORN;
    await service.setAvailableSlots(lotId, 1);

    const events: AvailabilityEvent[] = [];
    const sub = service.subscribeUpdates([lotId]).subscribe((e) => {
      events.push(e);
    });

    const reserved = await service.reserveSlotInTx({}, lotId);
    expect(reserved.availableSlots).toBe(0);
    expect(reserved.availabilityStatus).toBe('FULL');

    await expect(service.reserveSlotInTx({}, lotId)).rejects.toThrow(
      ConflictException,
    );

    const released = await service.releaseSlotInTx({}, lotId);
    expect(released.availableSlots).toBe(1);
    expect(released.availabilityStatus).toBe('LIMITED');

    // Cap at totalSlots and do not exceed upper bound
    await service.setAvailableSlots(lotId, 45);
    const countBeforeExtraRelease = events.length;
    const capped = await service.releaseSlot(lotId);
    expect(capped.availableSlots).toBe(45);
    expect(capped.availabilityStatus).toBe('AVAILABLE');
    expect(events.length).toBe(countBeforeExtraRelease);

    // Clamp setAvailableSlots safely
    const clampedHigh = await service.setAvailableSlots(lotId, 999);
    expect(clampedHigh.availableSlots).toBe(45);
    const clampedLow = await service.setAvailableSlots(lotId, -5);
    expect(clampedLow.availableSlots).toBe(0);
    expect(clampedLow.availabilityStatus).toBe('FULL');

    sub.unsubscribe();
  });

  it('handles 10 concurrent reservations for the final single slot with zero overbooking', async () => {
    const lotId = SEEDED_LOT_IDS.SILOM_PARK_TOWER;
    await service.setAvailableSlots(lotId, 1);

    const outcomes = await Promise.allSettled(
      Array.from({ length: 10 }, () => service.reserveSlot(lotId)),
    );

    const fulfilled = outcomes.filter((o) => o.status === 'fulfilled');
    const rejected = outcomes.filter((o) => o.status === 'rejected');

    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(9);

    const current = await service.getAvailability(lotId);
    expect(current.availableSlots).toBe(0);
    expect(current.availabilityStatus).toBe('FULL');
  });

  it('rejects reserveSlot when bookingOpen is false', async () => {
    const lots = createSeedParkingLots();
    lots[0]!.bookingOpen = false;
    store.reset(lots);

    await expect(
      service.reserveSlot(SEEDED_LOT_IDS.SILOM_PARK_TOWER),
    ).rejects.toThrow(ConflictException);
  });

  it('streams initial snapshots and filtered live updates, completing cleanly on shutdown', async () => {
    const targetId = SEEDED_LOT_IDS.TALAD_RUAMJAI_SATHORN;
    const otherId = SEEDED_LOT_IDS.SILOM_PARK_TOWER;

    const collectedPromise = firstValueFrom(
      service.streamAvailability([targetId]).pipe(take(2), toArray()),
    );

    // Allow initial snapshot to flush, then mutate both another lot and target lot
    await Promise.resolve();
    await service.reserveSlot(otherId);
    await service.reserveSlot(targetId);

    const received = await collectedPromise;
    expect(received).toHaveLength(2);
    expect(received[0]).toMatchObject({
      lotId: targetId,
      availableSlots: 4,
      availabilityStatus: 'LIMITED',
    });
    expect(received[1]).toMatchObject({
      lotId: targetId,
      availableSlots: 3,
      availabilityStatus: 'LIMITED',
    });

    // Shutdown completes active stream immediately
    let completed = false;
    service.streamAvailability([targetId]).subscribe({
      complete: () => {
        completed = true;
      },
    });
    service.beforeApplicationShutdown();
    expect(completed).toBe(true);
  });
});
