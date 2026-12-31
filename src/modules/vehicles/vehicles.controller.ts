import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBody,
  ApiCookieAuth,
  ApiNoContentResponse,
  ApiOperation,
  ApiParam,
  ApiResponse,
  ApiTags,
  type SchemaObject,
} from '@nestjs/swagger';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe.js';
import {
  ApiConflictError,
  ApiNotFoundError,
  ApiUnauthorizedError,
  ApiValidationError,
} from '../../common/swagger/swagger.schemas.js';
import {
  CurrentUser,
  SessionAuthGuard,
} from '../identity/guards/session-auth.guard.js';
import type { CurrentUserPayload } from '../identity/identity.schemas.js';
import {
  CreateVehicleSchema,
  UpdateVehicleSchema,
  type CreateVehicleInput,
  type UpdateVehicleInput,
} from './vehicles.schemas.js';
import { VehiclesService } from './vehicles.service.js';
import {
  asVehicleId,
  type Vehicle,
  type VehiclesListResponse,
} from './vehicles.types.js';

const VEHICLE_SCHEMA: SchemaObject = {
  type: 'object',
  required: [
    'id',
    'userId',
    'plateNumber',
    'plateCompact',
    'province',
    'vehicleType',
    'modelColor',
    'isDefault',
    'lprVerified',
    'lastUsedLotName',
    'lastUsedAt',
    'createdAt',
    'updatedAt',
  ],
  properties: {
    id: { type: 'string', format: 'uuid', description: 'รหัสรถยนต์' },
    userId: { type: 'string', format: 'uuid', description: 'รหัสผู้ใช้เจ้าของรถ' },
    plateNumber: {
      type: 'string',
      description: 'ป้ายทะเบียนรูปแบบมาตรฐานสำหรับแสดงผล (คั่นช่องว่าง 1 เคาะ)',
    },
    plateCompact: {
      type: 'string',
      description: 'ป้ายทะเบียนติดกันไร้ช่องว่างสำหรับซิงก์เข้ากล้อง LPR',
    },
    province: {
      type: 'string',
      description: 'ชื่อจังหวัดเต็มภาษาไทยตามมาตรฐานกรมการขนส่งทางบก (77 จังหวัด)',
    },
    vehicleType: {
      type: 'string',
      enum: ['SEDAN', 'SUV', 'EV'],
      description: 'ประเภทรถยนต์',
    },
    modelColor: {
      type: 'string',
      nullable: true,
      description: 'รุ่นรถและสี (ไม่บังคับ)',
    },
    isDefault: {
      type: 'boolean',
      description: 'รถคันหลักสำหรับการจองอัตโนมัติ (มีได้ 1 คันต่อบัญชี)',
    },
    lprVerified: {
      type: 'boolean',
      description: 'true เมื่อรถเคยผ่านกล้อง LPR เปิดไม้กั้นสำเร็จแล้วอย่างน้อย 1 ครั้ง',
    },
    lastUsedLotName: {
      type: 'string',
      nullable: true,
      description: 'ชื่อลานจอดรถล่าสุดที่ใช้งาน',
    },
    lastUsedAt: {
      type: 'string',
      format: 'date-time',
      nullable: true,
      description: 'เวลาที่ใช้งานล่าสุด (ISO-8601 UTC)',
    },
    createdAt: { type: 'string', format: 'date-time' },
    updatedAt: { type: 'string', format: 'date-time' },
  },
  example: {
    id: '2a14c5f8-9c6b-4d4a-9f1b-11a2b3c4d5e6',
    userId: '573752e8-d25a-4153-ba85-ef9f61ddbe56',
    plateNumber: 'กข 4829',
    plateCompact: 'กข4829',
    province: 'กรุงเทพมหานคร',
    vehicleType: 'SEDAN',
    modelColor: 'Honda Civic e:HEV • สีขาวมุก',
    isDefault: true,
    lprVerified: false,
    lastUsedLotName: null,
    lastUsedAt: null,
    createdAt: '2026-06-01T10:00:00.000Z',
    updatedAt: '2026-06-01T10:00:00.000Z',
  },
};

@ApiTags('Vehicles')
@ApiCookieAuth('jh_session')
@Controller('vehicles')
@UseGuards(SessionAuthGuard)
export class VehiclesController {
  constructor(private readonly vehiclesService: VehiclesService) {}

