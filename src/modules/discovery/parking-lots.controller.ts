import { Controller, Get, Param, Query, Sse } from '@nestjs/common';
import type { MessageEvent } from '@nestjs/common';
import {
  ApiOperation,
  ApiParam,
  ApiQuery,
  ApiResponse,
  ApiTags,
  type SchemaObject,
} from '@nestjs/swagger';
import { Observable, map } from 'rxjs';
import {
  ApiNotFoundError,
  ApiValidationError,
  PAGINATION_SCHEMA,
} from '../../common/swagger/swagger.schemas.js';
import {
  AvailabilityStreamQuerySchema,
  LotDetailQuerySchema,
  SearchParkingLotsQuerySchema,
  type AvailabilityStreamQuery,
  type LotDetailQuery,
  type SearchParkingLotsQuery,
} from './discovery.schemas.js';
import { DiscoveryService } from './discovery.service.js';
import { SEEDED_LOT_IDS } from './discovery.seed.js';
import type {
  LotAvailabilityDto,
  PaginatedResponse,
  ParkingLotDetail,
  ParkingLotSummary,
} from './discovery.types.js';
import { SlotAvailabilityService } from './slot-availability.service.js';
import { DiscoveryZodPipe } from './zod-validation.pipe.js';

const PARKING_LOT_SUMMARY_SCHEMA: SchemaObject = {
  type: 'object',
  required: [
    'id',
    'slug',
    'name',
    'areaName',
    'addressHint',
    'lat',
    'lng',
    'totalSlots',
    'availableSlots',
    'limitedThreshold',
    'availabilityStatus',
    'hourlyRate',
    'minBookHours',
    'minBookPrice',
    'dayPassRate',
    'freeBookingFee',
    'gracePeriodMins',
    'defaultZoneLabel',
    'is24h',
    'nearTransit',
    'lprEnabled',
    'lprTagLabel',
    'lprVendorType',
    'bookingOpen',
    'canBook',
    'distanceMeters',
    'distanceKm',
    'lastHeartbeatAt',
    'updatedAt',
  ],
  properties: {
    id: { type: 'string', format: 'uuid' },
    slug: { type: 'string' },
    name: { type: 'string' },
    areaName: { type: 'string' },
    addressHint: { type: 'string' },
    lat: { type: 'number' },
    lng: { type: 'number' },
    totalSlots: { type: 'integer' },
    availableSlots: { type: 'integer' },
    limitedThreshold: { type: 'integer' },
    availabilityStatus: {
      type: 'string',
      enum: ['AVAILABLE', 'LIMITED', 'FULL'],
    },
    hourlyRate: { type: 'integer', description: 'ค่าจอดต่อชั่วโมง (บาท)' },
    minBookHours: { type: 'integer', description: 'ชั่วโมงเหมาขั้นต่ำ' },
    minBookPrice: { type: 'integer', description: 'ราคาเหมาขั้นต่ำ (บาท)' },
    dayPassRate: {
      type: 'integer',
      nullable: true,
      description: 'ราคาเหมาวัน (บาท) หรือ null หากไม่รองรับ',
    },
    freeBookingFee: { type: 'boolean' },
    gracePeriodMins: {
      type: 'integer',
      description: 'เวลาเข้าช้าได้สูงสุด (นาที)',
    },
    defaultZoneLabel: { type: 'string' },
    is24h: { type: 'boolean' },
    nearTransit: { type: 'boolean' },
    lprEnabled: { type: 'boolean' },
    lprTagLabel: { type: 'string' },
    lprVendorType: {
      type: 'string',
      enum: ['HIKVISION', 'DAHUA', 'HIP', 'ZKTECO', 'MOCK_SIMULATOR'],
    },
    bookingOpen: { type: 'boolean' },
    canBook: { type: 'boolean' },
    distanceMeters: { type: 'integer' },
    distanceKm: { type: 'number' },
    lastHeartbeatAt: { type: 'string', format: 'date-time', nullable: true },
    updatedAt: { type: 'string', format: 'date-time' },
  },
  example: {
    id: SEEDED_LOT_IDS.SILOM_PARK_TOWER,
    slug: 'silom-park-tower',
    name: 'อาคารสีลม พาร์ค ทาวเวอร์ (เกรด B)',
    areaName: 'สีลม – สาทร',
    addressHint: 'เดิน 3 นาทีถึง BTS ศาลาแดง',
    lat: 13.7289,
    lng: 100.5342,
    totalSlots: 60,
    availableSlots: 18,
    limitedThreshold: 5,
    availabilityStatus: 'AVAILABLE',
    hourlyRate: 30,
    minBookHours: 2,
    minBookPrice: 60,
    dayPassRate: 150,
    freeBookingFee: true,
    gracePeriodMins: 20,
    defaultZoneLabel: 'โซน B ชั้น 2',
    is24h: false,
    nearTransit: true,
    lprEnabled: true,
    lprTagLabel: 'กล้อง LPR เดิม • เข้าไร้บัตร',
    lprVendorType: 'HIKVISION',
    bookingOpen: true,
    canBook: true,
    distanceMeters: 49,
    distanceKm: 0.05,
    lastHeartbeatAt: '2026-06-01T09:59:56.000Z',
    updatedAt: '2026-06-01T10:00:00.000Z',
  },
};

