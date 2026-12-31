import { EARLY_ENTRY_TOLERANCE_MINS } from './lpr-sync.constants.js';
import type { LprGateDirection, PlateMatchType } from './lpr-sync.types.js';

const COMPACT_THAI_PLATE_REGEX = /^([1-9]?)([ก-ฮ]{1,3})(\d{1,4})$/;

/**
 * Controlled Thai LPR OCR confusable character groups.
 * Fuzzy fallback only triggers when:
 *  - trailing digits match identically
 *  - leading numeric digit (if any) matches identically
 *  - letter prefix length matches and differs at exactly 1 position within one group below
 *  - candidate booking is inside its active gate window
 */
export const THAI_OCR_CONFUSABLE_GROUPS: ReadonlyArray<ReadonlySet<string>> = [
  new Set(['ก', 'ถ', 'ภ']),
  new Set(['ข', 'ช', 'ซ']),
  new Set(['ค', 'ด', 'ต']),
  new Set(['ผ', 'พ', 'ฝ', 'ฟ']),
];

export interface ParsedThaiPlate {
  compact: string;
  leadingDigit: string;
  letters: string;
  digits: string;
}

export interface PlateMatchCandidate {
  id: string;
  plateCompact: string;
  status: string;
  startTime: Date;
  endTime: Date;
  graceUntil: Date;
}

export interface FuzzyPlateMatchResult {
  candidate: PlateMatchCandidate;
  matchType: Exclude<PlateMatchType, 'NONE'>;
  normalizedPlateRead: string;
}

export function cleanPlateCompact(raw: string): string {
  return raw.trim().replace(/[\s\-·.]/g, '');
}

export function parseCompactThaiPlate(raw: string): ParsedThaiPlate | null {
  const compact = cleanPlateCompact(raw);
  const match = compact.match(COMPACT_THAI_PLATE_REGEX);
  if (!match) {
    return null;
  }

  const [, leadingDigit, letters, digits] = match;
  return {
    compact,
    leadingDigit,
    letters,
    digits,
  };
}

export function areConfusableThaiChars(a: string, b: string): boolean {
  if (a === b) {
    return true;
  }
  return THAI_OCR_CONFUSABLE_GROUPS.some(
    (group) => group.has(a) && group.has(b),
  );
}

export function isCandidateWithinGateWindow(
  candidate: PlateMatchCandidate,
  direction: LprGateDirection,
  capturedAt: Date,
): boolean {
  if (direction === 'ENTRY') {
    if (candidate.status !== 'PAID') {
      return false;
    }
    const earliestEntryMs =
      candidate.startTime.getTime() - EARLY_ENTRY_TOLERANCE_MINS * 60_000;
    const graceDeadlineMs = candidate.graceUntil.getTime();
    const capturedMs = capturedAt.getTime();
    return capturedMs >= earliestEntryMs && capturedMs <= graceDeadlineMs;
  }

  // EXIT: any vehicle currently recorded inside the lot (including OVERSTAY) is eligible.
  return candidate.status === 'ACTIVE_IN_LOT' || candidate.status === 'OVERSTAY';
}

function isControlledSingleCharFuzzyMatch(
  read: ParsedThaiPlate,
  candidate: ParsedThaiPlate,
): boolean {
  if (read.digits !== candidate.digits) {
    return false;
  }
  if (read.leadingDigit !== candidate.leadingDigit) {
    return false;
  }

  const readChars = Array.from(read.letters);
  const candChars = Array.from(candidate.letters);
  if (readChars.length !== candChars.length) {
    return false;
  }

  let diffCount = 0;
  for (let i = 0; i < readChars.length; i += 1) {
    if (readChars[i] === candChars[i]) {
      continue;
    }
    if (!areConfusableThaiChars(readChars[i], candChars[i])) {
      return false;
    }
    diffCount += 1;
    if (diffCount > 1) {
      return false;
    }
  }

  return diffCount === 1;
}

/**
 * Matches a camera OCR plate read against candidate bookings for a lot:
 * 1. Filters to candidates within the active gate window for `direction` at `capturedAt`.
 * 2. Exact compact plate match always takes priority.
 * 3. Controlled 1-char Thai OCR confusable match only if unambiguous and trailing digits match identically.
 */
export function fuzzyMatchThaiPlate(
  plateRead: string,
  candidates: readonly PlateMatchCandidate[],
  direction: LprGateDirection,
  capturedAt: Date,
): FuzzyPlateMatchResult | null {
  const cleanedRead = cleanPlateCompact(plateRead);
  if (cleanedRead.length === 0) {
    return null;
  }

  const eligible = candidates.filter((candidate) =>
    isCandidateWithinGateWindow(candidate, direction, capturedAt),
  );
  if (eligible.length === 0) {
    return null;
  }

  // 1. Exact compact match always wins
  const exactMatch = eligible.find(
    (candidate) => cleanPlateCompact(candidate.plateCompact) === cleanedRead,
  );
  if (exactMatch) {
    return {
      candidate: exactMatch,
      matchType: 'EXACT',
      normalizedPlateRead: cleanedRead,
    };
  }

  // 2. Controlled 1-character Thai OCR confusable fallback
  const parsedRead = parseCompactThaiPlate(cleanedRead);
  if (!parsedRead) {
    return null;
  }

  const fuzzyMatches: PlateMatchCandidate[] = [];
  for (const candidate of eligible) {
    const parsedCandidate = parseCompactThaiPlate(candidate.plateCompact);
    if (!parsedCandidate) {
      continue;
    }
    if (isControlledSingleCharFuzzyMatch(parsedRead, parsedCandidate)) {
      fuzzyMatches.push(candidate);
    }
  }

  // Fail-safe: if multiple active bookings match equally, refuse to guess.
  if (fuzzyMatches.length !== 1) {
    return null;
  }

  return {
    candidate: fuzzyMatches[0],
    matchType: 'FUZZY',
    normalizedPlateRead: cleanedRead,
  };
}