  @Get()
  @ApiOperation({
    summary: 'ดึงรายการป้ายทะเบียนรถทั้งหมดของผู้ใช้',
    description:
      'คืนรายการรถยนต์ที่บันทึกไว้ในบัญชีผู้ใช้ปัจจุบัน (สูงสุด 5 คัน) เรียงลำดับโดยแสดงรถคันหลัก (`isDefault: true`) เป็นรายการแรก ตามด้วยเวลาที่สร้างจากเก่าไปใหม่',
  })
  @ApiResponse({
    status: 200,
    description: 'คืนรายการรถยนต์และโควตาสูงสุดต่อบัญชี',
    schema: {
      type: 'object',
      required: ['data', 'maxVehicles'],
      properties: {
        data: {
          type: 'array',
          items: VEHICLE_SCHEMA,
        },
        maxVehicles: {
          type: 'integer',
          description: 'จำนวนรถยนต์สูงสุดที่บันทึกได้ต่อบัญชี (5 คัน)',
        },
      },
      example: {
        data: [VEHICLE_SCHEMA.example],
        maxVehicles: 5,
      },
    },
  })
  @ApiUnauthorizedError()
  list(@CurrentUser() user: CurrentUserPayload): Promise<VehiclesListResponse> {
    return this.vehiclesService.listVehicles(user.userId);
  }

  @Post()
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({
    summary: 'เพิ่มป้ายทะเบียนรถไทยใหม่เข้าบัญชี',
    description:
      'จัดรูปแบบป้ายทะเบียนไทยอัตโนมัติ (เช่น `กข-4829` -> `กข 4829` และ `กข4829`) ตรวจสอบจังหวัดทั้ง 77 จังหวัด บังคับโควตาไม่เกิน 5 คันและไม่ซ้ำ `(plateCompact, province)` หากเป็นรถคันแรกจะตั้งเป็นรถคันหลักอัตโนมัติ หรือหากส่ง `isDefault: true` จะสลับรถคันหลักแบบ Atomic',
  })
  @ApiBody({
    description: 'ข้อมูลป้ายทะเบียนรถไทยที่ต้องการบันทึก',
    schema: {
      type: 'object',
      required: ['plateNumber', 'province'],
      properties: {
        plateNumber: {
          type: 'string',
          description: 'ป้ายทะเบียนรถยนต์ส่วนบุคคลไทย เช่น กข-4829 หรือ 1กก 2345',
        },
        province: {
          type: 'string',
          description: 'ชื่อจังหวัดเต็มภาษาไทย (77 จังหวัด)',
        },
        vehicleType: {
          type: 'string',
          enum: ['SEDAN', 'SUV', 'EV'],
          default: 'SEDAN',
          description: 'ประเภทรถยนต์ (ค่าเริ่มต้น SEDAN)',
        },
        modelColor: {
          type: 'string',
          nullable: true,
          maxLength: 80,
          description: 'รุ่นรถและสี (ไม่บังคับ)',
        },
        isDefault: {
          type: 'boolean',
          description: 'ตั้งเป็นรถคันหลักสำหรับการจองอัตโนมัติหรือไม่',
        },
      },
      example: {
        plateNumber: 'กข-4829',
        province: 'กรุงเทพมหานคร',
        vehicleType: 'SEDAN',
        modelColor: 'Honda Civic e:HEV • สีขาวมุก',
        isDefault: true,
      },
    },
  })
  @ApiResponse({
    status: 201,
    description: 'บันทึกรถยนต์สำเร็จ',
    schema: VEHICLE_SCHEMA,
  })
  @ApiUnauthorizedError()
  @ApiConflictError(
    'VEHICLE_DUPLICATE',
    'ป้ายทะเบียน กข 4829 กรุงเทพมหานคร มีอยู่ในบัญชีของคุณแล้ว',
    'ป้ายทะเบียนและจังหวัดซ้ำกับรถที่มีอยู่ในบัญชี (409)',
  )
  @ApiValidationError(
    'บันทึกป้ายทะเบียนรถได้สูงสุด 5 คันต่อบัญชี กรุณาลบคันเดิมก่อนเพิ่มใหม่',
    'ข้อมูลป้ายทะเบียน/จังหวัดไม่ถูกต้อง หรือครบโควตาสูงสุด 5 คัน (`VEHICLE_LIMIT_REACHED`) (422)',
    { maxVehicles: 5 },
  )
  create(
    @CurrentUser() user: CurrentUserPayload,
    @Body(new ZodValidationPipe(CreateVehicleSchema))
    body: CreateVehicleInput,
  ): Promise<Vehicle> {
    return this.vehiclesService.createVehicle(user.userId, body);
  }

