import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { AppModule } from '../../src/app.module.js';
import { configureApp } from '../../src/common/app-setup.js';
import { asUserId } from '../../src/common/types/branded.js';
import {
  IDENTITY_CLOCK,
  SESSION_COOKIE_NAME,
  SMS_OTP_PROVIDER,
} from '../../src/modules/identity/identity.constants.js';
import type {
  SendOtpPayload,
  SmsOtpProvider,
} from '../../src/modules/identity/providers/sms-otp.provider.js';
import {
  ACTIVE_BOOKING_CHECKER,
  VEHICLES_CLOCK,
} from '../../src/modules/vehicles/vehicles.constants.js';
import { VehiclesReader } from '../../src/modules/vehicles/vehicles.reader.js';
import {
  asVehicleId,
  type ActiveBookingChecker,
  type Vehicle,
} from '../../src/modules/vehicles/vehicles.types.js';
import { VehiclesWriter } from '../../src/modules/vehicles/vehicles.writer.js';

function extractCookieHeader(
  setCookieHeaders: string[] | string | undefined,
): string {
  const headers = Array.isArray(setCookieHeaders)
    ? setCookieHeaders
    : setCookieHeaders
      ? [setCookieHeaders]
      : [];
  const sessionCookie = headers.find((header) =>
    header.startsWith(`${SESSION_COOKIE_NAME}=`),
  );
  if (!sessionCookie) {
    throw new Error(`Expected Set-Cookie header for ${SESSION_COOKIE_NAME}`);
  }
  return sessionCookie.split(';')[0];
}

