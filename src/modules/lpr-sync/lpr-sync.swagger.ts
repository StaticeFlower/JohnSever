import type { SchemaObject } from '@nestjs/swagger';

export const WHITELIST_JOB_SCHEMA: SchemaObject = {
  type: 'object',
  required: [
    'id',
    'bookingId',
    'lotId',
    'plateCompact',
    'province',
    'action',
    'validFrom',
    'validUntil',
    'status',
    'retryCount',
    'errorMessage',
    'syncedAt',
    'createdAt',
    'updatedAt',
  ],
  properties: {
    id: {
      type: 'string',
      format: 'uuid',
      description: 'รหัสงานซิงก์ Whitelist (UUID)',
      example: '9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d',
    },
    bookingId: {
      type: 'string',
      format: 'uuid',
      description: 'รหัสรายการจองที่เชื่อมโยงกับงานนี้',
      example: '3c4d5e6f-7a8b-4c9d-8e0f-1a2b3c4d5e6f',
    },
    lotId: {
      type: 'string',
      format: 'uuid',
      description: 'รหัสลานจอดรถเป้าหมาย',
      example: '11111111-1111-4111-8111-111111111101',
    },
    plateCompact: {
      type: 'string',
      description: 'ป้ายทะเบียนรถรูปแบบกระชับสำหรับกล้อง LPR (ไม่มีเว้นวรรค)',
      example: 'กข4829',
    },
    province: {
      type: 'string',
      description: 'จังหวัดบนป้ายทะเบียน',
      example: 'กรุงเทพมหานคร',
    },
    action: {
      type: 'string',
      enum: ['ADD_WHITELIST', 'EXTEND_WHITELIST', 'REMOVE_WHITELIST'],
      description: 'คำสั่งจัดการ Temporary Whitelist บนกล้อง LPR (แท็ก JH_TEMP_)',
      example: 'ADD_WHITELIST',
    },
    validFrom: {
      type: 'string',
      format: 'date-time',
      description: 'เวลาเริ่มต้นสิทธิ์การเข้าลาน (ISO-8601 UTC)',
      example: '2026-12-31T03:00:00.000Z',
    },
    validUntil: {
      type: 'string',
      format: 'date-time',
      description: 'เวลาสิ้นสุดสิทธิ์รวมช่วงผ่อนผันขาออก 10 นาที (ISO-8601 UTC)',
      example: '2026-12-31T05:10:00.000Z',
    },
    status: {
      type: 'string',
      enum: ['QUEUED', 'SYNCED', 'FAILED'],
      description: 'สถานะการซิงก์งานเข้ากล้อง LPR',
      example: 'QUEUED',
    },
    retryCount: {
      type: 'integer',
      minimum: 0,
      description: 'จำนวนครั้งที่ซิงก์ล้มเหลวและรอซ้ำ',
      example: 0,
    },
    errorMessage: {
      type: 'string',
      nullable: true,
      description: 'ข้อความข้อผิดพลาดจากกล้องหน้าลานกรณีซิงก์ไม่สำเร็จ',
      example: null,
    },
    syncedAt: {
      type: 'string',
      format: 'date-time',
      nullable: true,
      description: 'เวลาที่กล้อง LPR ซิงก์สำเร็จ (ISO-8601 UTC)',
      example: null,
    },
    createdAt: {
      type: 'string',
      format: 'date-time',
      description: 'เวลาสร้างงานในคิว (ISO-8601 UTC)',
      example: '2026-12-31T02:58:00.000Z',
    },
    updatedAt: {
      type: 'string',
      format: 'date-time',
      description: 'เวลาปรับปรุงสถานะล่าสุด (ISO-8601 UTC)',
      example: '2026-12-31T02:58:00.000Z',
    },
  },
};

export const WHITELIST_JOBS_LIST_RESPONSE_SCHEMA: SchemaObject = {
  type: 'object',
  required: ['data'],
  properties: {
    data: {
      type: 'array',
      description: 'รายการงานซิงก์สถานะ QUEUED เรียงตามเวลาสร้างเก่าสุดไปใหม่สุด',
      items: WHITELIST_JOB_SCHEMA,
    },
  },
  example: {
    data: [
      {
        id: '9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d',
        bookingId: '3c4d5e6f-7a8b-4c9d-8e0f-1a2b3c4d5e6f',
        lotId: '11111111-1111-4111-8111-111111111101',
        plateCompact: 'กข4829',
        province: 'กรุงเทพมหานคร',
        action: 'ADD_WHITELIST',
        validFrom: '2026-12-31T03:00:00.000Z',
        validUntil: '2026-12-31T05:10:00.000Z',
        status: 'QUEUED',
        retryCount: 0,
        errorMessage: null,
        syncedAt: null,
        createdAt: '2026-12-31T02:58:00.000Z',
        updatedAt: '2026-12-31T02:58:00.000Z',
      },
    ],
  },
};

