import {
  areConfusableThaiChars,
  cleanPlateCompact,
  fuzzyMatchThaiPlate,
  parseCompactThaiPlate,
  type PlateMatchCandidate,
} from '../../src/modules/lpr-sync/fuzzy-plate-matcher.js';

function makeCandidate(
  overrides: Partial<PlateMatchCandidate> = {},
): PlateMatchCandidate {
  const start = new Date('2026-06-01T10:00:00.000Z');
  return {
    id: 'booking-1',
    plateCompact: 'กข4829',
    status: 'PAID',
    startTime: start,
    endTime: new Date(start.getTime() + 2 * 60 * 60 * 1000),
    graceUntil: new Date(start.getTime() + 20 * 60 * 1000),
    ...overrides,
  };
}

describe('fuzzyMatchThaiPlate', () => {
  const capturedAt = new Date('2026-06-01T10:05:00.000Z');

  it('normalizes and parses standard Thai license plates', () => {
    expect(cleanPlateCompact(' กข - 4829 ')).toBe('กข4829');
    expect(parseCompactThaiPlate('1กก 2345')).toEqual({
      compact: '1กก2345',
      leadingDigit: '1',
      letters: 'กก',
      digits: '2345',
    });
    expect(parseCompactThaiPlate('ABC 1234')).toBeNull();
  });

  it('identifies configured Thai OCR confusable character groups', () => {
    expect(areConfusableThaiChars('ก', 'ถ')).toBe(true);
    expect(areConfusableThaiChars('ก', 'ภ')).toBe(true);
    expect(areConfusableThaiChars('ข', 'ช')).toBe(true);
    expect(areConfusableThaiChars('ช', 'ซ')).toBe(true);
    expect(areConfusableThaiChars('ค', 'ด')).toBe(true);
    expect(areConfusableThaiChars('ด', 'ต')).toBe(true);
    expect(areConfusableThaiChars('ผ', 'พ')).toBe(true);
    expect(areConfusableThaiChars('ฝ', 'ฟ')).toBe(true);

    expect(areConfusableThaiChars('ก', 'ม')).toBe(false);
    expect(areConfusableThaiChars('ข', 'ด')).toBe(false);
  });

  it('matches exact compact plate first (ignoring spaces/hyphens)', () => {
    const exact = makeCandidate({ id: 'exact-booking', plateCompact: 'ถข4829' });
    const fuzzy = makeCandidate({ id: 'fuzzy-booking', plateCompact: 'กข4829' });

    const result = fuzzyMatchThaiPlate(
      'ถข 4829',
      [fuzzy, exact],
      'ENTRY',
      capturedAt,
    );

    expect(result).toEqual({
      candidate: exact,
      matchType: 'EXACT',
      normalizedPlateRead: 'ถข4829',
    });
  });

  it('performs controlled 1-char Thai confusable match across all 4 groups when trailing digits match', () => {
    const cases: Array<{ booked: string; read: string }> = [
      { booked: 'กข4829', read: 'ถข4829' },
      { booked: 'กข4829', read: 'ภข4829' },
      { booked: 'กข4829', read: 'กช4829' },
      { booked: 'กข4829', read: 'กซ4829' },
      { booked: 'คง1234', read: 'ดง1234' },
      { booked: 'คง1234', read: 'ตง1234' },
      { booked: 'ผก7788', read: 'พก7788' },
      { booked: 'ผก7788', read: 'ฝก7788' },
      { booked: 'ผก7788', read: 'ฟก7788' },
      { booked: '1กก2345', read: '1ถก2345' },
    ];

    for (const testCase of cases) {
      const candidate = makeCandidate({ plateCompact: testCase.booked });
      const result = fuzzyMatchThaiPlate(
        testCase.read,
        [candidate],
        'ENTRY',
        capturedAt,
      );
      expect(result?.matchType).toBe('FUZZY');
      expect(result?.candidate.id).toBe(candidate.id);
    }
  });

  it('rejects fuzzy match when trailing digits or leading digit differ', () => {
    const candidate = makeCandidate({ plateCompact: '1กข4829' });

    // Trailing digits differ
    expect(
      fuzzyMatchThaiPlate('1ถข4828', [candidate], 'ENTRY', capturedAt),
    ).toBeNull();

    // Leading digit differs
    expect(
      fuzzyMatchThaiPlate('2กข4829', [candidate], 'ENTRY', capturedAt),
    ).toBeNull();
  });

  it('rejects fuzzy match when 2 characters differ or character is non-confusable', () => {
    const candidate = makeCandidate({ plateCompact: 'กข4829' });

    // Two confusable diffs at once (ก->ถ AND ข->ช)
    expect(
      fuzzyMatchThaiPlate('ถช4829', [candidate], 'ENTRY', capturedAt),
    ).toBeNull();

    // Non-confusable letter (ก->ม)
    expect(
      fuzzyMatchThaiPlate('มข4829', [candidate], 'ENTRY', capturedAt),
    ).toBeNull();
  });

  it('enforces active time window for ENTRY and active in-lot status for EXIT', () => {
    const paidBooking = makeCandidate({
      plateCompact: 'กข4829',
      status: 'PAID',
      startTime: new Date('2026-06-01T10:00:00.000Z'),
      graceUntil: new Date('2026-06-01T10:20:00.000Z'),
    });

    // Past graceUntil -> rejected for ENTRY
    expect(
      fuzzyMatchThaiPlate(
        'กข4829',
        [paidBooking],
        'ENTRY',
        new Date('2026-06-01T10:21:00.000Z'),
      ),
    ).toBeNull();

    // Too early (> 60 mins before startTime) -> rejected for ENTRY
    expect(
      fuzzyMatchThaiPlate(
        'กข4829',
        [paidBooking],
        'ENTRY',
        new Date('2026-06-01T08:59:00.000Z'),
      ),
    ).toBeNull();

    // PAID booking cannot match EXIT
    expect(
      fuzzyMatchThaiPlate('กข4829', [paidBooking], 'EXIT', capturedAt),
    ).toBeNull();

    // ACTIVE_IN_LOT & OVERSTAY match EXIT (including fuzzy)
    const activeBooking = makeCandidate({
      id: 'active-1',
      plateCompact: 'กข4829',
      status: 'ACTIVE_IN_LOT',
    });
    expect(
      fuzzyMatchThaiPlate('ถข4829', [activeBooking], 'EXIT', capturedAt)
        ?.candidate.id,
    ).toBe('active-1');

    const overstayBooking = makeCandidate({
      id: 'overstay-1',
      plateCompact: 'กข4829',
      status: 'OVERSTAY',
    });
    expect(
      fuzzyMatchThaiPlate('กช4829', [overstayBooking], 'EXIT', capturedAt)
        ?.candidate.id,
    ).toBe('overstay-1');
  });

  it('fails safe to null when two distinct active bookings ambiguously fuzzy-match', () => {
    const c1 = makeCandidate({ id: 'b1', plateCompact: 'กข4829' });
    const c2 = makeCandidate({ id: 'b2', plateCompact: 'ถข4829' });

    expect(
      fuzzyMatchThaiPlate('ภข4829', [c1, c2], 'ENTRY', capturedAt),
    ).toBeNull();
  });
});