const PARKING_PACKAGE_SCHEMA: SchemaObject = {
  type: 'object',
  required: [
    'code',
    'packageType',
    'label',
    'hours',
    'durationHours',
    'baseAmount',
    'bookingFee',
    'totalAmount',
    'totalPrice',
    'freeBookingFee',
    'isDayPass',
  ],
  properties: {
    code: { type: 'string', enum: ['HOURS_2', 'HOURS_3', 'DAY_PASS'] },
    packageType: { type: 'string', enum: ['HOURS_2', 'HOURS_3', 'DAY_PASS'] },
    label: { type: 'string' },
    hours: { type: 'integer' },
    durationHours: { type: 'integer' },
    baseAmount: { type: 'integer' },
    bookingFee: { type: 'integer' },
    totalAmount: { type: 'integer' },
    totalPrice: { type: 'integer' },
    freeBookingFee: { type: 'boolean' },
    isDayPass: { type: 'boolean' },
  },
};

const LOT_AVAILABILITY_SCHEMA: SchemaObject = {
  type: 'object',
  required: [
    'lotId',
    'availableSlots',
    'totalSlots',
    'availabilityStatus',
    'updatedAt',
  ],
  properties: {
    lotId: { type: 'string', format: 'uuid' },
    availableSlots: { type: 'integer', minimum: 0 },
    totalSlots: { type: 'integer', minimum: 1 },
    availabilityStatus: {
      type: 'string',
      enum: ['AVAILABLE', 'LIMITED', 'FULL'],
    },
    updatedAt: { type: 'string', format: 'date-time' },
  },
  example: {
    lotId: SEEDED_LOT_IDS.SILOM_PARK_TOWER,
    availableSlots: 18,
    totalSlots: 60,
    availabilityStatus: 'AVAILABLE',
    updatedAt: '2026-06-01T10:00:00.000Z',
  },
};

@ApiTags('Discovery')
@Controller('parking-lots')
export class ParkingLotsController {
  constructor(
    private readonly discoveryService: DiscoveryService,
    private readonly slotAvailabilityService: SlotAvailabilityService,
  ) {}

