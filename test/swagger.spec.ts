import type { INestApplication } from '@nestjs/common';
import type { OperationObject } from '@nestjs/swagger';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { AppModule } from '../src/app.module.js';
import { configureApp } from '../src/common/app-setup.js';
import {
  buildSwaggerDocument,
  setupSwagger,
} from '../src/common/swagger/setup-swagger.js';

const HTTP_METHODS = ['get', 'post', 'put', 'patch', 'delete'] as const;

describe('OpenAPI / Swagger Specification', () => {
  let app: INestApplication<App>;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleRef.createNestApplication({ rawBody: true });
    configureApp(app);
    setupSwagger(app);
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  it('builds a valid OpenAPI 3.0 document covering all 6 V1 modules with zero LINE references', () => {
    const doc = buildSwaggerDocument(app);

    expect(doc.openapi).toMatch(/^3\./);
    expect(doc.info.title).toBe('John Hub API (V1 — Smart LPR Parking)');
    expect(doc.info.description).toContain('John Hub');

    // Security schemes
    expect(doc.components?.securitySchemes).toHaveProperty('jh_session');
    expect(doc.components?.securitySchemes).toHaveProperty('bridge-api-key');
    expect(doc.components?.securitySchemes).toHaveProperty('webhook-signature');

    // All expected /api/v1 paths across the 6 modules + Sandbox
    const expectedPaths = [
      '/api/v1/auth/otp-requests',
      '/api/v1/auth/sessions',
      '/api/v1/auth/sessions/current',
      '/api/v1/users/me',
      '/api/v1/vehicles',
      '/api/v1/vehicles/{vehicleId}',
      '/api/v1/parking-lots',
      '/api/v1/parking-lots/availability-stream',
      '/api/v1/parking-lots/{lotId}/availability',
      '/api/v1/parking-lots/{lotId}',
      '/api/v1/bookings',
      '/api/v1/bookings/{bookingId}',
      '/api/v1/bookings/{bookingId}/extensions',
      '/api/v1/bookings/{bookingId}/overstay-payments',
      '/api/v1/payments/{paymentId}',
      '/api/v1/webhooks/promptpay',
      '/api/v1/sandbox/promptpay/{paymentId}/confirm',
      '/api/v1/lpr-bridges/{lotId}/whitelist-jobs',
      '/api/v1/lpr-bridges/{lotId}/whitelist-jobs/{jobId}',
      '/api/v1/lpr-bridges/{lotId}/events',
      '/api/v1/lpr-bridges/{lotId}/backup-verifications',
      '/api/v1/users/me/parking-summary',
      '/api/v1/bookings/{bookingId}/receipt',
      '/api/v1/users/me/notification-preferences',
      '/api/v1/users/me/notifications',
    ];

    for (const pathKey of expectedPaths) {
      expect(doc.paths).toHaveProperty(pathKey);
    }

    // Verify all Identity, Vehicles, Discovery, Booking & Payment, and Sandbox PromptPay operations have Thai summary, description, and schemas
    const coreOwnedOperations: Array<[string, (typeof HTTP_METHODS)[number]]> = [
      ['/api/v1/auth/otp-requests', 'post'],
      ['/api/v1/auth/sessions', 'post'],
      ['/api/v1/auth/sessions/current', 'delete'],
      ['/api/v1/users/me', 'get'],
      ['/api/v1/users/me', 'patch'],
      ['/api/v1/vehicles', 'get'],
      ['/api/v1/vehicles', 'post'],
      ['/api/v1/vehicles/{vehicleId}', 'patch'],
      ['/api/v1/vehicles/{vehicleId}', 'delete'],
      ['/api/v1/parking-lots', 'get'],
      ['/api/v1/parking-lots/availability-stream', 'get'],
      ['/api/v1/parking-lots/{lotId}/availability', 'get'],
      ['/api/v1/parking-lots/{lotId}', 'get'],
      ['/api/v1/bookings', 'post'],
      ['/api/v1/bookings/{bookingId}', 'get'],
      ['/api/v1/bookings/{bookingId}', 'patch'],
      ['/api/v1/bookings/{bookingId}/extensions', 'post'],
      ['/api/v1/bookings/{bookingId}/overstay-payments', 'post'],
      ['/api/v1/payments/{paymentId}', 'get'],
      ['/api/v1/webhooks/promptpay', 'post'],
      ['/api/v1/sandbox/promptpay/{paymentId}/confirm', 'post'],
    ];

    const thaiCharRegex = /[\u0E00-\u0E7F]/;

    for (const [pathKey, method] of coreOwnedOperations) {
      const pathItem = doc.paths[pathKey];
      const op = pathItem?.[method] as OperationObject | undefined;
      expect(op, `Missing operation ${method.toUpperCase()} ${pathKey}`).toBeDefined();
      expect(op?.summary).toMatch(thaiCharRegex);
      expect(op?.description).toMatch(thaiCharRegex);
      expect(Object.keys(op?.responses ?? {}).length).toBeGreaterThan(0);

      if (
        (method === 'post' || method === 'patch') &&
        pathKey !== '/api/v1/sandbox/promptpay/{paymentId}/confirm'
      ) {
        expect(
          op?.requestBody,
          `Missing requestBody on ${method.toUpperCase()} ${pathKey}`,
        ).toBeDefined();
      }
    }

    // Strictly zero messaging-app LINE / ไลน์ / liff references in generated OpenAPI JSON
    const serialized = JSON.stringify(doc);
    expect(serialized).not.toMatch(/\bline\b|ไลน์|liff/i);
  });

  it('serves Swagger UI at /api/docs and OpenAPI JSON at /api/docs-json', async () => {
    const jsonRes = await request(app.getHttpServer())
      .get('/api/docs-json')
      .expect(200);
    expect(jsonRes.body.info.title).toBe('John Hub API (V1 — Smart LPR Parking)');
    expect(jsonRes.body.paths).toHaveProperty('/api/v1/parking-lots');

    const htmlRes = await request(app.getHttpServer())
      .get('/api/docs/')
      .expect(200);
    expect(htmlRes.text).toContain('John Hub API Docs (V1)');
  });
});
