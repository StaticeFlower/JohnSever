import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { configureApp } from '../../src/common/app-setup.js';
import { DiscoveryModule } from '../../src/modules/discovery/discovery.module.js';
import { SEEDED_LOT_IDS } from '../../src/modules/discovery/discovery.seed.js';
import type {
  AvailabilityEvent,
  LotAvailabilityDto,
  PaginatedResponse,
  ParkingLotDetail,
  ParkingLotSummary,
} from '../../src/modules/discovery/discovery.types.js';
import { InMemoryParkingLotStore } from '../../src/modules/discovery/in-memory-parking-lot.store.js';
import { SlotAvailabilityService } from '../../src/modules/discovery/slot-availability.service.js';

interface SseChunkEvent {
  event?: string;
  data?: string;
}

function parseSseFrames(buffer: string): {
  events: SseChunkEvent[];
  remainder: string;
} {
  const normalized = buffer.replace(/\r\n/g, '\n');
  const parts = normalized.split('\n\n');
  const remainder = parts.pop() ?? '';
  const events: SseChunkEvent[] = [];

  for (const frame of parts) {
    if (!frame.trim()) {
      continue;
    }
    const parsed: SseChunkEvent = {};
    const dataParts: string[] = [];
    for (const row of frame.split('\n')) {
      if (row.startsWith('event:')) {
        parsed.event = row.slice('event:'.length).trim();
      } else if (row.startsWith('data:')) {
        dataParts.push(row.slice('data:'.length).trim());
      }
    }
    if (dataParts.length > 0) {
      parsed.data = dataParts.join('\n');
    }
    events.push(parsed);
  }

  return { events, remainder };
}

