import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  updateDoc,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../firebase';
import {
  ImmigrationOfficeType,
  WorkContact,
  WorkContactCategory,
  WorkContactJurisdiction,
  WorkContactPhone,
} from '../types';
import { normalizeSido } from '../utils/immigrationJurisdictionUtils';

const COLLECTION_NAME = 'work_contacts';

type CacheListener = (contacts: WorkContact[]) => void;

let cachedContacts: WorkContact[] | null = null;
let inflightFetch: Promise<WorkContact[]> | null = null;
const listeners = new Set<CacheListener>();

function sortContacts(items: WorkContact[]): WorkContact[] {
  return [...items].sort((a, b) => {
    const nameCompare = (a.organizationName || '').localeCompare(
      b.organizationName || '',
      'ko'
    );
    if (nameCompare !== 0) return nameCompare;
    return (a.department || '').localeCompare(b.department || '', 'ko');
  });
}

function notifyListeners() {
  if (!cachedContacts) return;
  const snapshot = [...cachedContacts];
  listeners.forEach((cb) => {
    try {
      cb(snapshot);
    } catch (e) {
      console.error('[workContactsService] listener error:', e);
    }
  });
}

export function subscribeWorkContactsCache(listener: CacheListener): () => void {
  listeners.add(listener);
  if (cachedContacts) {
    listener([...cachedContacts]);
  }
  return () => {
    listeners.delete(listener);
  };
}

export function getCachedWorkContacts(): WorkContact[] | null {
  return cachedContacts ? [...cachedContacts] : null;
}

export function clearWorkContactsCache(): void {
  cachedContacts = null;
  inflightFetch = null;
}

export interface WorkContactInput {
  category: WorkContactCategory;
  organizationName: string;
  department?: string;
  duties?: string;
  address?: string;
  memo?: string;
  phones: WorkContactPhone[];
  officeType?: ImmigrationOfficeType;
  jurisdictions?: WorkContactJurisdiction[];
  agencyCounterDays?: string;
  agencyCounterHours?: string;
  agencyCounterNote?: string;
}

function normalizeCategory(raw: any): WorkContactCategory {
  if (raw === 'immigration') return 'immigration';
  if (raw === 'jobcenter') return 'jobcenter';
  return 'government';
}

function sanitizeWorkContactPayload(
  input: WorkContactInput,
  actorUid: string,
  isCreate: boolean,
  existingCreatedAt?: string,
  existingCreatedById?: string
): Omit<WorkContact, 'id'> {
  const now = new Date().toISOString();
  const category: WorkContactCategory = normalizeCategory(input.category);

  const cleanPhones: WorkContactPhone[] = (input.phones || [])
    .map((p) => ({
      label: String(p.label || '').trim().slice(0, 60),
      number: String(p.number || '').trim().slice(0, 60),
    }))
    .filter((p) => p.number.length > 0)
    .slice(0, 30);

  const hasJurisdictions = category === 'immigration' || category === 'jobcenter';
  const cleanJurisdictions: WorkContactJurisdiction[] = hasJurisdictions
    ? (input.jurisdictions || [])
        .map((j) => ({
          sido: normalizeSido(j.sido).slice(0, 40),
          sigungu: String(j.sigungu || '').trim().slice(0, 60),
        }))
        .filter((j) => j.sido.length > 0)
        .slice(0, 200)
    : [];

  const allowedOfficeTypes: ImmigrationOfficeType[] = ['', '청', '사무소', '출장소'];
  const officeType: ImmigrationOfficeType =
    category === 'immigration' &&
    input.officeType &&
    allowedOfficeTypes.includes(input.officeType)
      ? input.officeType
      : '';

  return {
    category,
    organizationName: String(input.organizationName || '').trim().slice(0, 150),
    department: String(input.department || '').trim().slice(0, 150),
    duties: String(input.duties || '').trim().slice(0, 500),
    address: String(input.address || '').trim().slice(0, 300),
    memo: String(input.memo || '').trim().slice(0, 2000),
    phones: cleanPhones,
    officeType,
    jurisdictions: cleanJurisdictions,
    agencyCounterDays:
      category === 'immigration'
        ? String(input.agencyCounterDays || '').trim().slice(0, 60)
        : '',
    agencyCounterHours:
      category === 'immigration'
        ? String(input.agencyCounterHours || '').trim().slice(0, 60)
        : '',
    agencyCounterNote:
      category === 'immigration'
        ? String(input.agencyCounterNote || '').trim().slice(0, 200)
        : '',
    createdAt: isCreate ? now : existingCreatedAt || now,
    updatedAt: now,
    createdById: isCreate ? actorUid : existingCreatedById || actorUid,
    updatedById: actorUid,
  };
}

