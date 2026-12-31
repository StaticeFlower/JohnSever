import type { SchemaObject } from '@nestjs/swagger';
import { PAGINATION_SCHEMA } from '../../common/swagger/swagger.schemas.js';

export const BOOKING_HISTORY_ITEM_SCHEMA: SchemaObject = {
  type: 'object',
  required: [
    'id',
    'bookingCode',
    'lotId',
    'lotName',
    'areaName',
    'lotAreaName',
    'zoneLabel',
    'vehicleId',
    'plateSnapshot',
    'plateNumber',
    'plateCompact',
    'province',
    'packageType',
    'startTime',
    'endTime',
    'enteredAt',
    'exitedAt',
    'baseAmount',
    'bookingFee',
    'extendedAmount',
    'overstayAmount',
    'totalAmount',
    'durationHours',
    'status',
    'hasReceipt',
    'receiptNumber',
    'createdAt',
  ],
  properties: {
    id: {
      type: 'string',
      format: 'uuid',
      description: 'รหัสอ้างอิงรายการจอง (Booking ID)',
      example: '8c5a8b60-2c1e-4b92-a3f0-1d4e9a7c2b10',
    },
    bookingCode: {
      type: 'string',
      description: 'รหัสการจองสำหรับแสดงให้ผู้ใช้และเจ้าหน้าที่ลาน',
      example: 'JH-2612-849',
    },
    lotId: {
      type: 'string',
      description: 'รหัสลานจอดรถ',
      example: 'lot-silom-park-tower',
    },
    lotName: {
      type: 'string',
      description: 'ชื่อลานจอดรถ',
      example: 'อาคารสีลม พาร์ค ทาวเวอร์',
    },
    areaName: {
      type: 'string',
      description: 'ย่านหรือจุดสังเกตของลานจอด',
      example: 'สีลม • ใกล้ BTS ศาลาแดง',
    },
    lotAreaName: {
      type: 'string',
      description: 'ย่านหรือจุดสังเกตของลานจอด (ฟิลด์คู่ขนานเพื่อความเข้ากันได้)',
      example: 'สีลม • ใกล้ BTS ศาลาแดง',
    },
    zoneLabel: {
      type: 'string',
      description: 'โซนจอดรถที่รับประกันสิทธิ์',
      example: 'โซน B ชั้น 2',
    },
    vehicleId: {
      type: 'string',
      format: 'uuid',
      description: 'รหัสรถยนต์ที่ใช้จอง',
      example: '4b1d9c20-7e83-4a51-91f2-3c6d8e1a4b20',
    },
    plateSnapshot: {
      type: 'string',
      description: 'ป้ายทะเบียนรถ ณ เวลาที่จอง',
      example: 'กข 4829',
    },
    plateNumber: {
      type: 'string',
      description: 'ป้ายทะเบียนรถรูปแบบแสดงผล',
      example: 'กข 4829',
    },
    plateCompact: {
      type: 'string',
      description: 'ป้ายทะเบียนรถแบบตัดช่องว่างสำหรับกล้อง LPR',
      example: 'กข4829',
    },
    province: {
      type: 'string',
      description: 'จังหวัดของป้ายทะเบียนรถ',
      example: 'กรุงเทพมหานคร',
    },
    packageType: {
      type: 'string',
      enum: ['HOURS_2', 'HOURS_3', 'DAY_PASS'],
      description: 'แพ็กเกจระยะเวลาจอดรถที่เลือก',
      example: 'HOURS_2',
    },
    startTime: {
      type: 'string',
      format: 'date-time',
      description: 'เวลาเริ่มสิทธิ์จอด (ISO-8601 UTC)',
      example: '2026-12-30T03:00:00.000Z',
    },
    endTime: {
      type: 'string',
      format: 'date-time',
      description: 'เวลาสิ้นสุดสิทธิ์จอด (รวมเวลาที่ต่อเพิ่มแล้ว, ISO-8601 UTC)',
      example: '2026-12-30T06:00:00.000Z',
    },
    enteredAt: {
      type: 'string',
      format: 'date-time',
      nullable: true,
      description: 'เวลาที่รถขับผ่านไม้กั้นขาเข้า (null หากยังไม่เข้าลาน)',
      example: '2026-12-30T03:05:00.000Z',
    },
    exitedAt: {
      type: 'string',
      format: 'date-time',
      nullable: true,
      description: 'เวลาที่รถขับผ่านไม้กั้นขาออก (null หากยังไม่ออกจากลาน)',
      example: '2026-12-30T05:52:00.000Z',
    },
    baseAmount: {
      type: 'integer',
      description: 'ค่าจอดรถแพ็กเกจเริ่มต้น (บาท)',
      example: 60,
    },
    bookingFee: {
      type: 'integer',
      description: 'ค่าธรรมเนียมการจอง (บาท — ฟรี 0 บาท)',
      example: 0,
    },
    extendedAmount: {
      type: 'integer',
      description: 'ค่าต่อเวลาจอดเพิ่มเติมสะสม (บาท)',
      example: 30,
    },
    overstayAmount: {
      type: 'integer',
      description: 'ค่าจอดเกินเวลาที่ชำระแล้ว (บาท)',
      example: 0,
    },
    totalAmount: {
      type: 'integer',
      description: 'ยอดชำระรวมสุทธิ (บาท)',
      example: 90,
    },
    durationHours: {
      type: 'number',
      description: 'จำนวนชั่วโมงจอดรวม (รวมชั่วโมงที่ต่อเวลา)',
      example: 3,
    },
    status: {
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
      description: 'สถานะปัจจุบันของการจอง',
      example: 'COMPLETED',
    },
    hasReceipt: {
      type: 'boolean',
      description: 'ระบุว่ามีใบเสร็จอิเล็กทรอนิกส์ให้เปิดดูได้หรือไม่',
      example: true,
    },
    receiptNumber: {
      type: 'string',
      nullable: true,
      description: 'เลขที่ใบเสร็จอิเล็กทรอนิกส์ (RCP-YYYYMM-XXXXX)',
      example: 'RCP-202612-00001',
    },
    createdAt: {
      type: 'string',
      format: 'date-time',
      description: 'เวลาสร้างรายการจอง (ISO-8601 UTC)',
      example: '2026-12-30T02:50:00.000Z',
    },
  },
};

