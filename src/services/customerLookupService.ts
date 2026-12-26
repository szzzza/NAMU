import {
  collection,
  doc,
  getDoc,
  getDocs,
  query,
  where,
  limit,
} from 'firebase/firestore';
import { db } from '../firebase';
import type { Customer, Task } from '../types';
import { fetchOwnTasksForCurrentUser, isOwnTaskScope } from '../utils/scopedFirestoreQuery';
import {
  cleanAlphaNum,
  cleanDigits,
  findExistingCustomer,
  normalizeContactDigits,
  type CustomerMatchCandidate,
} from '../utils/customerMatcher';

/**
 * Generates deduplicated lookup variants for a registration number (with & without hyphen).
 */
export function buildRegistrationNumberVariants(value?: string | null): string[] {
  const raw = (value || '').trim();
  const compact = cleanAlphaNum(raw);
  if (!compact || compact.length < 7) return [];

  const set = new Set<string>();
  if (raw) set.add(raw);
  set.add(compact);
  set.add(compact.toLowerCase());

  // Korean 13-digit RRN / Alien Registration Number: 900101-5123456
  if (compact.length === 13 && /^\d{13}$/.test(compact)) {
    const front = compact.slice(0, 6);
    const back = compact.slice(6);
    set.add(`${front}-${back}`);
    set.add(`${front} ${back}`);
  }

  // Fallback: remove hyphens/spaces from raw
  const noHyphen = raw.replace(/[-\s]/g, '');
  if (noHyphen) {
    set.add(noHyphen);
    set.add(noHyphen.toUpperCase());
  }

  return Array.from(set).slice(0, 30);
}

/**
 * Generates deduplicated lookup variants for a passport number.
 */
export function buildPassportNumberVariants(value?: string | null): string[] {
  const raw = (value || '').trim();
  const compact = cleanAlphaNum(raw);
  if (!compact || compact.length < 6) return [];

  const set = new Set<string>();
  if (raw) set.add(raw);
  set.add(compact);
  set.add(compact.toLowerCase());

  const noSpaces = raw.replace(/[-\s]/g, '');
  if (noSpaces) {
    set.add(noSpaces);
    set.add(noSpaces.toUpperCase());
  }

  return Array.from(set).slice(0, 30);
}

/**
 * Generates deduplicated lookup variants for a phone number (with & without hyphens, spaces, +82).
 */
export function buildContactVariants(value?: string | null): string[] {
  const raw = (value || '').trim();
  const digits = normalizeContactDigits(raw);
  const rawDigits = cleanDigits(raw);
  if (!digits || digits.length < 8) return [];

  const set = new Set<string>();
  if (raw) set.add(raw);
  if (rawDigits) set.add(rawDigits);
  set.add(digits);

  // Common Korean mobile format: 010-1234-5678 / 010-123-4567
  if (digits.startsWith('01') && digits.length === 11) {
    set.add(`${digits.slice(0, 3)}-${digits.slice(3, 7)}-${digits.slice(7)}`);
    set.add(`${digits.slice(0, 3)} ${digits.slice(3, 7)} ${digits.slice(7)}`);
    set.add(`+82${digits.slice(1)}`);
    set.add(`+82 ${digits.slice(1, 3)}-${digits.slice(3, 7)}-${digits.slice(7)}`);
    set.add(`+82-${digits.slice(1, 3)}-${digits.slice(3, 7)}-${digits.slice(7)}`);
    set.add(`82${digits.slice(1)}`);
  } else if (digits.startsWith('01') && digits.length === 10) {
    set.add(`${digits.slice(0, 3)}-${digits.slice(3, 6)}-${digits.slice(6)}`);
    set.add(`${digits.slice(0, 3)} ${digits.slice(3, 6)} ${digits.slice(6)}`);
  } else if (digits.startsWith('02') && digits.length === 10) {
    set.add(`02-${digits.slice(2, 6)}-${digits.slice(6)}`);
  } else if (digits.startsWith('02') && digits.length === 9) {
    set.add(`02-${digits.slice(2, 5)}-${digits.slice(5)}`);
  } else if (digits.length === 10) {
    set.add(`${digits.slice(0, 3)}-${digits.slice(3, 6)}-${digits.slice(6)}`);
  } else if (digits.length === 11) {
    set.add(`${digits.slice(0, 3)}-${digits.slice(3, 7)}-${digits.slice(7)}`);
  }

  // Raw with hyphens stripped
  const stripped = raw.replace(/[-\s]/g, '');
  if (stripped) set.add(stripped);

  return Array.from(set).slice(0, 30);
}

/**
 * Checks whether a customer document has been merged into another customer.
 */
export function isMergedCustomer(customer: any): boolean {
  return Boolean(customer && typeof customer.mergedInto === 'string' && customer.mergedInto.trim().length > 0);
}

