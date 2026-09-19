import { VisaType } from '../types';

/**
 * Normalizes a raw visa string (e.g., "E9", "E74R", "e-9", "E 9", "E-9(비전문취업)")
 * to match the official `code` registered in settings/visa_types (e.g., "E-9", "E-7-4R").
 */
export function normalizeVisaType(
  rawInput: string | undefined | null,
  visaTypes?: VisaType[]
): string {
  if (!rawInput) return '';
  const trimmed = String(rawInput).trim();
  if (!trimmed) return '';

  // 0. Retrieve cached visa types from localStorage if not explicitly supplied
  let availableTypes = visaTypes;
  if (!availableTypes || availableTypes.length === 0) {
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        const cached = localStorage.getItem('cached_visa_types');
        if (cached) {
          availableTypes = JSON.parse(cached);
        }
      }
    } catch {
      // Ignore localStorage errors in SSR or test contexts
    }
  }

  // 1. Direct case-insensitive code match (e.g. "E-9" === "E-9")
  if (availableTypes && availableTypes.length > 0) {
    const directCodeMatch = availableTypes.find(
      (v) => v.code && v.code.toLowerCase() === trimmed.toLowerCase()
    );
    if (directCodeMatch) return directCodeMatch.code;
  }

  // 2. Alphanumeric stripped match:
  // e.g., "E9" -> "E9", "E-9" -> "E9"
  // e.g., "E74R" -> "E74R", "E-7-4R" -> "E74R"
  // e.g., "E7-4R" -> "E74R"
  const cleanInput = trimmed.toUpperCase().replace(/[^A-Z0-9]/g, '');

  if (availableTypes && availableTypes.length > 0 && cleanInput.length > 0) {
    // 2a. Exact match on stripped code
    const strippedMatch = availableTypes.find((v) => {
      const cleanCode = (v.code || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
      return cleanCode.length > 0 && cleanCode === cleanInput;
    });
    if (strippedMatch) return strippedMatch.code;

    // 2b. Match by visa name (e.g. "비전문취업", "E-9 (비전문취업)")
    const nameMatch = availableTypes.find((v) => {
      if (!v.name) return false;
      const cleanName = v.name.trim().toLowerCase();
      const lowerInput = trimmed.toLowerCase();
      return (
        cleanName === lowerInput ||
        (cleanName.length >= 2 && lowerInput.includes(cleanName))
      );
    });
    if (nameMatch) return nameMatch.code;

    // 2c. Check if cleanInput matches start of cleanCode or vice versa if cleanInput is standard
    // (e.g. "E9비자" -> cleanInput "E9" + "비자")
    const prefixMatch = availableTypes.find((v) => {
      const cleanCode = (v.code || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
      return cleanCode.length > 0 && cleanInput.startsWith(cleanCode);
    });
    if (prefixMatch) return prefixMatch.code;
  }

  // 3. Fallback standard patterns if visaTypes doesn't have it or not yet loaded:
  const upperTrimmed = trimmed.toUpperCase().replace(/\s+/g, '');

  if (/^E[-_]?9$/i.test(upperTrimmed)) return 'E-9';
  if (/^E[-_]?7[-_]?4[-_]?R$/i.test(upperTrimmed)) return 'E-7-4R';
  if (/^E[-_]?7[-_]?4$/i.test(upperTrimmed)) return 'E-7-4';
  if (/^E[-_]?7[-_]?1$/i.test(upperTrimmed)) return 'E-7-1';
  if (/^E[-_]?7[-_]?2$/i.test(upperTrimmed)) return 'E-7-2';
  if (/^E[-_]?7[-_]?3$/i.test(upperTrimmed)) return 'E-7-3';
  if (/^E[-_]?7$/i.test(upperTrimmed)) return 'E-7';
  if (/^D[-_]?2$/i.test(upperTrimmed)) return 'D-2';
  if (/^D[-_]?4$/i.test(upperTrimmed)) return 'D-4';
  if (/^D[-_]?10[-_]?1$/i.test(upperTrimmed)) return 'D-10-1';
  if (/^D[-_]?10$/i.test(upperTrimmed)) return 'D-10';
  if (/^F[-_]?2[-_]?R$/i.test(upperTrimmed)) return 'F-2-R';
  if (/^F[-_]?2[-_]?7$/i.test(upperTrimmed)) return 'F-2-7';
  if (/^F[-_]?2$/i.test(upperTrimmed)) return 'F-2';
  if (/^F[-_]?4$/i.test(upperTrimmed)) return 'F-4';
  if (/^F[-_]?5$/i.test(upperTrimmed)) return 'F-5';
  if (/^F[-_]?6$/i.test(upperTrimmed)) return 'F-6';
  if (/^H[-_]?2$/i.test(upperTrimmed)) return 'H-2';
  if (/^C[-_]?3$/i.test(upperTrimmed)) return 'C-3';
  if (/^C[-_]?4$/i.test(upperTrimmed)) return 'C-4';
  if (/^G[-_]?1$/i.test(upperTrimmed)) return 'G-1';

  // Generic Letter + Number format: e.g. E9 -> E-9, D2 -> D-2, H2 -> H-2
  const genericMatch = upperTrimmed.match(/^([A-Z])(\d+)([A-Z]?)$/);
  if (genericMatch) {
    const letter = genericMatch[1];
    const number = genericMatch[2];
    const suffix = genericMatch[3];
    return suffix ? `${letter}-${number}-${suffix}` : `${letter}-${number}`;
  }

  return trimmed;
}