export const BOOKING_HISTORY_PAGINATED_RESPONSE_SCHEMA: SchemaObject = {
  type: 'object',
  required: ['data', 'pagination'],
  properties: {
    data: {
      type: 'array',
      description: 'รายการประวัติการจองเรียงจากใหม่ไปเก่า',
      items: BOOKING_HISTORY_ITEM_SCHEMA,
    },
    pagination: PAGINATION_SCHEMA,
  },
  example: {
    data: [
      {
        id: '8c5a8b60-2c1e-4b92-a3f0-1d4e9a7c2b10',
        bookingCode: 'JH-2612-849',
        lotId: 'lot-silom-park-tower',
        lotName: 'อาคารสีลม พาร์ค ทาวเวอร์',
        areaName: 'สีลม • ใกล้ BTS ศาลาแดง',
        lotAreaName: 'สีลม • ใกล้ BTS ศาลาแดง',
        zoneLabel: 'โซน B ชั้น 2',
        vehicleId: '4b1d9c20-7e83-4a51-91f2-3c6d8e1a4b20',
        plateSnapshot: 'กข 4829',
        plateNumber: 'กข 4829',
        plateCompact: 'กข4829',
        province: 'กรุงเทพมหานคร',
        packageType: 'HOURS_2',
        startTime: '2026-12-30T03:00:00.000Z',
        endTime: '2026-12-30T06:00:00.000Z',
        enteredAt: '2026-12-30T03:05:00.000Z',
        exitedAt: '2026-12-30T05:52:00.000Z',
        baseAmount: 60,
        bookingFee: 0,
        extendedAmount: 30,
        overstayAmount: 0,
        totalAmount: 90,
        durationHours: 3,
        status: 'COMPLETED',
        hasReceipt: true,
        receiptNumber: 'RCP-202612-00001',
        createdAt: '2026-12-30T02:50:00.000Z',
      },
    ],
    pagination: {
      page: 1,
      pageSize: 20,
      totalItems: 1,
      totalPages: 1,
    },
  },
};