/**
 * Direct Firestore duplicate customer lookup using indexed `where(..., 'in', variants)` queries
 * (NO full collection scan).
 *
 * Order:
 *   1. Direct `customerId` (follows `mergedInto` pointer if merged)
 *   2. `registrationNumber` (with/without hyphen variants)
 *   3. `passportNumber` (uppercase/lowercase/compact variants)
 *   4. `contact` (hyphen/space/+82 variants)
 *
 * Final match decision uses existing `findExistingCustomer()` from `utils/customerMatcher`.
 * Name-only matches are NEVER automatically merged.
 *
 * IMPORTANT: If any Firestore query fails (network/permission/offline), this throws an Error
 * so callers MUST abort saving and NEVER create a duplicate customer.
 */
export async function lookupExistingCustomerInFirestore(
  candidate: CustomerMatchCandidate
): Promise<Customer | null> {
  const customersCol = collection(db, 'customers');

  try {
    // 1. Direct ID lookup (follow mergedInto if already merged)
    const directId = (candidate.customerId || '').trim();
    if (directId) {
      const directSnap = await getDoc(doc(db, 'customers', directId));
      if (directSnap.exists()) {
        const directData = { id: directSnap.id, ...directSnap.data() } as Customer;
        if (isMergedCustomer(directData)) {
          const targetId = String((directData as any).mergedInto).trim();
          if (targetId && targetId !== directId) {
            const targetSnap = await getDoc(doc(db, 'customers', targetId));
            if (targetSnap.exists()) {
              const targetData = { id: targetSnap.id, ...targetSnap.data() } as Customer;
              if (!isMergedCustomer(targetData)) {
                return targetData;
              }
            }
          }
        } else {
          return directData;
        }
      }
    }

    const collectedById = new Map<string, Customer>();
    const addDocs = (docs: Array<{ id: string; data: () => any }>) => {
      for (const d of docs) {
        if (collectedById.has(d.id)) continue;
        const data = { id: d.id, ...d.data() } as Customer;
        if (!isMergedCustomer(data)) {
          collectedById.set(d.id, data);
        }
      }
    };

    // 2. Registration Number query (highest confidence)
    const regVariants = buildRegistrationNumberVariants(candidate.registrationNumber);
    if (regVariants.length > 0) {
      const regSnap = await getDocs(
        query(customersCol, where('registrationNumber', 'in', regVariants), limit(15))
      );
      addDocs(regSnap.docs);
      const regMatch = findExistingCustomer(
        { ...candidate, customerId: undefined },
        Array.from(collectedById.values())
      );
      if (regMatch) return regMatch;
    }

    // 3. Passport Number query
    const passportVariants = buildPassportNumberVariants(candidate.passportNumber);
    if (passportVariants.length > 0) {
      const passportSnap = await getDocs(
        query(customersCol, where('passportNumber', 'in', passportVariants), limit(15))
      );
      addDocs(passportSnap.docs);
      const passMatch = findExistingCustomer(
        { ...candidate, customerId: undefined },
        Array.from(collectedById.values())
      );
      if (passMatch) return passMatch;
    }

    // 4. Contact query (hyphen / space / +82 variants)
    const contactVariants = buildContactVariants(candidate.contact);
    if (contactVariants.length > 0) {
      const contactSnap = await getDocs(
        query(customersCol, where('contact', 'in', contactVariants), limit(25))
      );
      addDocs(contactSnap.docs);
      const contactMatch = findExistingCustomer(
        { ...candidate, customerId: undefined },
        Array.from(collectedById.values())
      );
      if (contactMatch) return contactMatch;
    }

    return null;
  } catch (err: any) {
    const reason = err?.message || String(err);
    const wrapped = new Error(
      `기존 고객 중복 확인에 실패하여 저장을 중단했습니다. 네트워크 상태를 확인한 뒤 다시 시도해 주세요. (${reason})`
    );
    (wrapped as any).cause = err;
    throw wrapped;
  }
}

/**
 * Direct Firestore lookup of a task by serialNumber (used for legacy Excel restore without doc ID).
 */
export async function lookupTaskBySerialNumberInFirestore(
  serialNumber?: string | null
): Promise<Task | null> {
  const cleaned = (serialNumber || '').trim();
  if (!cleaned) return null;

  if (isOwnTaskScope()) {
    const ownTasks = await fetchOwnTasksForCurrentUser();
    const matched = ownTasks.find((t) => String(t.data.serialNumber || '').trim() === cleaned);
    return matched ? matched.data : null;
  }

  const snap = await getDocs(
    query(collection(db, 'tasks'), where('serialNumber', '==', cleaned), limit(5))
  );
  if (snap.empty) return null;
  const first = snap.docs[0];
  return { id: first.id, ...first.data() } as Task;
}

/**
 * Helper to sanitize a Firestore doc ID string from Excel cell values.
 */
export function extractExcelDocId(row: Record<string, any>): string {
  const raw = row?.__docId ?? row?.id ?? row?.docId ?? '';
  return typeof raw === 'string' || typeof raw === 'number' ? String(raw).trim() : '';
}
