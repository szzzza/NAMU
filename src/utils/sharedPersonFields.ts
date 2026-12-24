import { normalizeVisaType } from './visaNormalizer';
import { normalizeName } from '../lib/utils';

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
export type SharedPersonFieldKey = SharedPersonFieldDef['key'];

export type SharedPersonSyncMode =
  | 'existing-source'
  | 'new-source-existing-customer'
  | 'propagate-changed-only'
  | 'fill-empty-only';

export interface SharedPersonSyncMeta {
  mode: SharedPersonSyncMode;
  changedKeys: SharedPersonFieldKey[];
  allowClearing?: boolean;
  skipNameOverwrite?: boolean;
}

const SHARED_FIELD_BY_ENTITY_PROP: Record<SharedPersonEntity, Map<string, SharedPersonFieldKey>> = {
  task: new Map(SHARED_PERSON_FIELDS.map((f) => [f.task, f.key])),
  seeker: new Map(SHARED_PERSON_FIELDS.map((f) => [f.seeker, f.key])),
  customer: new Map(SHARED_PERSON_FIELDS.map((f) => [f.customer, f.key])),
};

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
 * Normalizes a single shared person field value to a canonical string (`""` when empty).
 */
export function normalizeSharedValueForCompare(
  key: SharedPersonFieldKey,
  raw: unknown
): string {
  const normalized = normalizeSharedFieldValue(key, raw);
  if (normalized === undefined || normalized === null) return '';
  return typeof normalized === 'string' ? normalized : String(normalized).trim();
}

/**
 * Resolves the canonical SharedPersonFieldKey for an entity-specific property name.
 */
export function getSharedFieldKeyForEntityProp(
  entity: SharedPersonEntity,
  propName: string
): SharedPersonFieldKey | null {
  return SHARED_FIELD_BY_ENTITY_PROP[entity].get(propName) ?? null;
}

/**
 * Extracts a normalized 14-field snapshot from a task, seeker, or customer record.
 */
export function extractSharedPersonSnapshot(
  entity: SharedPersonEntity,
  record: any
): Record<SharedPersonFieldKey, string> {
  const snap = {} as Record<SharedPersonFieldKey, string>;
  for (const field of SHARED_PERSON_FIELDS) {
    const prop = field[entity];
    snap[field.key] = normalizeSharedValueForCompare(field.key, record?.[prop]);
  }
  return snap;
}

/**
 * Computes which of the 14 shared fields were directly changed by the user
 * (comparing current record against the initial snapshot, plus any explicitly touched keys
 * such as gender button clicks or OCR-applied fields).
 */
export function getChangedSharedPersonKeys(
  entity: SharedPersonEntity,
  initialSnapshot: Partial<Record<SharedPersonFieldKey, unknown>> | null | undefined,
  currentRecord: any,
  touchedKeys?: Iterable<SharedPersonFieldKey>
): SharedPersonFieldKey[] {
  const touchedSet = new Set<SharedPersonFieldKey>(touchedKeys ? Array.from(touchedKeys) : []);
  const changed: SharedPersonFieldKey[] = [];

  for (const field of SHARED_PERSON_FIELDS) {
    const prevVal = normalizeSharedValueForCompare(field.key, initialSnapshot?.[field.key]);
    const nextVal = normalizeSharedValueForCompare(field.key, currentRecord?.[field[entity]]);
    if (prevVal !== nextVal || touchedSet.has(field.key)) {
      changed.push(field.key);
    }
  }

  return changed;
}

/**
 * Builds a minimal target-entity patch for the 14 shared person fields following the unified rules:
 * - Customer is the source of truth.
 * - `existing-source` (Rules 1 & 2):
 *   - Changed keys (including cleared "" except primary `name` and `gender`) update the target.
 *   - Untouched keys NEVER overwrite non-empty target values; they only fill EMPTY target fields,
 *     excluding `gender` (default form value must not auto-backfill).
 * - `new-source-existing-customer` (Rule 3):
 *   - ONLY non-empty values in `changedKeys` update the target.
 *   - Blank values never clear target values; untouched default `gender` is excluded.
 * - `propagate-changed-only` (Rule 4):
 *   - ONLY keys in `changedKeys` update the target (clearing allowed only when `allowClearing` is true).
 * - `fill-empty-only` (safe fallback when caller provides no changedKeys):
 *   - Never overwrites non-empty target values; fills empty target fields excluding `gender`.
 * - Returns ONLY fields whose value actually differs from `targetExisting` (Rule 5).
 */
