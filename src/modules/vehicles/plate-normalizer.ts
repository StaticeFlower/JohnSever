const THAI_PLATE_REGEX = /^([1-9]?[ก-ฮ]{1,3})(\d{1,4})$/;

export interface NormalizedThaiPlate {
  display: string;
  compact: string;
}

export function normalizeThaiPlate(raw: string): NormalizedThaiPlate | null {
  const cleaned = raw.trim().replace(/[\s\-·.]/g, '');
  const match = cleaned.match(THAI_PLATE_REGEX);
  if (!match) {
    return null;
  }

  const [, prefix, digits] = match;
  return {
    display: `${prefix} ${digits}`,
    compact: `${prefix}${digits}`,
  };
}