describe('ParkingLots HTTP & SSE Integration', () => {
  let app: INestApplication<App>;
  let store: InMemoryParkingLotStore;
  let slotAvailability: SlotAvailabilityService;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [DiscoveryModule],
    }).compile();

    app = moduleRef.createNestApplication();
    configureApp(app, { registerGlobalFilter: true });
    await app.listen(0);

    store = app.get(InMemoryParkingLotStore);
    slotAvailability = app.get(SlotAvailabilityService);
  });

  beforeEach(() => {
    store.reset();
  });

  afterAll(async () => {
    await app.close();
  });

  it('GET /api/v1/parking-lots serves guest browse with Figma lots and statuses', async () => {
    const response = await request(app.getHttpServer())
      .get('/api/v1/parking-lots')
      .expect(200);

    const body = response.body as PaginatedResponse<ParkingLotSummary>;
    expect(body.pagination).toEqual({
      page: 1,
      pageSize: 20,
      totalItems: 8,
      totalPages: 1,
    });

    const byId = new Map(body.data.map((lot) => [lot.id, lot]));
    expect(byId.get(SEEDED_LOT_IDS.SILOM_PARK_TOWER)).toMatchObject({
      name: 'อาคารสีลม พาร์ค ทาวเวอร์ (เกรด B)',
      availableSlots: 18,
      totalSlots: 60,
      availabilityStatus: 'AVAILABLE',
      hourlyRate: 30,
      minBookPrice: 60,
      dayPassRate: 150,
    });
    expect(byId.get(SEEDED_LOT_IDS.TALAD_RUAMJAI_SATHORN)).toMatchObject({
      name: 'ลานจอดตลาดร่วมใจ สาทร',
      availableSlots: 4,
      totalSlots: 45,
      availabilityStatus: 'LIMITED',
      hourlyRate: 20,
      minBookPrice: 40,
    });
    expect(byId.get(SEEDED_LOT_IDS.SAINT_LOUIS_PARK_ZONE_B)).toMatchObject({
      name: 'รพ.เซนต์หลุยส์ พาร์ค โซน B',
      availableSlots: 32,
      totalSlots: 120,
      availabilityStatus: 'AVAILABLE',
      is24h: true,
    });
    expect(byId.get(SEEDED_LOT_IDS.SILOM_COMPLEX_PARK)).toMatchObject({
      name: 'อาคารสีลม คอมเพล็กซ์ พาร์ค',
      availableSlots: 0,
      totalSlots: 80,
      availabilityStatus: 'FULL',
      canBook: false,
    });
  });

  it('filters, searches, sorts, and paginates accurately via query params', async () => {
    const availableTrue = await request(app.getHttpServer())
      .get('/api/v1/parking-lots?availableOnly=true&nearTransit=true&is24h=true')
      .expect(200);
    const availableBody =
      availableTrue.body as PaginatedResponse<ParkingLotSummary>;
    expect(availableBody.data.length).toBe(3);
    expect(
      availableBody.data.every(
        (lot) =>
          lot.availabilityStatus !== 'FULL' && lot.nearTransit && lot.is24h,
      ),
    ).toBe(true);

    // Explicit "false" string must NOT be coerced to true
    const availableFalse = await request(app.getHttpServer())
      .get('/api/v1/parking-lots?availableOnly=false')
      .expect(200);
    const availableFalseBody =
      availableFalse.body as PaginatedResponse<ParkingLotSummary>;
    expect(
      availableFalseBody.data.some((lot) => lot.availabilityStatus === 'FULL'),
    ).toBe(true);

    const searchAndSort = await request(app.getHttpServer())
      .get('/api/v1/parking-lots?lprOnly=true&freeBookingOnly=true&sortBy=priceAsc&page=1&pageSize=2')
      .expect(200);
    const pagedBody =
      searchAndSort.body as PaginatedResponse<ParkingLotSummary>;
    expect(pagedBody.data).toHaveLength(2);
    expect(pagedBody.data[0]?.id).toBe(SEEDED_LOT_IDS.TALAD_RUAMJAI_SATHORN);
    expect(pagedBody.pagination).toEqual({
      page: 1,
      pageSize: 2,
      totalItems: 7,
      totalPages: 4,
    });

    const thaiQuery = await request(app.getHttpServer())
      .get('/api/v1/parking-lots')
      .query({ q: 'สามย่าน' })
      .expect(200);
    const thaiQueryBody =
      thaiQuery.body as PaginatedResponse<ParkingLotSummary>;
    expect(thaiQueryBody.data).toHaveLength(1);
    expect(thaiQueryBody.data[0]?.id).toBe(
      SEEDED_LOT_IDS.SAMYAN_MITRTOWN_PARK,
    );
  });

  it('rejects invalid query params with 400 VALIDATION_ERROR', async () => {
    const oversized = await request(app.getHttpServer())
      .get('/api/v1/parking-lots?pageSize=51')
      .expect(400);
    expect(oversized.body).toMatchObject({
      error: { code: 'VALIDATION_ERROR' },
    });

    const partialCoords = await request(app.getHttpServer())
      .get('/api/v1/parking-lots?lat=13.7285')
      .expect(400);
    expect(partialCoords.body).toMatchObject({
      error: { code: 'VALIDATION_ERROR' },
    });

    const badSort = await request(app.getHttpServer())
      .get('/api/v1/parking-lots?sortBy=invalid')
      .expect(400);
    expect(badSort.body).toMatchObject({
      error: { code: 'VALIDATION_ERROR' },
    });
  });

  it('GET /api/v1/parking-lots/:lotId returns detail with packages and 404 LOT_NOT_FOUND', async () => {
    const res = await request(app.getHttpServer())
      .get(`/api/v1/parking-lots/${SEEDED_LOT_IDS.SILOM_PARK_TOWER}`)
      .expect(200);

    const detail = res.body as ParkingLotDetail;
    expect(detail.id).toBe(SEEDED_LOT_IDS.SILOM_PARK_TOWER);
    expect(detail.packages).toHaveLength(3);
    expect(detail.packages[0]).toMatchObject({
      code: 'HOURS_2',
      packageType: 'HOURS_2',
      hours: 2,
      baseAmount: 60,
      bookingFee: 0,
      totalAmount: 60,
      totalPrice: 60,
      isDayPass: false,
    });

    const missing = await request(app.getHttpServer())
      .get('/api/v1/parking-lots/nonexistent-lot-id')
      .expect(404);
    expect(missing.body).toMatchObject({
      error: {
        code: 'LOT_NOT_FOUND',
      },
    });
  });

  it('GET /api/v1/parking-lots/:lotId/availability returns live count and 404 when missing', async () => {
    const res = await request(app.getHttpServer())
      .get(`/api/v1/parking-lots/${SEEDED_LOT_IDS.TALAD_RUAMJAI_SATHORN}/availability`)
      .expect(200);

    const body = res.body as LotAvailabilityDto;
    expect(body).toMatchObject({
      lotId: SEEDED_LOT_IDS.TALAD_RUAMJAI_SATHORN,
      availableSlots: 4,
      totalSlots: 45,
      availabilityStatus: 'LIMITED',
    });
    expect(typeof body.updatedAt).toBe('string');

    const missing = await request(app.getHttpServer())
      .get('/api/v1/parking-lots/unknown-lot/availability')
      .expect(404);
    expect(missing.body).toMatchObject({
      error: { code: 'LOT_NOT_FOUND' },
    });
  });

  it('GET /api/v1/parking-lots/availability-stream broadcasts SSE FULL transition from 1 -> 0', async () => {
    const targetId = SEEDED_LOT_IDS.TALAD_RUAMJAI_SATHORN;
    const ignoredId = SEEDED_LOT_IDS.SILOM_PARK_TOWER;
    await slotAvailability.setAvailableSlots(targetId, 1);

    const baseUrl = await app.getUrl();
    const controller = new AbortController();
    const response = await fetch(
      `${baseUrl}/api/v1/parking-lots/availability-stream?lotIds=${targetId}`,
      {
        headers: { Accept: 'text/event-stream' },
        signal: controller.signal,
      },
    );

    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toContain('text/event-stream');
    expect(response.body).not.toBeNull();

    const reader = response.body!.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    const payloads: AvailabilityEvent[] = [];

    const readUntilCount = async (expectedCount: number): Promise<void> => {
      while (payloads.length < expectedCount) {
        const chunk = await reader.read();
        if (chunk.done) {
          break;
        }
        buffer += decoder.decode(chunk.value, { stream: true });
        const parsed = parseSseFrames(buffer);
        buffer = parsed.remainder;
        for (const frame of parsed.events) {
          if (frame.event === 'availability' && frame.data) {
            payloads.push(JSON.parse(frame.data) as AvailabilityEvent);
          }
        }
      }
    };

    try {
      // 1. Initial snapshot arrives immediately
      await readUntilCount(1);
      expect(payloads[0]).toMatchObject({
        lotId: targetId,
        availableSlots: 1,
        totalSlots: 45,
        availabilityStatus: 'LIMITED',
      });

      // 2. Mutation on another lot must NOT leak into filtered stream;
      //    mutation on target lot 1 -> 0 must stream immediately as FULL
      await slotAvailability.reserveSlot(ignoredId);
      await slotAvailability.reserveSlot(targetId);

      await readUntilCount(2);
      expect(payloads[1]).toMatchObject({
        lotId: targetId,
        availableSlots: 0,
        totalSlots: 45,
        availabilityStatus: 'FULL',
      });
    } finally {
      controller.abort();
      await reader.cancel().catch(() => undefined);
    }
  });
});
