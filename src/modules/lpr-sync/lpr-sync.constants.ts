import { createHash, timingSafeEqual } from 'node:crypto';
import { createSeedParkingLots } from '../discovery/discovery.seed.js';

export const LPR_SYNC_STORE = Symbol('LPR_SYNC_STORE');
export const LPR_SYNC_CLOCK = Symbol('LPR_SYNC_CLOCK');

export const BRIDGE_API_KEY_HEADER = 'x-bridge-api-key';
export const DEFAULT_EXIT_BUFFER_MINS = 10;
export const EARLY_ENTRY_TOLERANCE_MINS = 60;
export const DEFAULT_WHITELIST_BATCH_LIMIT = 20;
export const MAX_WHITELIST_BATCH_LIMIT = 100;

export function hashBridgeApiKey(rawKey: string): string {
  return createHash('sha256').update(rawKey, 'utf8').digest('hex');
}

export function safeCompareHexHashes(expectedHex: string, actualHex: string): boolean {
  const expectedBuf = Buffer.from(expectedHex, 'hex');
  const actualBuf = Buffer.from(actualHex, 'hex');
  if (expectedBuf.length === 0 || expectedBuf.length !== actualBuf.length) {
    return false;
  }
  return timingSafeEqual(expectedBuf, actualBuf);
}

export interface SeededBridgeKeyDefinition {
  lotId: string;
  slug: string;
  rawApiKey: string;
  bridgeLabel: string;
}

export function getSeededBridgeKeyForSlug(slug: string): string {
  return `jh-bridge-demo-${slug}`;
}

export function createSeedBridgeDefinitions(): SeededBridgeKeyDefinition[] {
  return createSeedParkingLots().map((lot) => ({
    lotId: lot.id,
    slug: lot.slug,
    rawApiKey: getSeededBridgeKeyForSlug(lot.slug),
    bridgeLabel: `${lot.slug}-bridge-01`,
  }));
}
