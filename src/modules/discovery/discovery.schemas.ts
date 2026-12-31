import { z } from 'zod';

const emptyToUndefined = (value: unknown): unknown =>
  value === '' || value === null ? undefined : value;

const queryBoolean = () =>
  z.preprocess(
    emptyToUndefined,
    z.union([z.boolean(), z.stringbool()]).default(false),
  );

const optionalIsoDateTime = () =>
  z.preprocess(
    emptyToUndefined,
    z.iso.datetime({ offset: true }).optional(),
  );

export const SearchParkingLotsQuerySchema = z
  .object({
    q: z.preprocess(
      emptyToUndefined,
      z.string().trim().max(100).optional(),
    ),
    lat: z.preprocess(
      emptyToUndefined,
      z.coerce.number().finite().min(-90).max(90).optional(),
    ),
    lng: z.preprocess(
      emptyToUndefined,
      z.coerce.number().finite().min(-180).max(180).optional(),
    ),
    radiusKm: z.preprocess(
      emptyToUndefined,
      z.coerce.number().finite().min(0.5).max(30).default(5),
    ),
    startTime: optionalIsoDateTime(),
    endTime: optionalIsoDateTime(),
    availableOnly: queryBoolean(),
    lprOnly: queryBoolean(),
    freeBookingOnly: queryBoolean(),
    nearTransit: queryBoolean(),
    is24h: queryBoolean(),
    sortBy: z.preprocess(
      emptyToUndefined,
      z.enum(['distance', 'priceAsc', 'slotsDesc']).default('distance'),
    ),
    page: z.preprocess(
      emptyToUndefined,
      z.coerce.number().int().min(1).default(1),
    ),
    pageSize: z.preprocess(
      emptyToUndefined,
      z.coerce.number().int().min(1).max(50).default(20),
    ),
  })
  .refine((query) => (query.lat === undefined) === (query.lng === undefined), {
    message: 'ต้องระบุทั้ง lat และ lng พร้อมกัน',
    path: ['lat'],
  });

export type SearchParkingLotsQuery = z.output<
  typeof SearchParkingLotsQuerySchema
>;
export type SearchParkingLotsQueryInput = z.input<
  typeof SearchParkingLotsQuerySchema
>;

export const LotDetailQuerySchema = z
  .object({
    lat: z.preprocess(
      emptyToUndefined,
      z.coerce.number().finite().min(-90).max(90).optional(),
    ),
    lng: z.preprocess(
      emptyToUndefined,
      z.coerce.number().finite().min(-180).max(180).optional(),
    ),
  })
  .refine((query) => (query.lat === undefined) === (query.lng === undefined), {
    message: 'ต้องระบุทั้ง lat และ lng พร้อมกัน',
    path: ['lat'],
  });

export type LotDetailQuery = z.output<typeof LotDetailQuerySchema>;

export const AvailabilityStreamQuerySchema = z.object({
  lotIds: z.preprocess(
    emptyToUndefined,
    z
      .string()
      .trim()
      .max(2000)
      .transform((raw) =>
        raw
          .split(',')
          .map((item) => item.trim())
          .filter((item) => item.length > 0),
      )
      .optional(),
  ),
});

export type AvailabilityStreamQuery = z.output<
  typeof AvailabilityStreamQuerySchema
>;