export const PARKING_SUMMARY_RESPONSE_SCHEMA: SchemaObject = {
  type: 'object',
  required: [
    'totalBookings',
    'estimatedFeeSavedThb',
    'totalHoursParked',
    'benchmarkBookingFeeThb',
  ],
  properties: {
    totalBookings: {
      type: 'integer',
      minimum: 0,
      description:
        'จำนวนการจองที่ชำระเงินสำเร็จแล้วทั้งหมด (สถานะ PAID, ACTIVE_IN_LOT, OVERSTAY, COMPLETED)',
      example: 4,
    },
    estimatedFeeSavedThb: {
      type: 'integer',
      minimum: 0,
      description:
        'ค่าธรรมเนียมการจองที่ประหยัดได้โดยประมาณ (คำนวณจาก totalBookings × 30 บาท/ครั้ง)',
      example: 120,
    },
    totalHoursParked: {
      type: 'number',
      minimum: 0,
      description:
        'ผลรวมชั่วโมงจอดรถทั้งหมด (รวมชั่วโมงแพ็กเกจเริ่มต้นและชั่วโมงที่ต่อเวลา)',
      example: 10,
    },
    benchmarkBookingFeeThb: {
      type: 'integer',
      description:
        'อัตราอ้างอิงค่าธรรมเนียมการจองในตลาดที่ใช้คำนวณอย่างโปร่งใส (30 บาท/ครั้ง)',
      example: 30,
    },
  },
  example: {
    totalBookings: 4,
    estimatedFeeSavedThb: 120,
    totalHoursParked: 10,
    benchmarkBookingFeeThb: 30,
  },
};

export const RECEIPT_ITEM_SCHEMA: SchemaObject = {
  type: 'object',
  required: ['type', 'label', 'amount', 'paidAt', 'providerRef'],
  properties: {
    type: {
      type: 'string',
      enum: ['INITIAL', 'EXTEND', 'OVERSTAY'],
      description: 'ประเภทรายการชำระเงิน',
      example: 'INITIAL',
    },
    label: {
      type: 'string',
      description: 'คำอธิบายรายการชำระเงินภาษาไทย',
      example: 'ค่าจอดรถแพ็กเกจ 2 ชม. (ฟรีค่าจอง)',
    },
    amount: {
      type: 'integer',
      description: 'จำนวนเงินของรายการนี้ (บาท)',
      example: 60,
    },
    paidAt: {
      type: 'string',
      format: 'date-time',
      nullable: true,
      description: 'เวลาที่ชำระเงินรายการนี้สำเร็จ (ISO-8601 UTC)',
      example: '2026-12-30T02:51:00.000Z',
    },
    providerRef: {
      type: 'string',
      nullable: true,
      description: 'เลขอ้างอิงธุรกรรมจากผู้ให้บริการ PromptPay',
      example: 'PP-20261230-84901',
    },
  },
};