  @Get()
  @ApiOperation({
    summary: 'ค้นหาและกรองรายการลานจอดรถที่เปิดให้บริการ (Public / Guest)',
    description:
      'ค้นหาลานจอดรถตามคำค้น พิกัด GPS (คำนวณระยะทาง Haversine จากพิกัดอ้างอิงเริ่มต้นย่านสีลม `13.7285, 100.5340` เมื่อไม่ระบุ) รองรับตัวกรอง 5 เงื่อนไข (`availableOnly`, `lprOnly`, `freeBookingOnly`, `nearTransit`, `is24h`) และการเรียงลำดับ (`distance`, `priceAsc`, `slotsDesc`) พร้อมแบ่งหน้า ใช้งานได้ทันทีในโหมดผู้เยี่ยมชมโดยไม่ต้องเข้าสู่ระบบ',
  })
  @ApiQuery({
    name: 'q',
    required: false,
    description: 'คำค้นหาชื่ออาคาร ย่าน หรือสถานีรถไฟฟ้า เช่น สีลม',
    example: 'สีลม',
  })
  @ApiQuery({
    name: 'lat',
    required: false,
    type: Number,
    description: 'ละติจูดอ้างอิง (ต้องส่งคู่กับ lng)',
    example: 13.7285,
  })
  @ApiQuery({
    name: 'lng',
    required: false,
    type: Number,
    description: 'ลองจิจูดอ้างอิง (ต้องส่งคู่กับ lat)',
    example: 100.534,
  })
  @ApiQuery({
    name: 'radiusKm',
    required: false,
    type: Number,
    description: 'รัศมีค้นหาเป็นกิโลเมตร (0.5–30, ค่าเริ่มต้น 5)',
    example: 5,
  })
  @ApiQuery({
    name: 'availableOnly',
    required: false,
    type: Boolean,
    description: 'แสดงเฉพาะลานที่ยังมีช่องว่างพร้อมจอง',
  })
  @ApiQuery({
    name: 'lprOnly',
    required: false,
    type: Boolean,
    description: 'แสดงเฉพาะลานที่เชื่อมกล้องอ่านป้ายทะเบียน LPR',
  })
  @ApiQuery({
    name: 'freeBookingOnly',
    required: false,
    type: Boolean,
    description: 'แสดงเฉพาะลานที่ฟรีค่าธรรมเนียมการจอง 0 บาท',
  })
  @ApiQuery({
    name: 'nearTransit',
    required: false,
    type: Boolean,
    description: 'แสดงเฉพาะลานใกล้สถานี BTS / MRT',
  })
  @ApiQuery({
    name: 'is24h',
    required: false,
    type: Boolean,
    description: 'แสดงเฉพาะลานที่เปิดให้บริการ 24 ชั่วโมง',
  })
  @ApiQuery({
    name: 'sortBy',
    required: false,
    enum: ['distance', 'priceAsc', 'slotsDesc'],
    description: 'เกณฑ์เรียงลำดับผลลัพธ์ (ค่าเริ่มต้น distance)',
  })
  @ApiQuery({
    name: 'page',
    required: false,
    type: Number,
    description: 'หมายเลขหน้า (ค่าเริ่มต้น 1)',
    example: 1,
  })
  @ApiQuery({
    name: 'pageSize',
    required: false,
    type: Number,
    description: 'จำนวนรายการต่อหน้า (สูงสุด 50, ค่าเริ่มต้น 20)',
    example: 20,
  })
  @ApiResponse({
    status: 200,
    description: 'คืนรายการลานจอดรถแบบแบ่งหน้าพร้อมสถานะช่องว่างล่าสุด',
    schema: {
      type: 'object',
      required: ['data', 'pagination'],
      properties: {
        data: {
          type: 'array',
          items: PARKING_LOT_SUMMARY_SCHEMA,
        },
        pagination: PAGINATION_SCHEMA,
      },
      example: {
        data: [PARKING_LOT_SUMMARY_SCHEMA.example],
        pagination: {
          page: 1,
          pageSize: 20,
          totalItems: 8,
          totalPages: 1,
        },
      },
    },
  })
  @ApiValidationError(
    'ต้องระบุทั้ง lat และ lng พร้อมกัน',
    'พารามิเตอร์ค้นหาไม่ถูกต้อง (422)',
  )
  listParkingLots(
    @Query(new DiscoveryZodPipe(SearchParkingLotsQuerySchema))
    query: SearchParkingLotsQuery,
  ): Promise<PaginatedResponse<ParkingLotSummary>> {
    return this.discoveryService.searchParkingLots(query);
  }

  @Sse('availability-stream')
  @ApiOperation({
    summary: 'สตรีมจำนวนช่องจอดว่างแบบเรียลไทม์ผ่าน Server-Sent Events (SSE)',
    description:
      'เปิดการเชื่อมต่อ `text/event-stream` เพื่อรับ Snapshot แรกและอัปเดตสด (ชื่ออีเวนต์ `availability`) ทันทีที่มีการล็อกช่องจอด หมดเวลา Hold หรือรถขับเข้า-ออกไม้กั้น สามารถกรองเฉพาะบางลานด้วย `lotIds` แบบคั่นด้วยลูกน้ำ',
  })
  @ApiQuery({
    name: 'lotIds',
    required: false,
    description: 'รายการ lotId ที่ต้องการติดตาม คั่นด้วยลูกน้ำ (เว้นว่างเพื่อรับทุกลาน)',
    example: `${SEEDED_LOT_IDS.SILOM_PARK_TOWER},${SEEDED_LOT_IDS.TALAD_RUAMJAI_SATHORN}`,
  })
  @ApiResponse({
    status: 200,
    description:
      'สตรีม SSE (`text/event-stream`) ที่ส่งอีเวนต์ `availability` พร้อมข้อมูล `LotAvailabilityDto`',
    content: {
      'text/event-stream': {
        schema: {
          type: 'string',
          description:
            'ข้อความ SSE รูปแบบ `event: availability\\ndata: {"lotId":"...","availableSlots":18,"totalSlots":60,"availabilityStatus":"AVAILABLE","updatedAt":"..."}`',
          example: `event: availability\ndata: {"lotId":"${SEEDED_LOT_IDS.SILOM_PARK_TOWER}","availableSlots":18,"totalSlots":60,"availabilityStatus":"AVAILABLE","updatedAt":"2026-06-01T10:00:00.000Z"}\n\n`,
        },
      },
    },
  })
  streamAvailability(
    @Query(new DiscoveryZodPipe(AvailabilityStreamQuerySchema))
    query: AvailabilityStreamQuery,
  ): Observable<MessageEvent> {
    return this.slotAvailabilityService.streamAvailability(query.lotIds).pipe(
      map(
        (event): MessageEvent => ({
          type: 'availability',
          data: event,
        }),
      ),
    );
  }

