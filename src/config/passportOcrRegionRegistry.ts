import { NormalizedRectangle, PassportOcrRegionKey } from "../types/passportOcrRegions";

const PASSPORT_OCR_REGIONS: Record<PassportOcrRegionKey, NormalizedRectangle> = {
  mrz: { x: 0.0, y: 0.65, width: 1.0, height: 0.35 },
  labelAndDate: { x: 0.54, y: 0.34, width: 0.43, height: 0.23 },
  narrowRow: { x: 0.59, y: 0.42, width: 0.36, height: 0.13 },
  expanded: { x: 0.48, y: 0.27, width: 0.51, height: 0.39 },
};

/**
 * Validates a normalized rectangle to ensure it fits perfectly within bounds (0 to 1).
 */
export function validateNormalizedRectangle(rect: NormalizedRectangle): boolean {
  const EPSILON = 1e-9;
  return (
    rect.x >= 0 &&
    rect.y >= 0 &&
    rect.width > 0 &&
    rect.height > 0 &&
    rect.x + rect.width <= 1 + EPSILON &&
    rect.y + rect.height <= 1 + EPSILON
  );
}

// Freeze the underlying constants defensively to prevent runtime mutations
Object.freeze(PASSPORT_OCR_REGIONS);
for (const key of Object.keys(PASSPORT_OCR_REGIONS) as PassportOcrRegionKey[]) {
  Object.freeze(PASSPORT_OCR_REGIONS[key]);
}

/**
 * Safely accesses a copy of the requested Passport OCR region's normalized rectangle.
 * Validates the region bounds before returning.
 * If validation fails or region doesn't exist, throws an error.
 */
export function getPassportOcrRegion(key: PassportOcrRegionKey): NormalizedRectangle {
  const rect = PASSPORT_OCR_REGIONS[key];
  if (!rect) {
    throw new Error(`Passport OCR region key "${key}" not found in registry.`);
  }

  if (!validateNormalizedRectangle(rect)) {
    throw new Error(`Passport OCR region "${key}" has invalid normalized bounds.`);
  }

  // Defensively copy to prevent callers from mutating the registry
  return {
    x: rect.x,
    y: rect.y,
    width: rect.width,
    height: rect.height,
  };
}
