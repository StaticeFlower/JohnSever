import { Injectable } from '@nestjs/common';
import { createSeedParkingLots } from './discovery.seed.js';
import type {
  ParkingLotRecord,
  ParkingLotStore,
  SlotMutationResult,
} from './discovery.types.js';

function cloneLot(lot: ParkingLotRecord): ParkingLotRecord {
  return {
    ...lot,
    lastHeartbeatAt: lot.lastHeartbeatAt ? new Date(lot.lastHeartbeatAt) : null,
    createdAt: new Date(lot.createdAt),
    updatedAt: new Date(lot.updatedAt),
  };
}

@Injectable()
export class InMemoryParkingLotStore implements ParkingLotStore {
  private readonly lots = new Map<string, ParkingLotRecord>();

  constructor() {
    this.reset(createSeedParkingLots());
  }

  static withLots(initialLots: ParkingLotRecord[]): InMemoryParkingLotStore {
    const store = new InMemoryParkingLotStore();
    store.reset(initialLots);
    return store;
  }

  reset(initialLots: ParkingLotRecord[] = createSeedParkingLots()): void {
    this.lots.clear();
    for (const lot of initialLots) {
      this.lots.set(lot.id, cloneLot(lot));
    }
  }

  findAll(): Promise<ParkingLotRecord[]> {
    return Promise.resolve(Array.from(this.lots.values(), cloneLot));
  }

  findById(lotId: string): Promise<ParkingLotRecord | null> {
    const lot = this.lots.get(lotId);
    return Promise.resolve(lot ? cloneLot(lot) : null);
  }

  findBySlug(slug: string): Promise<ParkingLotRecord | null> {
    for (const lot of this.lots.values()) {
      if (lot.slug === slug) {
        return Promise.resolve(cloneLot(lot));
      }
    }
    return Promise.resolve(null);
  }

  findByIds(lotIds: string[]): Promise<ParkingLotRecord[]> {
    const found: ParkingLotRecord[] = [];
    for (const id of lotIds) {
      const lot = this.lots.get(id);
      if (lot) {
        found.push(cloneLot(lot));
      }
    }
    return Promise.resolve(found);
  }

  reserveSlot(lotId: string): Promise<SlotMutationResult> {
    const lot = this.lots.get(lotId);
    if (!lot) {
      return Promise.resolve({ ok: false, reason: 'NOT_FOUND' });
    }
    if (!lot.bookingOpen) {
      return Promise.resolve({ ok: false, reason: 'BOOKING_CLOSED' });
    }
    if (lot.availableSlots <= 0) {
      return Promise.resolve({ ok: false, reason: 'SLOT_UNAVAILABLE' });
    }

    const now = new Date();
    const updated: ParkingLotRecord = {
      ...lot,
      availableSlots: Math.max(0, lot.availableSlots - 1),
      updatedAt: now,
      lastHeartbeatAt: lot.lprEnabled ? now : lot.lastHeartbeatAt,
    };
    this.lots.set(lotId, updated);
    return Promise.resolve({ ok: true, lot: cloneLot(updated), changed: true });
  }

  releaseSlot(lotId: string): Promise<SlotMutationResult> {
    const lot = this.lots.get(lotId);
    if (!lot) {
      return Promise.resolve({ ok: false, reason: 'NOT_FOUND' });
    }
    if (lot.availableSlots >= lot.totalSlots) {
      return Promise.resolve({
        ok: true,
        lot: cloneLot(lot),
        changed: false,
      });
    }

    const now = new Date();
    const updated: ParkingLotRecord = {
      ...lot,
      availableSlots: Math.min(lot.totalSlots, lot.availableSlots + 1),
      updatedAt: now,
      lastHeartbeatAt: lot.lprEnabled ? now : lot.lastHeartbeatAt,
    };
    this.lots.set(lotId, updated);
    return Promise.resolve({ ok: true, lot: cloneLot(updated), changed: true });
  }

  setAvailableSlots(
    lotId: string,
    availableSlots: number,
  ): Promise<SlotMutationResult> {
    const lot = this.lots.get(lotId);
    if (!lot) {
      return Promise.resolve({ ok: false, reason: 'NOT_FOUND' });
    }

    const clamped = Math.max(
      0,
      Math.min(lot.totalSlots, Math.trunc(availableSlots)),
    );
    if (clamped === lot.availableSlots) {
      return Promise.resolve({ ok: true, lot: cloneLot(lot), changed: false });
    }

    const now = new Date();
    const updated: ParkingLotRecord = {
      ...lot,
      availableSlots: clamped,
      updatedAt: now,
      lastHeartbeatAt: lot.lprEnabled ? now : lot.lastHeartbeatAt,
    };
    this.lots.set(lotId, updated);
    return Promise.resolve({ ok: true, lot: cloneLot(updated), changed: true });
  }
}