export const UPDATE_WHITELIST_JOB_BODY_SCHEMA: SchemaObject = {
  type: 'object',
  required: ['status'],
  properties: {
    status: {
      type: 'string',
      enum: ['SYNCED', 'FAILED'],
      description: 'ผลลัพธ์การอัปเดต Whitelist บนกล้อง LPR หน้าลาน',
      example: 'SYNCED',
    },
    errorMessage: {
      type: 'string',
      maxLength: 500,
      description: 'รายละเอียดข้อผิดพลาดจากกล้อง (ระบุเมื่อ status เป็น FAILED)',
      example: 'กล้อง LPR ไม่ตอบสนองภายใน 8 วินาที',
    },
  },
  example: {
    status: 'SYNCED',
  },
};

export const UPDATE_WHITELIST_JOB_RESPONSE_SCHEMA: SchemaObject = {
  type: 'object',
  required: ['id', 'status', 'retryCount', 'errorMessage', 'syncedAt'],
  properties: {
    id: {
      type: 'string',
      format: 'uuid',
      description: 'รหัสงานซิงก์ Whitelist',
      example: '9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d',
    },
    status: {
      type: 'string',
      enum: ['QUEUED', 'SYNCED', 'FAILED'],
      description: 'สถานะล่าสุดของงานซิงก์',
      example: 'SYNCED',
    },
    retryCount: {
      type: 'integer',
      minimum: 0,
      description: 'จำนวนครั้งที่เกิดความล้มเหลวสะสม',
      example: 0,
    },
    errorMessage: {
      type: 'string',
      nullable: true,
      description: 'ข้อความข้อผิดพลาด (null เมื่อซิงก์สำเร็จ)',
      example: null,
    },
    syncedAt: {
      type: 'string',
      format: 'date-time',
      nullable: true,
      description: 'เวลาที่ซิงก์เข้ากล้อง LPR สำเร็จ (ISO-8601 UTC)',
      example: '2026-12-31T02:58:02.150Z',
    },
  },
  example: {
    id: '9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d',
    status: 'SYNCED',
    retryCount: 0,
    errorMessage: null,
    syncedAt: '2026-12-31T02:58:02.150Z',
  },
};

export const LPR_CAMERA_EVENT_BODY_SCHEMA: SchemaObject = {
  type: 'object',
  required: ['eventId', 'direction', 'plateRead', 'confidence', 'capturedAt'],
  properties: {
    eventId: {
      type: 'string',
      minLength: 1,
      maxLength: 128,
      description: 'รหัสเหตุการณ์เฉพาะของกล้องใช้ป้องกันการประมวลผลซ้ำ (Idempotent)',
      example: 'cam-evt-20261231-0001',
    },
    direction: {
      type: 'string',
      enum: ['ENTRY', 'EXIT'],
      description: 'ทิศทางไม้กั้น (ENTRY = ขาเข้า, EXIT = ขาออก)',
      example: 'ENTRY',
    },
    plateRead: {
      type: 'string',
      minLength: 1,
      maxLength: 32,
      description:
        'ข้อความป้ายทะเบียนที่กล้อง LPR อ่านได้ (รองรับการจับคู่ตรงตัวและ Fuzzy 1 อักษรไทยสับสน ก/ถ/ภ, ข/ช/ซ, ค/ด/ต, ผ/พ/ฝ/ฟ)',
      example: 'กข4829',
    },
    confidence: {
      type: 'number',
      minimum: 0,
      maximum: 1,
      description: 'ค่าความมั่นใจของการอ่าน OCR จากกล้อง (0.0 - 1.0)',
      example: 0.96,
    },
    capturedAt: {
      type: 'string',
      format: 'date-time',
      description: 'เวลาที่กล้องจับภาพป้ายทะเบียน (ISO-8601 UTC)',
      example: '2026-12-31T03:05:00.000Z',
    },
    availableSlotsSnapshot: {
      type: 'integer',
      minimum: 0,
      maximum: 10000,
      description:
        'จำนวนช่องว่างล่าสุดจากเซนเซอร์หน้าลาน (ถ้าส่งมาจะอัปเดตฟีดช่องว่างสดทันทีแม้เป็นรถ Walk-in)',
      example: 17,
    },
  },
  example: {
    eventId: 'cam-evt-20261231-0001',
    direction: 'ENTRY',
    plateRead: 'กข4829',
    confidence: 0.96,
    capturedAt: '2026-12-31T03:05:00.000Z',
    availableSlotsSnapshot: 17,
  },
};