describe('Vehicles Module Integration (/api/v1/vehicles)', () => {
  let app: INestApplication<App>;
  let sentOtps: SendOtpPayload[];
  let nowMs: number;
  let activeBookingMock: ReturnType<typeof vi.fn<ActiveBookingChecker>>;
  let vehiclesReader: VehiclesReader;
  let vehiclesWriter: VehiclesWriter;

  async function signInAs(phoneNumber: string): Promise<{
    cookie: string;
    userId: string;
  }> {
    const otpRes = await request(app.getHttpServer())
      .post('/api/v1/auth/otp-requests')
      .send({ phoneNumber })
      .expect(201);

    const latestOtp = sentOtps[sentOtps.length - 1];
    const sessionRes = await request(app.getHttpServer())
      .post('/api/v1/auth/sessions')
      .send({
        challengeId: otpRes.body.challengeId,
        otpCode: latestOtp.otpCode,
      })
      .expect(201);

    return {
      cookie: extractCookieHeader(sessionRes.headers['set-cookie']),
      userId: sessionRes.body.user.id as string,
    };
  }

  beforeEach(async () => {
    nowMs = Date.parse('2026-06-01T10:00:00.000Z');
    sentOtps = [];
    activeBookingMock = vi.fn<ActiveBookingChecker>(() => false);

    const mockSmsProvider: SmsOtpProvider = {
      sendOtp: vi.fn(async (payload: SendOtpPayload) => {
        sentOtps.push(payload);
      }),
    };

    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(SMS_OTP_PROVIDER)
      .useValue(mockSmsProvider)
      .overrideProvider(IDENTITY_CLOCK)
      .useValue(() => nowMs)
      .overrideProvider(VEHICLES_CLOCK)
      .useValue(() => nowMs)
      .overrideProvider(ACTIVE_BOOKING_CHECKER)
      .useValue(activeBookingMock)
      .compile();

    app = moduleRef.createNestApplication();
    configureApp(app);
    await app.init();

    vehiclesReader = moduleRef.get(VehiclesReader);
    vehiclesWriter = moduleRef.get(VehiclesWriter);
  });

  afterEach(async () => {
    await app.close();
  });

  it('requires authentication on all /api/v1/vehicles routes', async () => {
    const listRes = await request(app.getHttpServer())
      .get('/api/v1/vehicles')
      .expect(401);
    expect(listRes.body.error.code).toBe('UNAUTHENTICATED');

    const createRes = await request(app.getHttpServer())
      .post('/api/v1/vehicles')
      .send({ plateNumber: 'กข-4829', province: 'กรุงเทพมหานคร' })
      .expect(401);
    expect(createRes.body.error.code).toBe('UNAUTHENTICATED');

    const patchRes = await request(app.getHttpServer())
      .patch('/api/v1/vehicles/non-existent')
      .send({ isDefault: true })
      .expect(401);
    expect(patchRes.body.error.code).toBe('UNAUTHENTICATED');

    const deleteRes = await request(app.getHttpServer())
      .delete('/api/v1/vehicles/non-existent')
      .expect(401);
    expect(deleteRes.body.error.code).toBe('UNAUTHENTICATED');
  });

  it('validates Thai plates and 77 provinces with 422 VALIDATION_ERROR', async () => {
    const { cookie } = await signInAs('0812345678');

    const badPlateRes = await request(app.getHttpServer())
      .post('/api/v1/vehicles')
      .set('Cookie', cookie)
      .send({
        plateNumber: 'ABC 1234',
        province: 'กรุงเทพมหานคร',
        vehicleType: 'SEDAN',
      })
      .expect(422);
    expect(badPlateRes.body.error.code).toBe('VALIDATION_ERROR');

    const badProvinceRes = await request(app.getHttpServer())
      .post('/api/v1/vehicles')
      .set('Cookie', cookie)
      .send({
        plateNumber: 'กข 4829',
        province: 'กทม',
        vehicleType: 'SEDAN',
      })
      .expect(422);
    expect(badProvinceRes.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('normalizes plate, auto-sets first car default, enforces uniqueness, and switches default atomically', async () => {
    const { cookie, userId } = await signInAs('0812345678');

    // First car auto-sets isDefault = true even when omitted/false
    const car1Res = await request(app.getHttpServer())
      .post('/api/v1/vehicles')
      .set('Cookie', cookie)
      .send({
        plateNumber: 'กข-4829',
        province: 'กรุงเทพมหานคร',
        vehicleType: 'SEDAN',
        modelColor: 'Honda Civic e:HEV • สีขาวมุก',
        isDefault: false,
      })
      .expect(201);

    const car1 = car1Res.body as Vehicle;
    expect(car1).toMatchObject({
      userId,
      plateNumber: 'กข 4829',
      plateCompact: 'กข4829',
      province: 'กรุงเทพมหานคร',
      vehicleType: 'SEDAN',
      modelColor: 'Honda Civic e:HEV • สีขาวมุก',
      isDefault: true,
      lprVerified: false,
      lastUsedLotName: null,
      lastUsedAt: null,
    });

    // Duplicate plate + province (different raw formatting) -> 409 VEHICLE_DUPLICATE
    const dupRes = await request(app.getHttpServer())
      .post('/api/v1/vehicles')
      .set('Cookie', cookie)
      .send({
        plateNumber: 'กข4829',
        province: 'กรุงเทพมหานคร',
        vehicleType: 'SUV',
      })
      .expect(409);
    expect(dupRes.body.error.code).toBe('VEHICLE_DUPLICATE');

    // Same plate with a different province succeeds
    nowMs += 1_000;
    const carSamePlateOtherProvince = await request(app.getHttpServer())
      .post('/api/v1/vehicles')
      .set('Cookie', cookie)
      .send({
        plateNumber: 'กข 4829',
        province: 'เชียงใหม่',
        vehicleType: 'SUV',
      })
      .expect(201);
    expect(carSamePlateOtherProvince.body.isDefault).toBe(false);

    // Adding 3rd car with isDefault: true atomically demotes car1
    nowMs += 1_000;
    const car3Res = await request(app.getHttpServer())
      .post('/api/v1/vehicles')
      .set('Cookie', cookie)
      .send({
        plateNumber: ' 1กก   2345 ',
        province: 'กรุงเทพมหานคร',
        vehicleType: 'EV',
        modelColor: 'BYD Atto 3 • สีเทา',
        isDefault: true,
      })
      .expect(201);
    const car3 = car3Res.body as Vehicle;
    expect(car3.plateNumber).toBe('1กก 2345');
    expect(car3.plateCompact).toBe('1กก2345');
    expect(car3.isDefault).toBe(true);

    // GET /api/v1/vehicles returns default first, then createdAt asc
    const listRes = await request(app.getHttpServer())
      .get('/api/v1/vehicles')
      .set('Cookie', cookie)
      .expect(200);
    expect(listRes.body.maxVehicles).toBe(5);
    expect(listRes.body.data.map((v: Vehicle) => v.id)).toEqual([
      car3.id,
      car1.id,
      carSamePlateOtherProvince.body.id,
    ]);
    expect(listRes.body.data.filter((v: Vehicle) => v.isDefault)).toHaveLength(
      1,
    );

    // PATCH promotes car1 back to default and updates modelColor
    nowMs += 1_000;
    const patchRes = await request(app.getHttpServer())
      .patch(`/api/v1/vehicles/${car1.id}`)
      .set('Cookie', cookie)
      .send({
        modelColor: 'Honda Civic e:HEV • สีดำ',
        isDefault: true,
      })
      .expect(200);
    expect(patchRes.body.isDefault).toBe(true);
    expect(patchRes.body.modelColor).toBe('Honda Civic e:HEV • สีดำ');

    // PATCH into an already-owned (plateCompact, province) returns 409 VEHICLE_DUPLICATE
    const patchDupRes = await request(app.getHttpServer())
      .patch(`/api/v1/vehicles/${car3.id}`)
      .set('Cookie', cookie)
      .send({
        plateNumber: 'กข-4829',
        province: 'กรุงเทพมหานคร',
      })
      .expect(409);
    expect(patchDupRes.body.error.code).toBe('VEHICLE_DUPLICATE');

    // Confirm car3 was demoted when car1 became default
    const listAfterPatch = await request(app.getHttpServer())
      .get('/api/v1/vehicles')
      .set('Cookie', cookie)
      .expect(200);
    expect(listAfterPatch.body.data[0].id).toBe(car1.id);
    expect(listAfterPatch.body.data[0].isDefault).toBe(true);
    expect(
      listAfterPatch.body.data.filter((v: Vehicle) => v.isDefault),
    ).toHaveLength(1);
  });

  it('enforces max 5 vehicles per user with 422 VEHICLE_LIMIT_REACHED', async () => {
    const { cookie } = await signInAs('0891112222');

    for (let i = 1; i <= 5; i += 1) {
      nowMs += 1_000;
      await request(app.getHttpServer())
        .post('/api/v1/vehicles')
        .set('Cookie', cookie)
        .send({
          plateNumber: `กข ${1000 + i}`,
          province: 'กรุงเทพมหานคร',
          vehicleType: 'SEDAN',
        })
        .expect(201);
    }

    const sixthRes = await request(app.getHttpServer())
      .post('/api/v1/vehicles')
      .set('Cookie', cookie)
      .send({
        plateNumber: 'กข 9999',
        province: 'กรุงเทพมหานคร',
        vehicleType: 'EV',
      })
      .expect(422);

    expect(sixthRes.body).toEqual({
      error: {
        code: 'VEHICLE_LIMIT_REACHED',
        message: expect.any(String),
        details: { maxVehicles: 5 },
      },
    });
  });

  it('blocks deletion on active booking (409), auto-promotes earliest car when deleting default, and is idempotent', async () => {
    const { cookie } = await signInAs('0612345678');

    const c1 = (
      await request(app.getHttpServer())
        .post('/api/v1/vehicles')
        .set('Cookie', cookie)
        .send({ plateNumber: 'กข 1111', province: 'กรุงเทพมหานคร' })
        .expect(201)
    ).body as Vehicle;

    nowMs += 1_000;
    const c2 = (
      await request(app.getHttpServer())
        .post('/api/v1/vehicles')
        .set('Cookie', cookie)
        .send({ plateNumber: 'กข 2222', province: 'กรุงเทพมหานคร' })
        .expect(201)
    ).body as Vehicle;

    nowMs += 1_000;
    const c3 = (
      await request(app.getHttpServer())
        .post('/api/v1/vehicles')
        .set('Cookie', cookie)
        .send({ plateNumber: 'กข 3333', province: 'กรุงเทพมหานคร' })
        .expect(201)
    ).body as Vehicle;

    // Active booking blocks deletion with 409 VEHICLE_HAS_ACTIVE_BOOKING
    activeBookingMock.mockImplementationOnce((vehicleId) => vehicleId === c1.id);
    const blockedRes = await request(app.getHttpServer())
      .delete(`/api/v1/vehicles/${c1.id}`)
      .set('Cookie', cookie)
      .expect(409);
    expect(blockedRes.body.error.code).toBe('VEHICLE_HAS_ACTIVE_BOOKING');

    // Deleting default c1 succeeds once no active booking and promotes earliest remaining (c2)
    await request(app.getHttpServer())
      .delete(`/api/v1/vehicles/${c1.id}`)
      .set('Cookie', cookie)
      .expect(204);

    // Repeating DELETE is idempotent (204)
    await request(app.getHttpServer())
      .delete(`/api/v1/vehicles/${c1.id}`)
      .set('Cookie', cookie)
      .expect(204);

    const listRes = await request(app.getHttpServer())
      .get('/api/v1/vehicles')
      .set('Cookie', cookie)
      .expect(200);
    expect(listRes.body.data.map((v: Vehicle) => [v.id, v.isDefault])).toEqual([
      [c2.id, true],
      [c3.id, false],
    ]);
  });

  it('enforces strict cross-user IDOR isolation and exposes VehiclesReader/VehiclesWriter contracts', async () => {
    const userA = await signInAs('0810000001');
    const userB = await signInAs('0810000002');

    const userACar = (
      await request(app.getHttpServer())
        .post('/api/v1/vehicles')
        .set('Cookie', userA.cookie)
        .send({
          plateNumber: 'กข-4829',
          province: 'กรุงเทพมหานคร',
          vehicleType: 'EV',
        })
        .expect(201)
    ).body as Vehicle;

    // User B sees empty list
    const listB = await request(app.getHttpServer())
      .get('/api/v1/vehicles')
      .set('Cookie', userB.cookie)
      .expect(200);
    expect(listB.body.data).toEqual([]);

    // User B cannot PATCH User A's vehicle -> 404 VEHICLE_NOT_FOUND
    const patchB = await request(app.getHttpServer())
      .patch(`/api/v1/vehicles/${userACar.id}`)
      .set('Cookie', userB.cookie)
      .send({ modelColor: 'Hacked' })
      .expect(404);
    expect(patchB.body.error.code).toBe('VEHICLE_NOT_FOUND');

    // User B cannot DELETE User A's vehicle (idempotent 204, car untouched)
    await request(app.getHttpServer())
      .delete(`/api/v1/vehicles/${userACar.id}`)
      .set('Cookie', userB.cookie)
      .expect(204);
    expect(activeBookingMock).not.toHaveBeenCalled();

    // User A's car still exists unchanged
    const owned = await vehiclesReader.getOwnedVehicle(
      asUserId(userA.userId),
      asVehicleId(userACar.id),
    );
    expect(owned).toEqual({
      id: userACar.id,
      plateNumber: 'กข 4829',
      plateCompact: 'กข4829',
      province: 'กรุงเทพมหานคร',
      vehicleType: 'EV',
    });

    // VehiclesReader returns null for cross-user access
    expect(
      await vehiclesReader.getOwnedVehicle(
        asUserId(userB.userId),
        asVehicleId(userACar.id),
      ),
    ).toBeNull();

    // VehiclesWriter marks vehicle used & preserves sticky lprVerified
    nowMs += 60_000;
    const marked = await vehiclesWriter.markVehicleUsed(
      asVehicleId(userACar.id),
      'อาคารสีลม พาร์ค ทาวเวอร์',
      true,
    );
    expect(marked).toMatchObject({
      id: userACar.id,
      lprVerified: true,
      lastUsedLotName: 'อาคารสีลม พาร์ค ทาวเวอร์',
      lastUsedAt: new Date(nowMs).toISOString(),
    });

    nowMs += 60_000;
    const markedAgain = await vehiclesWriter.markVehicleUsed(
      asVehicleId(userACar.id),
      'ลานจอดตลาดร่วมใจ สาทร',
      false,
    );
    expect(markedAgain?.lprVerified).toBe(true);
    expect(markedAgain?.lastUsedLotName).toBe('ลานจอดตลาดร่วมใจ สาทร');
    expect(
      await vehiclesWriter.markVehicleUsed(
        asVehicleId('missing-id'),
        'Lot',
        true,
      ),
    ).toBeNull();
  });
});