/**
 * Reads work_contacts from Firestore once (no realtime onSnapshot listener)
 * and caches the result in memory to minimize Firestore read costs.
 */
export async function fetchWorkContacts(options?: {
  forceRefresh?: boolean;
}): Promise<WorkContact[]> {
  if (!options?.forceRefresh && cachedContacts !== null) {
    return [...cachedContacts];
  }

  if (!options?.forceRefresh && inflightFetch) {
    return inflightFetch;
  }

  inflightFetch = (async () => {
    try {
      const snapshot = await getDocs(collection(db, COLLECTION_NAME));
      const list: WorkContact[] = snapshot.docs.map((d) => {
        const data = d.data() as Omit<WorkContact, 'id'>;
        return {
          id: d.id,
          category: normalizeCategory(data.category),
          organizationName: data.organizationName || '',
          department: data.department || '',
          duties: data.duties || '',
          address: data.address || '',
          memo: data.memo || '',
          phones: Array.isArray(data.phones) ? data.phones : [],
          officeType: data.officeType || '',
          jurisdictions: Array.isArray(data.jurisdictions) ? data.jurisdictions : [],
          agencyCounterDays: data.agencyCounterDays || '',
          agencyCounterHours: data.agencyCounterHours || '',
          agencyCounterNote: data.agencyCounterNote || '',
          createdAt: data.createdAt,
          updatedAt: data.updatedAt,
          createdById: data.createdById,
          updatedById: data.updatedById,
        };
      });
      cachedContacts = sortContacts(list);
      notifyListeners();
      return [...cachedContacts];
    } catch (error) {
      handleFirestoreError(error, OperationType.LIST, COLLECTION_NAME);
      throw error;
    } finally {
      inflightFetch = null;
    }
  })();

  return inflightFetch;
}

export async function createWorkContact(
  input: WorkContactInput,
  actorUid: string
): Promise<WorkContact> {
  const payload = sanitizeWorkContactPayload(input, actorUid, true);
  try {
    const docRef = await addDoc(collection(db, COLLECTION_NAME), payload);
    const created: WorkContact = { id: docRef.id, ...payload };
    cachedContacts = sortContacts([...(cachedContacts || []), created]);
    notifyListeners();
    return created;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, COLLECTION_NAME);
    throw error;
  }
}

export async function updateWorkContact(
  id: string,
  input: WorkContactInput,
  actorUid: string
): Promise<WorkContact> {
  const existing = (cachedContacts || []).find((c) => c.id === id);
  const payload = sanitizeWorkContactPayload(
    input,
    actorUid,
    false,
    existing?.createdAt,
    existing?.createdById
  );
  try {
    await updateDoc(doc(db, COLLECTION_NAME, id), payload as Record<string, any>);
    const updated: WorkContact = { id, ...payload };
    const prev = cachedContacts || [];
    const existsInCache = prev.some((c) => c.id === id);
    cachedContacts = sortContacts(
      existsInCache
        ? prev.map((c) => (c.id === id ? updated : c))
        : [...prev, updated]
    );
    notifyListeners();
    return updated;
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `${COLLECTION_NAME}/${id}`);
    throw error;
  }
}

