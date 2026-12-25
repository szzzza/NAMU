import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDocs,
  updateDoc,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../firebase';
import {
  EApplicationDayOfWeekPolicy,
  EApplicationMethod,
  EApplicationRule,
  EApplicationRuleResult,
} from '../types';
import {
  normalizeTaskContentKey,
  normalizeVisaCodeList,
} from '../utils/eApplicationRuleUtils';

const COLLECTION_NAME = 'e_application_rules';

type CacheListener = (rules: EApplicationRule[]) => void;

let cachedRules: EApplicationRule[] | null = null;
let inflightFetch: Promise<EApplicationRule[]> | null = null;
const listeners = new Set<CacheListener>();

function sortRules(items: EApplicationRule[]): EApplicationRule[] {
  return [...items].sort((a, b) => {
    const tcCompare = (a.taskContent || '').localeCompare(b.taskContent || '', 'ko');
    if (tcCompare !== 0) return tcCompare;
    if (a.result !== b.result) {
      return a.result === 'impossible' ? -1 : 1;
    }
    return (a.createdAt || '').localeCompare(b.createdAt || '');
  });
}

function notifyListeners() {
  if (!cachedRules) return;
  const snapshot = [...cachedRules];
  listeners.forEach((cb) => {
    try {
      cb(snapshot);
    } catch (e) {
      console.error('[eApplicationRulesService] listener error:', e);
    }
  });
}

export function subscribeEApplicationRulesCache(listener: CacheListener): () => void {
  listeners.add(listener);
  if (cachedRules) {
    listener([...cachedRules]);
  }
  return () => {
    listeners.delete(listener);
  };
}

export interface EApplicationRuleInput {
  taskContent: string;
  currentVisaTypes: string[];
  targetVisaTypes: string[];
  result: EApplicationRuleResult;
  applicationMethod?: EApplicationMethod;
  dayOfWeekPolicy?: EApplicationDayOfWeekPolicy;
}

function sanitizeRulePayload(
  input: EApplicationRuleInput,
  actorUid: string,
  isCreate: boolean,
  existingCreatedAt?: string,
  existingCreatedById?: string
): Omit<EApplicationRule, 'id'> {
  const now = new Date().toISOString();
  const result: EApplicationRuleResult =
    input.result === 'impossible' ? 'impossible' : 'possible';
  const applicationMethod: EApplicationMethod =
    input.applicationMethod === 'e_only' ? 'e_only' : '';
  const dayOfWeekPolicy: EApplicationDayOfWeekPolicy =
    input.dayOfWeekPolicy === 'birth_year_5day' ? 'birth_year_5day' : '';

  return {
    taskContent: normalizeTaskContentKey(input.taskContent).slice(0, 150),
    currentVisaTypes: normalizeVisaCodeList(input.currentVisaTypes)
      .map((c) => c.slice(0, 30))
      .slice(0, 100),
    targetVisaTypes: normalizeVisaCodeList(input.targetVisaTypes)
      .map((c) => c.slice(0, 30))
      .slice(0, 100),
    result,
    applicationMethod,
    dayOfWeekPolicy,
    createdAt: isCreate ? now : existingCreatedAt || now,
    updatedAt: now,
    createdById: isCreate ? actorUid : existingCreatedById || actorUid,
    updatedById: actorUid,
  };
}

export async function fetchEApplicationRules(options?: {
  forceRefresh?: boolean;
}): Promise<EApplicationRule[]> {
  if (!options?.forceRefresh && cachedRules !== null) {
    return [...cachedRules];
  }
  if (!options?.forceRefresh && inflightFetch) {
    return inflightFetch;
  }

  inflightFetch = (async () => {
    try {
      const snapshot = await getDocs(collection(db, COLLECTION_NAME));
      const list: EApplicationRule[] = snapshot.docs.map((d) => {
        const data = d.data() as Omit<EApplicationRule, 'id'>;
        return {
          id: d.id,
          taskContent: data.taskContent || '',
          currentVisaTypes: Array.isArray(data.currentVisaTypes)
            ? data.currentVisaTypes
            : [],
          targetVisaTypes: Array.isArray(data.targetVisaTypes)
            ? data.targetVisaTypes
            : [],
          result: data.result === 'impossible' ? 'impossible' : 'possible',
          applicationMethod: data.applicationMethod === 'e_only' ? 'e_only' : '',
          dayOfWeekPolicy:
            data.dayOfWeekPolicy === 'birth_year_5day' ? 'birth_year_5day' : '',
          createdAt: data.createdAt,
          updatedAt: data.updatedAt,
          createdById: data.createdById,
          updatedById: data.updatedById,
        };
      });
      cachedRules = sortRules(list);
      notifyListeners();
      return [...cachedRules];
    } catch (error) {
      handleFirestoreError(error, OperationType.LIST, COLLECTION_NAME);
      throw error;
    } finally {
      inflightFetch = null;
    }
  })();

  return inflightFetch;
}

export async function createEApplicationRule(
  input: EApplicationRuleInput,
  actorUid: string
): Promise<EApplicationRule> {
  const payload = sanitizeRulePayload(input, actorUid, true);
  try {
    const docRef = await addDoc(collection(db, COLLECTION_NAME), payload);
    const created: EApplicationRule = { id: docRef.id, ...payload };
    cachedRules = sortRules([...(cachedRules || []), created]);
    notifyListeners();
    return created;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, COLLECTION_NAME);
    throw error;
  }
}

export async function updateEApplicationRule(
  id: string,
  input: EApplicationRuleInput,
  actorUid: string
): Promise<EApplicationRule> {
  const existing = (cachedRules || []).find((r) => r.id === id);
  const payload = sanitizeRulePayload(
    input,
    actorUid,
    false,
    existing?.createdAt,
    existing?.createdById
  );
  try {
    await updateDoc(doc(db, COLLECTION_NAME, id), payload as Record<string, any>);
    const updated: EApplicationRule = { id, ...payload };
    const prev = cachedRules || [];
    const existsInCache = prev.some((r) => r.id === id);
    cachedRules = sortRules(
      existsInCache ? prev.map((r) => (r.id === id ? updated : r)) : [...prev, updated]
    );
    notifyListeners();
    return updated;
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `${COLLECTION_NAME}/${id}`);
    throw error;
  }
}

export async function deleteEApplicationRule(id: string): Promise<void> {
  try {
    await deleteDoc(doc(db, COLLECTION_NAME, id));
    if (cachedRules) {
      cachedRules = cachedRules.filter((r) => r.id !== id);
      notifyListeners();
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `${COLLECTION_NAME}/${id}`);
    throw error;
  }
}

export interface BatchUpsertEApplicationRuleItem {
  action: 'create' | 'update';
  targetId?: string;
  input: EApplicationRuleInput;
}

export async function batchUpsertEApplicationRules(
  items: BatchUpsertEApplicationRuleItem[],
  actorUid: string
): Promise<{ created: number; updated: number }> {
  let createdCount = 0;
  let updatedCount = 0;

  if (cachedRules === null) {
    await fetchEApplicationRules();
  }

  const nextMap = new Map<string, EApplicationRule>(
    (cachedRules || []).map((r) => [r.id, r])
  );

  for (const item of items) {
    if (item.action === 'update' && item.targetId) {
      const existing = nextMap.get(item.targetId);
      const payload = sanitizeRulePayload(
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
      const payload = sanitizeRulePayload(item.input, actorUid, true);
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

  cachedRules = sortRules(Array.from(nextMap.values()));
  notifyListeners();

  return { created: createdCount, updated: updatedCount };
}
