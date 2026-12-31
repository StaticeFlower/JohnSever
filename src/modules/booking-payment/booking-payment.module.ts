import { Inject, Module, type OnModuleInit } from '@nestjs/common';
import { DiscoveryModule } from '../discovery/discovery.module.js';
import { IdentityModule } from '../identity/identity.module.js';
import { ActiveBookingCheckerRegistry } from '../vehicles/active-booking-checker.registry.js';
import { VehiclesModule } from '../vehicles/vehicles.module.js';
import { BookingEventsService } from './booking-events.service.js';
import {
  BOOKING_CLOCK,
  BOOKING_HOLD_TTL_MS,
  BOOKING_HOLD_TTL_MS_TOKEN,
  BOOKING_STORE,
  IDEMPOTENCY_STORE,
  PROMPTPAY_PROVIDER,
  PROMPTPAY_WEBHOOK_SECRET,
} from './booking-payment.constants.js';
import { BookingPaymentService } from './booking-payment.service.js';
import type { BookingStore } from './booking.store.js';
import { BookingsController } from './bookings.controller.js';
import {
  IdempotencyService,
  InMemoryIdempotencyStore,
} from './idempotency.service.js';
import { InMemoryBookingStore } from './in-memory-booking.store.js';
import { PaymentsController } from './payments.controller.js';
import { PromptPayWebhookController } from './promptpay-webhook.controller.js';
import { SandboxPromptPayProvider } from './providers/promptpay.provider.js';
import { SandboxPromptPayController } from './sandbox-promptpay.controller.js';

const DEFAULT_DEV_WEBHOOK_SECRET =
  'john-hub-dev-promptpay-webhook-secret-replace-in-production';

@Module({
  imports: [IdentityModule, VehiclesModule, DiscoveryModule],
  controllers: [
    BookingsController,
    PaymentsController,
    PromptPayWebhookController,
    SandboxPromptPayController,
  ],
  providers: [
    InMemoryBookingStore,
    {
      provide: BOOKING_STORE,
      useExisting: InMemoryBookingStore,
    },
    InMemoryIdempotencyStore,
    {
      provide: IDEMPOTENCY_STORE,
      useExisting: InMemoryIdempotencyStore,
    },
    {
      provide: PROMPTPAY_WEBHOOK_SECRET,
      useFactory: () =>
        process.env.PROMPTPAY_WEBHOOK_SECRET ?? DEFAULT_DEV_WEBHOOK_SECRET,
    },
    SandboxPromptPayProvider,
    {
      provide: PROMPTPAY_PROVIDER,
      useExisting: SandboxPromptPayProvider,
    },
    {
      provide: BOOKING_CLOCK,
      useValue: () => Date.now(),
    },
    {
      provide: BOOKING_HOLD_TTL_MS_TOKEN,
      useValue: BOOKING_HOLD_TTL_MS,
    },
    BookingEventsService,
    IdempotencyService,
    BookingPaymentService,
  ],
  exports: [
    BookingPaymentService,
    BookingEventsService,
    BOOKING_STORE,
    InMemoryBookingStore,
    PROMPTPAY_PROVIDER,
  ],
})
export class BookingPaymentModule implements OnModuleInit {
  constructor(
    private readonly activeBookingRegistry: ActiveBookingCheckerRegistry,
    @Inject(BOOKING_STORE) private readonly bookingStore: BookingStore,
  ) {}

  onModuleInit(): void {
    this.activeBookingRegistry.register((vehicleId, userId) =>
      this.bookingStore.hasActiveBookingForVehicle(vehicleId, userId),
    );
  }
}