export const RECEIPT_RESPONSE_SCHEMA: SchemaObject = {
  type: 'object',
  required: [
    'id',
    'receiptNumber',
    'bookingId',
    'bookingCode',
    'lotId',
    'lotName',
    'areaName',
    'zoneLabel',
    'plateNumber',
    'province',
    'startTime',
    'endTime',
    'lineItems',
    'bookingFee',
    'totalAmount',
    'paymentMethod',
    'issuedAt',
    'updatedAt',
  ],
  properties: {
    id: {
      type: 'string',
      format: 'uuid',
      description: 'รหัสอ้างอิงใบเสร็จ (Receipt ID)',
      example: '3e2f4a10-9c8d-4e7b-b2a1-5f6c7d8e9a01',
    },
    receiptNumber: {
      type: 'string',
      description: 'เลขที่ใบเสร็จอิเล็กทรอนิกส์รูปแบบ RCP-YYYYMM-XXXXX',
      example: 'RCP-202612-00001',
    },
    bookingId: {
      type: 'string',
      format: 'uuid',
      description: 'รหัสอ้างอิงรายการจอง',
      example: '8c5a8b60-2c1e-4b92-a3f0-1d4e9a7c2b10',
    },
    bookingCode: {
      type: 'string',
      description: 'รหัสการจอง',
      example: 'JH-2612-849',
    },
    lotId: {
      type: 'string',
      description: 'รหัสลานจอดรถ',
      example: 'lot-silom-park-tower',
    },
    lotName: {
      type: 'string',
      description: 'ชื่อลานจอดรถ',
      example: 'อาคารสีลม พาร์ค ทาวเวอร์',
    },
    areaName: {
      type: 'string',
      description: 'ย่านหรือจุดสังเกตของลานจอด',
      example: 'สีลม • ใกล้ BTS ศาลาแดง',
    },
    zoneLabel: {
      type: 'string',
      description: 'โซนที่จอดรถ',
      example: 'โซน B ชั้น 2',
    },
    plateNumber: {
      type: 'string',
      description: 'ป้ายทะเบียนรถ',
      example: 'กข 4829',
    },
    province: {
      type: 'string',
      description: 'จังหวัดของป้ายทะเบียนรถ',
      example: 'กรุงเทพมหานคร',
    },
    startTime: {
      type: 'string',
      format: 'date-time',
      description: 'เวลาเริ่มจอด (ISO-8601 UTC)',
      example: '2026-12-30T03:00:00.000Z',
    },
    endTime: {
      type: 'string',
      format: 'date-time',
      description: 'เวลาสิ้นสุดจอด (ISO-8601 UTC)',
      example: '2026-12-30T06:00:00.000Z',
    },
    lineItems: {
      type: 'array',
      description: 'รายการชำระเงินแยกตามประเภท (INITIAL / EXTEND / OVERSTAY)',
      items: RECEIPT_ITEM_SCHEMA,
    },
    bookingFee: {
      type: 'integer',
      description: 'ค่าธรรมเนียมการจอง (ฟรี 0 บาท)',
      example: 0,
    },
    totalAmount: {
      type: 'integer',
      description: 'ยอดชำระรวมสุทธิทั้งหมด (บาท)',
      example: 90,
    },
    paymentMethod: {
      type: 'string',
      description: 'ช่องทางการชำระเงิน',
      example: 'Thai QR PromptPay',
    },
    issuedAt: {
      type: 'string',
      format: 'date-time',
      description: 'เวลาออกใบเสร็จครั้งแรก (ISO-8601 UTC)',
      example: '2026-12-30T02:51:00.000Z',
    },
    updatedAt: {
      type: 'string',
      format: 'date-time',
      description: 'เวลาอัปเดตใบเสร็จล่าสุดเมื่อมีการต่อเวลาหรือชำระค่าจอดเกินเวลา',
      example: '2026-12-30T04:15:00.000Z',
    },
  },
  example: {
    id: '3e2f4a10-9c8d-4e7b-b2a1-5f6c7d8e9a01',
    receiptNumber: 'RCP-202612-00001',
    bookingId: '8c5a8b60-2c1e-4b92-a3f0-1d4e9a7c2b10',
    bookingCode: 'JH-2612-849',
    lotId: 'lot-silom-park-tower',
    lotName: 'อาคารสีลม พาร์ค ทาวเวอร์',
    areaName: 'สีลม • ใกล้ BTS ศาลาแดง',
    zoneLabel: 'โซน B ชั้น 2',
    plateNumber: 'กข 4829',
    province: 'กรุงเทพมหานคร',
    startTime: '2026-12-30T03:00:00.000Z',
    endTime: '2026-12-30T06:00:00.000Z',
    lineItems: [
      {
        type: 'INITIAL',
        label: 'ค่าจอดรถแพ็กเกจ 2 ชม. (ฟรีค่าจอง)',
        amount: 60,
        paidAt: '2026-12-30T02:51:00.000Z',
        providerRef: 'PP-20261230-84901',
      },
      {
        type: 'EXTEND',
        label: 'ต่อเวลาจอด (+1 ชม.)',
        amount: 30,
        paidAt: '2026-12-30T04:15:00.000Z',
        providerRef: 'PP-20261230-84902',
      },
    ],
    bookingFee: 0,
    totalAmount: 90,
    paymentMethod: 'Thai QR PromptPay',
    issuedAt: '2026-12-30T02:51:00.000Z',
    updatedAt: '2026-12-30T04:15:00.000Z',
  },
};