export function buildSharedPersonSyncPatch(params: {
  from: SharedPersonEntity;
  to: SharedPersonEntity;
  source: any;
  targetExisting?: any;
  meta?: SharedPersonSyncMeta;
  excludeKeys?: SharedPersonFieldKey[];
}): Record<string, any> {
  const { from, to, source, targetExisting, meta, excludeKeys } = params;
  const patch: Record<string, any> = {};
  if (!source) return patch;

  const mode: SharedPersonSyncMode = meta?.mode ?? 'fill-empty-only';
  const changedSet = new Set<SharedPersonFieldKey>(meta?.changedKeys ?? []);
  const excludeSet = new Set<SharedPersonFieldKey>(excludeKeys ?? []);
  const skipNameOverwrite = Boolean(meta?.skipNameOverwrite);
  const allowClearing =
    meta?.allowClearing !== undefined
      ? meta.allowClearing
      : mode === 'existing-source';

  for (const field of SHARED_PERSON_FIELDS) {
    if (excludeSet.has(field.key)) continue;

    const fromKey = field[from];
    const toKey = field[to];
    const srcVal = normalizeSharedValueForCompare(field.key, source?.[fromKey]);
    const targetVal = normalizeSharedValueForCompare(field.key, targetExisting?.[toKey]);
    const isChanged = changedSet.has(field.key);

    if (skipNameOverwrite && (field.key === 'name' || field.key === 'nameKor')) {
      if (
        field.key === 'nameKor' &&
        (mode === 'existing-source' || mode === 'fill-empty-only') &&
        (to === 'customer' || to === 'seeker') &&
        targetVal === '' &&
        srcVal !== ''
      ) {
        patch[toKey] = srcVal;
      }
      continue;
    }

    let nextValue: string | undefined;

    if (mode === 'existing-source') {
      if (isChanged) {
        if (srcVal !== '') {
          nextValue = srcVal;
        } else if (allowClearing && field.key !== 'name' && field.key !== 'gender') {
          nextValue = '';
        }
      } else {
        // Rule 2: backfill empty target field from untouched non-empty source field,
        // excluding default gender value.
        if (field.key !== 'gender' && targetVal === '' && srcVal !== '') {
          nextValue = srcVal;
        }
      }
    } else if (mode === 'new-source-existing-customer') {
      // Rule 3: only directly entered non-empty values update existing target; blank never erases.
      if (isChanged && srcVal !== '') {
        nextValue = srcVal;
      }
    } else if (mode === 'propagate-changed-only') {
      // Rule 4: only propagate changed keys.
      if (isChanged) {
        if (srcVal !== '') {
          nextValue = srcVal;
        } else if (allowClearing && field.key !== 'name' && field.key !== 'gender') {
          nextValue = '';
        }
      }
    } else {
      // fill-empty-only: safe fallback when no changedKeys are supplied.
      if (field.key !== 'gender' && targetVal === '' && srcVal !== '') {
        nextValue = srcVal;
      }
    }

    if (nextValue === undefined) continue;
    if (nextValue === targetVal) continue;

    patch[toKey] = nextValue;
    if (to === 'customer' && field.key === 'name' && nextValue !== '') {
      const nextNormName = normalizeName(nextValue);
      const existingNormName =
        typeof targetExisting?.normalizedName === 'string'
          ? targetExisting.normalizedName
          : '';
      if (nextNormName !== existingNormName) {
        patch.normalizedName = nextNormName;
      }
    }
  }

  return patch;
}

function isFirestoreSentinel(value: unknown): boolean {
  if (!value || typeof value !== 'object') return false;
  const proto = Object.getPrototypeOf(value);
  return proto !== Object.prototype && !Array.isArray(value) && !(value instanceof Date);
}

function isEmptyScalar(value: unknown): boolean {
  if (value === undefined || value === null) return true;
  if (typeof value === 'string' && value.trim() === '') return true;
  return false;
}

function stableSerialize(value: unknown): string {
  if (value === null || value === undefined) return 'null';
  if (typeof value !== 'object') return JSON.stringify(value);
  if (value instanceof Date) return JSON.stringify(value.toISOString());
  if (Array.isArray(value)) {
    return `[${value.map((item) => stableSerialize(item)).join(',')}]`;
  }
  const obj = value as Record<string, unknown>;
  const keys = Object.keys(obj)
    .filter((k) => obj[k] !== undefined)
    .sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${stableSerialize(obj[k])}`).join(',')}}`;
}

export function areDocumentFieldValuesEqual(existingVal: unknown, nextVal: unknown): boolean {
  if (existingVal === nextVal) return true;
  if (isEmptyScalar(existingVal) && isEmptyScalar(nextVal)) return true;
  if (typeof existingVal === 'string' && typeof nextVal === 'string') {
    return existingVal.trim() === nextVal.trim();
  }
  if (
    existingVal !== null &&
    nextVal !== null &&
    typeof existingVal === 'object' &&
    typeof nextVal === 'object'
  ) {
    if (isFirestoreSentinel(existingVal) || isFirestoreSentinel(nextVal)) {
      return false;
    }
    return stableSerialize(existingVal) === stableSerialize(nextVal);
  }
  return false;
}

/**
 * Compares `candidateUpdates` against `existingDoc` and returns ONLY fields whose value
 * actually changed (Rule 5: avoid writing documents with no changed values).
 */
export function diffDocumentUpdates(
  existingDoc: Record<string, any> | null | undefined,
  candidateUpdates: Record<string, any>,
  ignoreKeys: string[] = ['updatedAt']
): Record<string, any> {
  const diff: Record<string, any> = {};
  if (!candidateUpdates) return diff;
  const ignoreSet = new Set(ignoreKeys);

  for (const [key, nextVal] of Object.entries(candidateUpdates)) {
    if (ignoreSet.has(key)) continue;
    if (nextVal === undefined) continue;
    const prevVal = existingDoc ? existingDoc[key] : undefined;
    if (!areDocumentFieldValuesEqual(prevVal, nextVal)) {
      diff[key] = nextVal;
    }
  }

  return diff;
}

/**
 * Picks all 14 shared person fields from `src` (using `from` entity keys) and maps them
 * to `to` entity keys. Follows the applyIfValid rule: blank/empty new values never erase
 * non-empty existing values. Strings are trimmed and visaType is normalized.
 *
 * Primarily used for UI form hydration and Customer -> downstream sync where Customer is the source of truth.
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
