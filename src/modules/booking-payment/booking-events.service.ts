import { Injectable, Logger, type OnModuleDestroy } from '@nestjs/common';
import { Observable, Subject, type Subscription, filter } from 'rxjs';
import type { BookingDomainEvent } from './booking-payment.types.js';

@Injectable()
export class BookingEventsService implements OnModuleDestroy {
  private readonly logger = new Logger(BookingEventsService.name);
  private readonly subject = new Subject<BookingDomainEvent>();

  readonly events$: Observable<BookingDomainEvent> = this.subject.asObservable();

  emit(event: BookingDomainEvent): void {
    this.subject.next(event);
  }

  on<TType extends BookingDomainEvent['type']>(
    type: TType,
    listener: (
      event: Extract<BookingDomainEvent, { type: TType }>,
    ) => void | Promise<void>,
  ): Subscription {
    return this.events$
      .pipe(
        filter(
          (event): event is Extract<BookingDomainEvent, { type: TType }> =>
            event.type === type,
        ),
      )
      .subscribe((event) => {
        try {
          const result = listener(event);
          if (result && typeof (result as Promise<void>).catch === 'function') {
            void (result as Promise<void>).catch((err: unknown) => {
              this.logger.error(
                `Async listener failed for ${type}: ${err instanceof Error ? err.message : String(err)}`,
                err instanceof Error ? err.stack : undefined,
              );
            });
          }
        } catch (err: unknown) {
          this.logger.error(
            `Listener failed for ${type}: ${err instanceof Error ? err.message : String(err)}`,
            err instanceof Error ? err.stack : undefined,
          );
        }
      });
  }

  onModuleDestroy(): void {
    this.subject.complete();
  }
}