export const NOTIFICATION_PREFERENCES_SCHEMA: SchemaObject = {
  type: 'object',
  required: ['notifyPreExpirySms', 'notifyOverstaySms', 'notifyReceiptEmail'],
  properties: {
    notifyPreExpirySms: {
      type: 'boolean',
      description: 'เปิด-ปิด SMS แจ้งเตือนก่อนหมดเวลาจอด 15 นาที',
      example: true,
    },
    notifyOverstaySms: {
      type: 'boolean',
      description:
        'เปิด-ปิด SMS แจ้งเตือนทันทีพร้อมลิงก์จ่าย PromptPay เมื่อจอดเกินเวลา',
      example: true,
    },
    notifyReceiptEmail: {
      type: 'boolean',
      description: 'เปิด-ปิดการส่งใบเสร็จรับเงินอิเล็กทรอนิกส์ทางอีเมลอัตโนมัติ',
      example: true,
    },
  },
  example: {
    notifyPreExpirySms: true,
    notifyOverstaySms: true,
    notifyReceiptEmail: true,
  },
};

export const UPDATE_NOTIFICATION_PREFERENCES_BODY_SCHEMA: SchemaObject = {
  type: 'object',
  additionalProperties: false,
  properties: {
    notifyPreExpirySms: {
      type: 'boolean',
      description: 'เปิด-ปิด SMS แจ้งเตือนก่อนหมดเวลาจอด 15 นาที',
      example: true,
    },
    notifyOverstaySms: {
      type: 'boolean',
      description:
        'เปิด-ปิด SMS แจ้งเตือนทันทีพร้อมลิงก์จ่าย PromptPay เมื่อจอดเกินเวลา',
      example: true,
    },
    notifyReceiptEmail: {
      type: 'boolean',
      description: 'เปิด-ปิดการส่งใบเสร็จรับเงินอิเล็กทรอนิกส์ทางอีเมลอัตโนมัติ',
      example: false,
    },
  },
  example: {
    notifyPreExpirySms: true,
    notifyOverstaySms: true,
    notifyReceiptEmail: false,
  },
};