export const LPR_CAMERA_EVENT_RESPONSE_SCHEMA: SchemaObject = {
  type: 'object',
  required: ['matchedBookingId', 'allowGateOpen', 'reason'],
  properties: {
    matchedBookingId: {
      type: 'string',
      format: 'uuid',
      nullable: true,
      description: 'รหัสรายการจองที่จับคู่ได้ (null หากเป็นรถ Walk-in หรือสมาชิกเดิมของลาน)',
      example: '3c4d5e6f-7a8b-4c9d-8e0f-1a2b3c4d5e6f',
    },
    allowGateOpen: {
      type: 'boolean',
      description:
        'true เมื่อ John Hub อนุญาตเปิดไม้กั้นตามสิทธิ์ Whitelist; false เมื่อค้างชำระ Overstay หรือส่งต่อให้ระบบเดิมของลาน',
      example: true,
    },
    reason: {
      type: 'string',
      enum: ['WHITELIST_OK', 'OVERSTAY_UNPAID', 'WALK_IN_PASS_THROUGH'],
      description: 'เหตุผลการตัดสินใจของระบบ LPR',
      example: 'WHITELIST_OK',
    },
    bookingStatus: {
      type: 'string',
      enum: [
        'HOLD',
        'PAID',
        'ACTIVE_IN_LOT',
        'OVERSTAY',
        'COMPLETED',
        'EXPIRED',
        'CANCELLED',
      ],
      description: 'สถานะล่าสุดของรายการจองหลังประมวลผลเหตุการณ์ (มีเมื่อจับคู่รายการจองได้)',
      example: 'ACTIVE_IN_LOT',
    },
    matchType: {
      type: 'string',
      enum: ['EXACT', 'FUZZY', 'NONE'],
      description: 'รูปแบบการจับคู่ป้ายทะเบียน (EXACT = ตรงทุกตัว, FUZZY = เทียบอักษรไทยสับสน 1 ตำแหน่ง, NONE = ไม่พบ)',
      example: 'EXACT',
    },
  },
  example: {
    matchedBookingId: '3c4d5e6f-7a8b-4c9d-8e0f-1a2b3c4d5e6f',
    allowGateOpen: true,
    reason: 'WHITELIST_OK',
    bookingStatus: 'ACTIVE_IN_LOT',
    matchType: 'EXACT',
  },
};

export const BACKUP_VERIFICATION_BODY_SCHEMA: SchemaObject = {
  type: 'object',
  required: ['tokenOrCode', 'direction'],
  properties: {
    tokenOrCode: {
      type: 'string',
      minLength: 1,
      maxLength: 256,
      description: 'รหัสสำรอง 7 หลัก (เช่น 849-4829) หรือโทเคน Backup QR (เช่น JHBK-...)',
      example: '849-4829',
    },
    direction: {
      type: 'string',
      enum: ['ENTRY', 'EXIT'],
      description: 'ทิศทางไม้กั้นที่ต้องการยืนยันสิทธิ์สำรอง (ENTRY หรือ EXIT)',
      example: 'ENTRY',
    },
  },
  example: {
    tokenOrCode: '849-4829',
    direction: 'ENTRY',
  },
};

