import {
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { BeforeApplicationShutdown, OnModuleDestroy } from '@nestjs/common';
import { Observable, Subject, filter, takeUntil } from 'rxjs';
import {
  PARKING_LOT_STORE,
  type AvailabilityEvent,
  type LotAvailabilityDto,
  type ParkingLotStore,
} from './discovery.types.js';
import { toLotAvailabilityDto } from './discovery.utils.js';

@Injectable()
export class SlotAvailabilityService
  implements BeforeApplicationShutdown, OnModuleDestroy
{
  private readonly updates$ = new Subject<AvailabilityEvent>();
  private readonly shutdown$ = new Subject<void>();
  private isShutDown = false;

  constructor(
    @Inject(PARKING_LOT_STORE)
    private readonly store: ParkingLotStore,
  ) {}

  beforeApplicationShutdown(): void {
    this.completeStreams();
  }

  onModuleDestroy(): void {
    this.completeStreams();
  }

  async getAvailability(lotId: string): Promise<LotAvailabilityDto> {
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
    return toLotAvailabilityDto(lot);
  }

  async reserveSlot(lotId: string): Promise<LotAvailabilityDto> {
    const result = await this.store.reserveSlot(lotId);
    if (!result.ok) {
      if (result.reason === 'NOT_FOUND') {
        throw new NotFoundException({
          error: {
            code: 'LOT_NOT_FOUND',
            message: 'ไม่พบลานจอดรถที่ต้องการ',
          },
        });
      }
      throw new ConflictException({
        error: {
          code: 'SLOT_UNAVAILABLE',
          message:
            result.reason === 'BOOKING_CLOSED'
              ? 'ลานจอดรถปิดรับการจองในขณะนี้'
              : 'ไม่มีช่องจอดว่างสำหรับการจองในขณะนี้',
        },
      });
    }

    const dto = toLotAvailabilityDto(result.lot);
    if (result.changed) {
      this.publishUpdate(dto);
    }
    return dto;
  }

  async releaseSlot(lotId: string): Promise<LotAvailabilityDto> {
    const result = await this.store.releaseSlot(lotId);
    if (!result.ok) {
      throw new NotFoundException({
        error: {
          code: 'LOT_NOT_FOUND',
          message: 'ไม่พบลานจอดรถที่ต้องการ',
        },
      });
    }

    const dto = toLotAvailabilityDto(result.lot);
    if (result.changed) {
      this.publishUpdate(dto);
    }
    return dto;
  }

  async reserveSlotInTx(
    _tx: unknown,
    lotId: string,
  ): Promise<LotAvailabilityDto> {
    return this.reserveSlot(lotId);
  }

  async releaseSlotInTx(
    _tx: unknown,
    lotId: string,
  ): Promise<LotAvailabilityDto> {
    return this.releaseSlot(lotId);
  }

  async setAvailableSlots(
    lotId: string,
    availableSlots: number,
  ): Promise<LotAvailabilityDto> {
    const result = await this.store.setAvailableSlots(lotId, availableSlots);
    if (!result.ok) {
      throw new NotFoundException({
        error: {
          code: 'LOT_NOT_FOUND',
          message: 'ไม่พบลานจอดรถที่ต้องการ',
        },
      });
    }

    const dto = toLotAvailabilityDto(result.lot);
    if (result.changed) {
      this.publishUpdate(dto);
    }
    return dto;
  }

  subscribeUpdates(lotIds?: string[]): Observable<AvailabilityEvent> {
    const filterSet = lotIds && lotIds.length > 0 ? new Set(lotIds) : null;
    return this.updates$.pipe(
      filter((event) => !filterSet || filterSet.has(event.lotId)),
      takeUntil(this.shutdown$),
    );
  }

  streamAvailability(lotIds?: string[]): Observable<AvailabilityEvent> {
    const filterSet = lotIds && lotIds.length > 0 ? new Set(lotIds) : null;

    return new Observable<AvailabilityEvent>((subscriber) => {
      if (this.isShutDown) {
        subscriber.complete();
        return;
      }

      const shutdownSub = this.shutdown$.subscribe(() => {
        subscriber.complete();
      });

      const liveSub = this.updates$
        .pipe(filter((event) => !filterSet || filterSet.has(event.lotId)))
        .subscribe({
          next: (event) => subscriber.next(event),
          error: (err) => subscriber.error(err),
          complete: () => subscriber.complete(),
        });

      const snapshotPromise = filterSet
        ? this.store.findByIds([...filterSet])
        : this.store.findAll();

      void snapshotPromise
        .then((lots) => {
          if (subscriber.closed) {
            return;
          }
          for (const lot of lots) {
            subscriber.next(toLotAvailabilityDto(lot));
          }
        })
        .catch((err: unknown) => {
          if (!subscriber.closed) {
            subscriber.error(err);
          }
        });

      return () => {
        liveSub.unsubscribe();
        shutdownSub.unsubscribe();
      };
    });
  }

  private publishUpdate(event: AvailabilityEvent): void {
    if (!this.isShutDown) {
      this.updates$.next(event);
    }
  }

  private completeStreams(): void {
    if (this.isShutDown) {
      return;
    }
    this.isShutDown = true;
    this.shutdown$.next();
    this.shutdown$.complete();
    this.updates$.complete();
  }
}
