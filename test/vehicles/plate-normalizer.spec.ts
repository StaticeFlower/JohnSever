import { normalizeThaiPlate } from '../../src/modules/vehicles/plate-normalizer.js';
import {
  isThaiProvince,
  THAI_PROVINCES,
} from '../../src/modules/vehicles/thai-provinces.js';
import {
  CreateVehicleSchema,
  UpdateVehicleSchema,
} from '../../src/modules/vehicles/vehicles.schemas.js';

describe('normalizeThaiPlate', () => {
  it.each([
    ['กข4829', { display: 'กข 4829', compact: 'กข4829' }],
    ['กข-4829', { display: 'กข 4829', compact: 'กข4829' }],
    ['กข 4829', { display: 'กข 4829', compact: 'กข4829' }],
    [' 1กก   2345 ', { display: '1กก 2345', compact: '1กก2345' }],
    ['ฆฉ·9102', { display: 'ฆฉ 9102', compact: 'ฆฉ9102' }],
    ['9ขค.7', { display: '9ขค 7', compact: '9ขค7' }],
    ['ก 1', { display: 'ก 1', compact: 'ก1' }],
    ['กขค-9999', { display: 'กขค 9999', compact: 'กขค9999' }],
  ])('normalizes valid Thai plate "%s"', (raw, expected) => {
    expect(normalizeThaiPlate(raw)).toEqual(expected);
  });

  it.each([
    'ABC 1234',
    '1234',
    'กข',
    '0กก 1234',
    'กข 12345',
    'กขคฆ 1234',
    'กข 4829!',
    '12กก 4829',
    '',
    '   ',
  ])('rejects invalid Thai plate "%s"', (raw) => {
    expect(normalizeThaiPlate(raw)).toBeNull();
  });
});

describe('THAI_PROVINCES', () => {
  it('contains all 77 unique official provinces of Thailand', () => {
    expect(THAI_PROVINCES).toHaveLength(77);
    expect(new Set(THAI_PROVINCES).size).toBe(77);
    expect(isThaiProvince('กรุงเทพมหานคร')).toBe(true);
    expect(isThaiProvince('บึงกาฬ')).toBe(true);
    expect(isThaiProvince('เชียงใหม่')).toBe(true);
    expect(isThaiProvince('ภูเก็ต')).toBe(true);
    expect(isThaiProvince('อุบลราชธานี')).toBe(true);
    expect(isThaiProvince('กทม')).toBe(false);
    expect(isThaiProvince('Bangkok')).toBe(false);
    expect(isThaiProvince('')).toBe(false);
  });
});

describe('Vehicle Zod schemas', () => {
  it('validates and defaults CreateVehicleSchema fields', () => {
    expect(
      CreateVehicleSchema.parse({
        plateNumber: 'กข-4829',
        province: 'กรุงเทพมหานคร',
      }),
    ).toEqual({
      plateNumber: 'กข-4829',
      province: 'กรุงเทพมหานคร',
      vehicleType: 'SEDAN',
      modelColor: null,
    });

    expect(
      CreateVehicleSchema.parse({
        plateNumber: '1กก 2345',
        province: 'นนทบุรี',
        vehicleType: 'EV',
        modelColor: '   ',
        isDefault: true,
      }),
    ).toEqual({
      plateNumber: '1กก 2345',
      province: 'นนทบุรี',
      vehicleType: 'EV',
      modelColor: null,
      isDefault: true,
    });
  });

  it('rejects invalid province, invalid plate, and oversized modelColor', () => {
    expect(
      CreateVehicleSchema.safeParse({
        plateNumber: 'กข 4829',
        province: 'กรุงเทพ',
      }).success,
    ).toBe(false);

    expect(
      CreateVehicleSchema.safeParse({
        plateNumber: 'ABC 1234',
        province: 'กรุงเทพมหานคร',
      }).success,
    ).toBe(false);

    expect(
      UpdateVehicleSchema.safeParse({
        modelColor: 'x'.repeat(81),
      }).success,
    ).toBe(false);
  });
});