  @Get(':lotId/availability')
  @ApiOperation({
    summary: 'ตรวจสอบจำนวนช่องว่างล่าสุดของลานจอดรถ (Polling Fallback)',
    description:
      'ดึง Snapshot จำนวนช่องว่างล่าสุดของลานจอดรถรายแห่ง (รองรับทั้ง UUID และ slug) สำหรับใช้เป็น HTTP Polling Fallback ทุก 5 วินาทีเมื่อการเชื่อมต่อ SSE ขาดหาย',
  })
  @ApiParam({
    name: 'lotId',
    description: 'รหัส UUID หรือ slug ของลานจอดรถ',
    example: SEEDED_LOT_IDS.SILOM_PARK_TOWER,
  })
  @ApiResponse({
    status: 200,
    description: 'คืนจำนวนช่องจอดว่างล่าสุดของลานจอดรถ',
    schema: LOT_AVAILABILITY_SCHEMA,
  })
  @ApiNotFoundError(
    'LOT_NOT_FOUND',
    'ไม่พบลานจอดรถที่ต้องการ',
    'ไม่พบลานจอดรถตาม lotId ที่ระบุ (404)',
  )
  getLotAvailability(
    @Param('lotId') lotId: string,
  ): Promise<LotAvailabilityDto> {
    return this.slotAvailabilityService.getAvailability(lotId);
  }

  @Get(':lotId')
  @ApiOperation({
    summary: 'ดึงรายละเอียดลานจอดรถและแพ็กเกจราคาทั้งหมด',
    description:
      'คืนข้อมูลลานจอดรถแบบละเอียดพร้อมรายการแพ็กเกจระยะเวลาที่คำนวณจากฝั่ง Server (`HOURS_2`, `HOURS_3`, `DAY_PASS`) รองรับทั้ง UUID และ slug',
  })
  @ApiParam({
    name: 'lotId',
    description: 'รหัส UUID หรือ slug ของลานจอดรถ',
    example: SEEDED_LOT_IDS.SILOM_PARK_TOWER,
  })
  @ApiQuery({
    name: 'lat',
    required: false,
    type: Number,
    description: 'ละติจูดอ้างอิงสำหรับคำนวณระยะทาง',
    example: 13.7285,
  })
  @ApiQuery({
    name: 'lng',
    required: false,
    type: Number,
    description: 'ลองจิจูดอ้างอิงสำหรับคำนวณระยะทาง',
    example: 100.534,
  })
  @ApiResponse({
    status: 200,
    description: 'คืนรายละเอียดลานจอดรถพร้อมแพ็กเกจราคา',
    schema: {
      type: 'object',
      required: [
        ...(PARKING_LOT_SUMMARY_SCHEMA.required ?? []),
        'packages',
      ],
      properties: {
        ...PARKING_LOT_SUMMARY_SCHEMA.properties,
        packages: {
          type: 'array',
          items: PARKING_PACKAGE_SCHEMA,
        },
      },
      example: {
        ...(PARKING_LOT_SUMMARY_SCHEMA.example as Record<string, unknown>),
        packages: [
          {
            code: 'HOURS_2',
            packageType: 'HOURS_2',
            label: '2 ชม.',
            hours: 2,
            durationHours: 2,
            baseAmount: 60,
            bookingFee: 0,
            totalAmount: 60,
            totalPrice: 60,
            freeBookingFee: true,
            isDayPass: false,
          },
          {
            code: 'HOURS_3',
            packageType: 'HOURS_3',
            label: '3 ชม.',
            hours: 3,
            durationHours: 3,
            baseAmount: 90,
            bookingFee: 0,
            totalAmount: 90,
            totalPrice: 90,
            freeBookingFee: true,
            isDayPass: false,
          },
          {
            code: 'DAY_PASS',
            packageType: 'DAY_PASS',
            label: 'เหมาวัน',
            hours: 12,
            durationHours: 12,
            baseAmount: 150,
            bookingFee: 0,
            totalAmount: 150,
            totalPrice: 150,
            freeBookingFee: true,
            isDayPass: true,
          },
        ],
      },
    },
  })
  @ApiNotFoundError(
    'LOT_NOT_FOUND',
    'ไม่พบลานจอดรถที่ต้องการ',
    'ไม่พบลานจอดรถตาม lotId ที่ระบุ (404)',
  )
  @ApiValidationError()
  getParkingLotDetail(
    @Param('lotId') lotId: string,
    @Query(new DiscoveryZodPipe(LotDetailQuerySchema)) query: LotDetailQuery,
  ): Promise<ParkingLotDetail> {
    return this.discoveryService.getParkingLotDetail(lotId, query);
  }
}