export const NOTIFICATION_LOG_ITEM_SCHEMA: SchemaObject = {
  type: 'object',
  required: [
    'id',
    'bookingId',
    'channel',
    'eventType',
    'recipient',
    'payloadText',
    'status',
    'sentAt',
    'createdAt',
  ],
  properties: {
    id: {
      type: 'string',
      format: 'uuid',
      description: 'รหัสอ้างอิงบันทึกการแจ้งเตือน',
      example: '7f9e1d20-5a4b-4c3d-8e2f-1a0b9c8d7e6f',
    },
    bookingId: {
      type: 'string',
      format: 'uuid',
      description: 'รหัสอ้างอิงรายการจองที่เกี่ยวข้อง',
      example: '8c5a8b60-2c1e-4b92-a3f0-1d4e9a7c2b10',
    },
    channel: {
      type: 'string',
      enum: ['SMS', 'WEB', 'EMAIL'],
      description: 'ช่องทางการแจ้งเตือน',
      example: 'SMS',
    },
    eventType: {
      type: 'string',
      enum: ['PRE_EXPIRY_15M', 'OVERSTAY_ALERT', 'PAYMENT_RECEIPT'],
      description: 'ประเภทเหตุการณ์แจ้งเตือน',
      example: 'PRE_EXPIRY_15M',
    },
    recipient: {
      type: 'string',
      description:
        'ปลายทางผู้รับแบบปกปิดข้อมูลส่วนตัว (เช่น 081-xxx-5678 หรือ so***@example.com)',
      example: '081-xxx-5678',
    },
    payloadText: {
      type: 'string',
      description: 'ข้อความแจ้งเตือนที่ส่งให้ผู้ใช้',
      example:
        'เตือนก่อนหมดเวลา 15 นาที: ทะเบียน กข 4829 ที่ อาคารสีลม พาร์ค ทาวเวอร์ จะครบกำหนดเวลา 12:00 น. กดต่อเวลาได้ที่ /bookings/8c5a8b60-2c1e-4b92-a3f0-1d4e9a7c2b10',
    },
    status: {
      type: 'string',
      enum: ['SENT', 'SKIPPED_BY_PREF', 'FAILED'],
      description: 'สถานะการส่งแจ้งเตือน',
      example: 'SENT',
    },
    sentAt: {
      type: 'string',
      format: 'date-time',
      nullable: true,
      description: 'เวลาที่ส่งสำเร็จ (null หากข้ามตามตั้งค่าหรือส่งไม่สำเร็จ)',
      example: '2026-12-30T04:45:00.000Z',
    },
    createdAt: {
      type: 'string',
      format: 'date-time',
      description: 'เวลาที่บันทึกเหตุการณ์แจ้งเตือน (ISO-8601 UTC)',
      example: '2026-12-30T04:45:00.000Z',
    },
  },
};

export const NOTIFICATION_LOG_LIST_RESPONSE_SCHEMA: SchemaObject = {
  type: 'object',
  required: ['data'],
  properties: {
    data: {
      type: 'array',
      description: 'รายการบันทึกการแจ้งเตือนล่าสุด (เรียงจากใหม่ไปเก่า)',
      items: NOTIFICATION_LOG_ITEM_SCHEMA,
    },
  },
  example: {
    data: [
      {
        id: '7f9e1d20-5a4b-4c3d-8e2f-1a0b9c8d7e6f',
        bookingId: '8c5a8b60-2c1e-4b92-a3f0-1d4e9a7c2b10',
        channel: 'SMS',
        eventType: 'PRE_EXPIRY_15M',
        recipient: '081-xxx-5678',
        payloadText:
          'เตือนก่อนหมดเวลา 15 นาที: ทะเบียน กข 4829 ที่ อาคารสีลม พาร์ค ทาวเวอร์ จะครบกำหนดเวลา 12:00 น. กดต่อเวลาได้ที่ /bookings/8c5a8b60-2c1e-4b92-a3f0-1d4e9a7c2b10',
        status: 'SENT',
        sentAt: '2026-12-30T04:45:00.000Z',
        createdAt: '2026-12-30T04:45:00.000Z',
      },
      {
        id: '2a1b3c4d-6e7f-4890-9a1b-2c3d4e5f6a7b',
        bookingId: '8c5a8b60-2c1e-4b92-a3f0-1d4e9a7c2b10',
        channel: 'EMAIL',
        eventType: 'PAYMENT_RECEIPT',
        recipient: 'so***@example.com',
        payloadText:
          'ใบเสร็จรับเงินอิเล็กทรอนิกส์เลขที่ RCP-202612-00001 (ชำระค่าจอดรถ) การจอง #JH-2612-849 ที่ อาคารสีลม พาร์ค ทาวเวอร์ ทะเบียน กข 4829 ยอดรวมสุทธิ 60 บาท',
        status: 'SENT',
        sentAt: '2026-12-30T02:51:00.000Z',
        createdAt: '2026-12-30T02:51:00.000Z',
      },
    ],
  },
};