  @Patch(':vehicleId')
  @ApiOperation({
    summary: 'แก้ไขข้อมูลรถยนต์หรือสลับเป็นรถคันหลัก',
    description:
      'อัปเดตป้ายทะเบียน จังหวัด ประเภทรถ รุ่น/สี หรือส่ง `isDefault: true` เพื่อเลื่อนรถคันนี้เป็นรถคันหลักแบบ Atomic (ตรวจสอบความเป็นเจ้าของรถทุกครั้ง)',
  })
  @ApiParam({
    name: 'vehicleId',
    description: 'รหัสรถยนต์ (UUID) ที่ต้องการแก้ไข',
    example: '2a14c5f8-9c6b-4d4a-9f1b-11a2b3c4d5e6',
  })
  @ApiBody({
    description: 'ฟิลด์ที่ต้องการแก้ไขของรถยนต์',
    schema: {
      type: 'object',
      properties: {
        plateNumber: { type: 'string', description: 'ป้ายทะเบียนใหม่' },
        province: { type: 'string', description: 'จังหวัดใหม่ (77 จังหวัด)' },
        vehicleType: { type: 'string', enum: ['SEDAN', 'SUV', 'EV'] },
        modelColor: { type: 'string', nullable: true, maxLength: 80 },
        isDefault: {
          type: 'boolean',
          description: 'ส่ง true เพื่อตั้งเป็นรถคันหลัก',
        },
      },
      example: {
        modelColor: 'Honda Civic e:HEV • สีดำ',
        isDefault: true,
      },
    },
  })
  @ApiResponse({
    status: 200,
    description: 'อัปเดตข้อมูลรถยนต์สำเร็จ',
    schema: VEHICLE_SCHEMA,
  })
  @ApiUnauthorizedError()
  @ApiNotFoundError(
    'VEHICLE_NOT_FOUND',
    'ไม่พบข้อมูลรถยนต์ที่ระบุ',
    'ไม่พบรถยนต์หรือรถยนต์ไม่ได้เป็นของผู้ใช้ปัจจุบัน (404)',
  )
  @ApiConflictError(
    'VEHICLE_DUPLICATE',
    'ป้ายทะเบียน กข 4829 กรุงเทพมหานคร มีอยู่ในบัญชีของคุณแล้ว',
    'ป้ายทะเบียนและจังหวัดซ้ำกับรถคันอื่นในบัญชี (409)',
  )
  @ApiValidationError()
  update(
    @CurrentUser() user: CurrentUserPayload,
    @Param('vehicleId') vehicleId: string,
    @Body(new ZodValidationPipe(UpdateVehicleSchema))
    body: UpdateVehicleInput,
  ): Promise<Vehicle> {
    return this.vehiclesService.updateVehicle(
      user.userId,
      asVehicleId(vehicleId),
      body,
    );
  }

  @Delete(':vehicleId')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({
    summary: 'ลบป้ายทะเบียนรถออกจากบัญชี',
    description:
      'ลบรถยนต์ออกจากบัญชีแบบ Idempotent หากลบรถคันหลักระบบจะเลื่อนรถที่บันทึกไว้ก่อนหน้าเป็นรถคันหลักโดยอัตโนมัติ แต่จะบล็อกด้วย `409 VEHICLE_HAS_ACTIVE_BOOKING` หากรถคันนี้มีการจองสถานะ `HOLD`, `PAID`, `ACTIVE_IN_LOT` หรือ `OVERSTAY` อยู่',
  })
  @ApiParam({
    name: 'vehicleId',
    description: 'รหัสรถยนต์ (UUID) ที่ต้องการลบ',
    example: '2a14c5f8-9c6b-4d4a-9f1b-11a2b3c4d5e6',
  })
  @ApiNoContentResponse({
    description: 'ลบรถยนต์สำเร็จหรือไม่มีข้อมูลอยู่แล้ว (204 No Content)',
  })
  @ApiUnauthorizedError()
  @ApiConflictError(
    'VEHICLE_HAS_ACTIVE_BOOKING',
    'ไม่สามารถลบรถคันนี้ได้ เนื่องจากกำลังมีการจองที่ยังไม่เสร็จสิ้น',
    'รถคันนี้มีการจองที่ยังไม่เสร็จสิ้น (409)',
  )
  remove(
    @CurrentUser() user: CurrentUserPayload,
    @Param('vehicleId') vehicleId: string,
  ): Promise<void> {
    return this.vehiclesService.deleteVehicle(
      user.userId,
      asVehicleId(vehicleId),
    );
  }
}
