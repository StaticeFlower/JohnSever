import { Module } from '@nestjs/common';
import { APP_FILTER } from '@nestjs/core';
import { AppController } from './app.controller.js';
import { AppService } from './app.service.js';
import { ApiExceptionFilter } from './common/filters/api-exception.filter.js';
import { BookingPaymentModule } from './modules/booking-payment/booking-payment.module.js';
import { DiscoveryModule } from './modules/discovery/discovery.module.js';
import { IdentityModule } from './modules/identity/identity.module.js';
import { LprSyncModule } from './modules/lpr-sync/lpr-sync.module.js';
import { NotificationsHistoryModule } from './modules/notifications-history/notifications-history.module.js';
import { VehiclesModule } from './modules/vehicles/vehicles.module.js';

@Module({
  imports: [
    IdentityModule,
    DiscoveryModule,
    VehiclesModule,
    BookingPaymentModule,
    LprSyncModule,
    NotificationsHistoryModule,
  ],
  controllers: [AppController],
  providers: [
    AppService,
    {
      provide: APP_FILTER,
      useClass: ApiExceptionFilter,
    },
  ],
})
export class AppModule {}
