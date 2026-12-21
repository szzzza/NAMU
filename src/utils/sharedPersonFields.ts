import { normalizeVisaType } from './visaNormalizer';

export type SharedPersonEntity = 'task' | 'seeker' | 'customer';

export const SHARED_PERSON_FIELDS = [
  { key: 'name', task: 'customerName', seeker: 'name', customer: 'name' },
  { key: 'nameKor', task: 'customerNameKor', seeker: 'nameKor', customer: 'nameKor' },
  { key: 'gender', task: 'customerGender', seeker: 'gender', customer: 'gender' },
  { key: 'birthDate', task: 'customerBirthDate', seeker: 'birthDate', customer: 'birthDate' },
  { key: 'registrationNumber', task: 'registrationNumber', seeker: 'registrationNumber', customer: 'registrationNumber' },
  { key: 'passportNumber', task: 'passportNumber', seeker: 'passportNumber', customer: 'passportNumber' },
  { key: 'contact', task: 'customerContact', seeker: 'contact', customer: 'contact' },
  { key: 'email', task: 'customerEmail', seeker: 'email', customer: 'email' },
  { key: 'nationality', task: 'nationality', seeker: 'nationality', customer: 'nationality' },
  { key: 'postalCode', task: 'customerPostalCode', seeker: 'postalCode', customer: 'zipCode' },
  { key: 'address', task: 'customerAddress', seeker: 'residence', customer: 'address' },
  { key: 'addressDetail', task: 'customerAddressDetail', seeker: 'detailedResidence', customer: 'detailedAddress' },
  { key: 'visaType', task: 'visaType', seeker: 'visaType', customer: 'visaType' },
  { key: 'stayEndDate', task: 'stayEndDate', seeker: 'visaExpiryDate', customer: 'visaExpiryDate' },
] as const;

export type SharedPersonFieldDef = (typeof SHARED_PERSON_FIELDS)[number];

function normalizeSharedFieldValue(key: SharedPersonFieldDef['key'], raw: unknown): any {
  if (raw === undefined || raw === null) return undefined;
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!trimmed) return undefined;
    if (key === 'visaType') {
      return normalizeVisaType(trimmed) || trimmed;
    }
    if (key === 'gender') {
      const lower = trimmed.toLowerCase();
      if (lower === 'male' || lower === 'female') return lower;
      return undefined;
    }
    return trimmed;
  }
  return raw;
}

/**
 * Picks all 14 shared person fields from `src` (using `from` entity keys) and maps them
 * to `to` entity keys. Follows the applyIfValid rule: blank/empty new values never erase
 * non-empty existing values. Strings are trimmed and visaType is normalized.
 */
export function pickShared(
  from: SharedPersonEntity,
  to: SharedPersonEntity,
  src: any,
  existing?: any
): Record<string, any> {
  const result: Record<string, any> = {};
  if (!src && !existing) return result;

  for (const field of SHARED_PERSON_FIELDS) {
    const fromKey = field[from];
    const toKey = field[to];
    const newVal = normalizeSharedFieldValue(field.key, src?.[fromKey]);
    const existingVal = existing ? normalizeSharedFieldValue(field.key, existing?.[toKey]) : undefined;

    if (newVal !== undefined) {
      result[toKey] = newVal;
    } else if (existingVal !== undefined) {
      result[toKey] = existingVal;
    }
  }

  return result;
}