export async function deleteWorkContact(id: string): Promise<void> {
  try {
    await deleteDoc(doc(db, COLLECTION_NAME, id));
    if (cachedContacts) {
      cachedContacts = cachedContacts.filter((c) => c.id !== id);
      notifyListeners();
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `${COLLECTION_NAME}/${id}`);
    throw error;
  }
}

export interface BatchUpsertItem {
  action: 'create' | 'update';
  targetId?: string;
  input: WorkContactInput;
}

export async function batchUpsertWorkContacts(
  items: BatchUpsertItem[],
  actorUid: string
): Promise<{ created: number; updated: number }> {
  let createdCount = 0;
  let updatedCount = 0;

  // Ensure cache is loaded before mutating
  if (cachedContacts === null) {
    await fetchWorkContacts();
  }

  const nextMap = new Map<string, WorkContact>(
    (cachedContacts || []).map((c) => [c.id, c])
  );

  for (const item of items) {
    if (item.action === 'update' && item.targetId) {
      const existing = nextMap.get(item.targetId);
      const payload = sanitizeWorkContactPayload(
        item.input,
        actorUid,
        false,
        existing?.createdAt,
        existing?.createdById
      );
      try {
        await updateDoc(
          doc(db, COLLECTION_NAME, item.targetId),
          payload as Record<string, any>
        );
        nextMap.set(item.targetId, { id: item.targetId, ...payload });
        updatedCount += 1;
      } catch (error) {
        handleFirestoreError(
          error,
          OperationType.UPDATE,
          `${COLLECTION_NAME}/${item.targetId}`
        );
        throw error;
      }
    } else {
      const payload = sanitizeWorkContactPayload(item.input, actorUid, true);
      try {
        const docRef = await addDoc(collection(db, COLLECTION_NAME), payload);
        nextMap.set(docRef.id, { id: docRef.id, ...payload });
        createdCount += 1;
      } catch (error) {
        handleFirestoreError(error, OperationType.CREATE, COLLECTION_NAME);
        throw error;
      }
    }
  }

  cachedContacts = sortContacts(Array.from(nextMap.values()));
  notifyListeners();

  return { created: createdCount, updated: updatedCount };
}

const jobAddressCache = new Map<string, string>();

/**
 * Fallback lookup for a linked recruitment job's address when foreign_job_seekers.targetJobAddress is empty.
 * Cached in memory per targetJobId to avoid repeated Firestore reads.
 */
export async function fetchLinkedJobAddress(targetJobId?: string | null): Promise<string> {
  const rawId = String(targetJobId || '').trim();
  if (!rawId) return '';
  if (jobAddressCache.has(rawId)) {
    return jobAddressCache.get(rawId) || '';
  }

  const normalizedId = rawId.replace(/^(direct_|work24_)/, '');
  const candidates: Array<{ col: string; id: string }> = [];
  if (rawId.startsWith('direct_')) {
    candidates.push({ col: 'jobs', id: normalizedId });
  } else if (rawId.startsWith('work24_')) {
    candidates.push({ col: 'work24_jobs', id: normalizedId });
    candidates.push({ col: 'jobs', id: normalizedId });
  } else {
    candidates.push({ col: 'jobs', id: rawId });
    candidates.push({ col: 'work24_jobs', id: rawId });
  }

  let hadError = false;
  for (const cand of candidates) {
    if (!cand.id) continue;
    try {
      const snap = await getDoc(doc(db, cand.col, cand.id));
      if (snap.exists()) {
        const data = snap.data() as Record<string, any>;
        const addr = String(data.address || data.location || '').trim();
        if (addr) {
          jobAddressCache.set(rawId, addr);
          return addr;
        }
      }
    } catch {
      hadError = true;
    }
  }

  if (!hadError) {
    jobAddressCache.set(rawId, '');
  }
  return '';
}
