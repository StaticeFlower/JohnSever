export const VEHICLE_STORE = Symbol('VEHICLE_STORE');
export const ACTIVE_BOOKING_CHECKER = Symbol('ACTIVE_BOOKING_CHECKER');
export const VEHICLES_CLOCK = Symbol('VEHICLES_CLOCK');

export const MAX_VEHICLES_PER_USER = 5;

export type VehiclesClock = () => number;
