import type { INestApplication } from '@nestjs/common';
import {
  DocumentBuilder,
  SwaggerModule,
  type OpenAPIObject,
} from '@nestjs/swagger';
import { BookingPaymentModule } from '../../modules/booking-payment/booking-payment.module.js';
import { DiscoveryModule } from '../../modules/discovery/discovery.module.js';
import { IdentityModule } from '../../modules/identity/identity.module.js';
import { LprSyncModule } from '../../modules/lpr-sync/lpr-sync.module.js';
import { NotificationsHistoryModule } from '../../modules/notifications-history/notifications-history.module.js';
import { VehiclesModule } from '../../modules/vehicles/vehicles.module.js';

const SWAGGER_DESCRIPTION_TH = [
  'เอกสาร REST API สำหรับระบบ **John Hub (V1 — Smart LPR Parking)** เว็บแอปค้นหาที่จอดรถว่างแบบเรียลไทม์และจองล่วงหน้าแบบ Plug-in เชื่อมต่อกล้องอ่านป้ายทะเบียน (LPR) เดิมของลานจอดรถ ใช้งานผ่านเว็บเบราว์เซอร์ได้ทันทีโดยไม่ต้องติดตั้งแอปพลิเคชัน',
  '',
  '### กลไกการยืนยันตัวตนและความปลอดภัย',
  '- **Session Cookie (`jh_session`)**: ใช้สำหรับฝั่งคนขับรถ ยืนยันตัวตนด้วยเบอร์มือถือไทย (+66) และรหัส SMS OTP 6 หลัก ผ่าน `POST /api/v1/auth/otp-requests` และ `POST /api/v1/auth/sessions` ระบบจะตั้งค่าคุกกี้แบบ `HttpOnly; SameSite=Lax; Path=/` อายุ 30 วันแบบ Sliding Expiration',
  '- **Idempotency-Key Header**: คำขอสร้างภาระทางการเงินและล็อกช่องจอด (`POST /bookings`, `POST /extensions`, `POST /overstay-payments`) บังคับส่ง Header `Idempotency-Key` เพื่อป้องกันการจองซ้อนและตัดเงินซ้ำ',
  '- **Bridge API Key (`X-Bridge-Api-Key`)**: ใช้สำหรับ Outbound Go LPR Bridge ที่รันอยู่หน้าลานจอดรถ โดยจำกัดสิทธิ์เฉพาะ `:lotId` ของแต่ละลานเท่านั้น',
  '- **PromptPay Webhook HMAC (`X-Webhook-Signature`)**: ตรวจสอบลายเซ็น HMAC-SHA256 กับ Raw Request Body แบบ Constant-time (`timingSafeEqual`) ก่อนอัปเดตสถานะชำระเงินทุกครั้ง',
  '',
  '### โครงสร้างข้อผิดพลาดมาตรฐาน (`APIError`)',
  'ทุก Endpoint คืนข้อผิดพลาดในรูปแบบเดียวกันคือ `{ "error": { "code": "...", "message": "...", "details": {} } }`',
].join('\n');

export function buildSwaggerDocument(app: INestApplication): OpenAPIObject {
  const config = new DocumentBuilder()
    .setTitle('John Hub API (V1 — Smart LPR Parking)')
    .setDescription(SWAGGER_DESCRIPTION_TH)
    .setVersion('1.0.0')
    .addTag('Identity', 'ยืนยันตัวตนด้วยเบอร์มือถือไทย (SMS OTP), เซสชัน และโปรไฟล์ผู้ใช้')
    .addTag('Vehicles', 'จัดการป้ายทะเบียนรถไทยมาตรฐาน LPR (สูงสุด 5 คัน, 77 จังหวัด, รถคันหลัก)')
    .addTag('Discovery', 'ค้นหาลานจอดรถ, ตัวกรอง 5 เงื่อนไข, แพ็กเกจราคา และฟีดช่องว่างสด (SSE)')
    .addTag('Booking & Payment', 'ล็อกช่องจอด Atomic 5 นาที, PromptPay QR, สลับรถ, ต่อเวลา, Overstay และ Webhook')
    .addTag('LPR Sync & Bridge', 'คิวซิงก์ Temporary Whitelist สำหรับ Outbound Go LPR Bridge, เหตุการณ์เข้า-ออกไม้กั้น และ Backup QR')
    .addTag('Notifications & History', 'ประวัติการจอง, สถิติประหยัดค่าจอง, ใบเสร็จ e-Receipt และการแจ้งเตือน Web/SMS/Email')
    .addTag('Sandbox (Dev Only)', 'Endpoint จำลองการจ่าย PromptPay และกล้อง LPR สำหรับทดสอบและสาธิต (ปิดอัตโนมัติใน Production)')
    .addCookieAuth(
      'jh_session',
      {
        type: 'apiKey',
        in: 'cookie',
        name: 'jh_session',
        description:
          'HttpOnly Session Cookie ที่ได้รับหลังจากยืนยันรหัส OTP ผ่าน POST /api/v1/auth/sessions',
      },
      'jh_session',
    )
    .addApiKey(
      {
        type: 'apiKey',
        name: 'X-Bridge-Api-Key',
        in: 'header',
        description:
          'API Key เฉพาะลานสำหรับ Outbound Go LPR Bridge (จำกัดสิทธิ์ตาม :lotId)',
      },
      'bridge-api-key',
    )
    .addApiKey(
      {
        type: 'apiKey',
        name: 'X-Webhook-Signature',
        in: 'header',
        description:
          'ลายเซ็น HMAC-SHA256 (hex) ของ Raw Request Body สำหรับยืนยันตัวตน PromptPay Webhook',
      },
      'webhook-signature',
    )
    .build();

  return SwaggerModule.createDocument(app, config, {
    include: [
      IdentityModule,
      VehiclesModule,
      DiscoveryModule,
      BookingPaymentModule,
      LprSyncModule,
      NotificationsHistoryModule,
    ],
  });
}

export function setupSwagger(app: INestApplication): OpenAPIObject {
  const document = buildSwaggerDocument(app);

  SwaggerModule.setup('api/docs', app, document, {
    jsonDocumentUrl: 'api/docs-json',
    yamlDocumentUrl: 'api/docs-yaml',
    customSiteTitle: 'John Hub API Docs (V1)',
    swaggerOptions: {
      persistAuthorization: true,
      docExpansion: 'list',
      filter: true,
    },
  });

  return document;
}
