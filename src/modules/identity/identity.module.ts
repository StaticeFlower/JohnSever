import { Module } from '@nestjs/common';
import { AuthController } from './auth.controller.js';
import { SessionAuthGuard } from './guards/session-auth.guard.js';
import {
  IDENTITY_CLOCK,
  IDENTITY_STORE,
  OTP_HMAC_SECRET,
  SMS_OTP_PROVIDER,
} from './identity.constants.js';
import { IdentityReader } from './identity.reader.js';
import { IdentityService } from './identity.service.js';
import { InMemoryIdentityStore } from './in-memory-identity.store.js';
import { ConsoleMockSmsProvider } from './providers/sms-otp.provider.js';
import { UsersController } from './users.controller.js';

const DEFAULT_DEV_OTP_HMAC_SECRET =
  'john-hub-dev-otp-hmac-secret-replace-in-production';

@Module({
  controllers: [AuthController, UsersController],
  providers: [
    InMemoryIdentityStore,
    {
      provide: IDENTITY_STORE,
      useExisting: InMemoryIdentityStore,
    },
    ConsoleMockSmsProvider,
    {
      provide: SMS_OTP_PROVIDER,
      useExisting: ConsoleMockSmsProvider,
    },
    {
      provide: IDENTITY_CLOCK,
      useValue: () => Date.now(),
    },
    {
      provide: OTP_HMAC_SECRET,
      useFactory: () =>
        process.env.OTP_HMAC_SECRET ?? DEFAULT_DEV_OTP_HMAC_SECRET,
    },
    IdentityService,
    IdentityReader,
    SessionAuthGuard,
  ],
  exports: [SessionAuthGuard, IdentityReader, IdentityService],
})
export class IdentityModule {}