export const BACKUP_VERIFICATION_RESPONSE_SCHEMA: SchemaObject = {
  type: 'object',
  required: ['valid', 'bookingCode', 'plateNumber', 'allowGateOpen', 'reason'],
  properties: {
    valid: {
      type: 'boolean',
      description: 'ผลการตรวจสอบสิทธิ์สำรอง (true = ใช้งานได้และบันทึกเข้า-ออกแล้ว)',
      example: true,
    },
    bookingCode: {
      type: 'string',
      nullable: true,
      description: 'รหัสการจอง (เช่น JH-2612-849) หรือ null หากไม่พบ',
      example: 'JH-2612-849',
    },
    plateNumber: {
      type: 'string',
      nullable: true,
      description: 'ป้ายทะเบียนรถรูปแบบมาตรฐานสำหรับเจ้าหน้าที่หน้าป้อมตรวจสอบ',
      example: 'กข 4829',
    },
    allowGateOpen: {
      type: 'boolean',
      description: 'อนุญาตเปิดไม้กั้นผ่านโหมดสำรองหรือไม่',
      example: true,
    },
    reason: {
      type: 'string',
      enum: [
        'BACKUP_VERIFIED',
        'BOOKING_NOT_FOUND',
        'WRONG_LOT',
        'BOOKING_ALREADY_CLOSED',
        'BOOKING_NOT_PAID',
        'OVERSTAY_UNPAID',
        'ALREADY_ENTERED',
        'NOT_IN_LOT',
      ],
      description: 'รหัสเหตุผลการตรวจสอบสิทธิ์สำรอง',
      example: 'BACKUP_VERIFIED',
    },
  },
  example: {
    valid: true,
    bookingCode: 'JH-2612-849',
    plateNumber: 'กข 4829',
    allowGateOpen: true,
    reason: 'BACKUP_VERIFIED',
  },
};

export const SANDBOX_LPR_SYNC_BODY_SCHEMA: SchemaObject = {
  type: 'object',
  description: 'อ็อบเจกต์ว่างสำหรับสั่งซิงก์งาน Whitelist ทั้งหมดที่รออยู่ในคิวของลานนี้ทันที (โหมด Sandbox เท่านั้น)',
  additionalProperties: false,
  example: {},
};

export const SANDBOX_LPR_SYNC_RESPONSE_SCHEMA: SchemaObject = {
  type: 'object',
  required: ['syncedCount', 'jobs'],
  properties: {
    syncedCount: {
      type: 'integer',
      minimum: 0,
      description: 'จำนวนงานซิงก์ที่เปลี่ยนเป็นสถานะ SYNCED สำเร็จ',
      example: 1,
    },
    jobs: {
      type: 'array',
      description: 'รายละเอียดงานแต่ละรายการที่ซิงก์สำเร็จ',
      items: {
        type: 'object',
        required: ['id', 'status', 'syncedAt'],
        properties: {
          id: {
            type: 'string',
            format: 'uuid',
            example: '9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d',
          },
          status: {
            type: 'string',
            enum: ['QUEUED', 'SYNCED', 'FAILED'],
            example: 'SYNCED',
          },
          syncedAt: {
            type: 'string',
            format: 'date-time',
            nullable: true,
            example: '2026-12-31T02:58:05.000Z',
          },
        },
      },
    },
  },
  example: {
    syncedCount: 1,
    jobs: [
      {
        id: '9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d',
        status: 'SYNCED',
        syncedAt: '2026-12-31T02:58:05.000Z',
      },
    ],
  },
};

export const SANDBOX_TRIGGER_EVENT_BODY_SCHEMA: SchemaObject = {
  type: 'object',
  required: ['bookingId', 'direction'],
  properties: {
    bookingId: {
      type: 'string',
      format: 'uuid',
      description: 'รหัสรายการจองของผู้ใช้ปัจจุบันที่ต้องการจำลองเหตุการณ์หน้าไม้กั้น',
      example: '3c4d5e6f-7a8b-4c9d-8e0f-1a2b3c4d5e6f',
    },
    direction: {
      type: 'string',
      enum: ['ENTRY', 'EXIT'],
      description: 'ทิศทางรถจำลอง (ENTRY = ขับเข้าไม้กั้น, EXIT = ขับออกไม้กั้น)',
      example: 'ENTRY',
    },
    simulateOverstay: {
      type: 'boolean',
      default: false,
      description:
        'เมื่อ direction เป็น EXIT และกำหนดเป็น true ระบบจะจำลองเวลาขับออกเลยช่วงผ่อนผันเพื่อทดสอบโฟลว์จอดเกินเวลา (OVERSTAY)',
      example: false,
    },
  },
  example: {
    bookingId: '3c4d5e6f-7a8b-4c9d-8e0f-1a2b3c4d5e6f',
    direction: 'ENTRY',
    simulateOverstay: false,
  },
};
