import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  onSnapshot,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../firebase';
import { PointsCalculatorV2 } from '../types';

const CALCULATORS_COLLECTION_PATH = 'admin_settings/pointsCalculators/calculators';
const BACKUPS_COLLECTION_PATH = 'admin_settings/pointsCalculators/backups';

function stripUndefinedDeep<T>(value: T): T {
  if (Array.isArray(value)) {
    return value.map((v) => stripUndefinedDeep(v)) as unknown as T;
  }
  if (value !== null && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (v !== undefined) {
        out[k] = stripUndefinedDeep(v);
      }
    }
    return out as T;
  }
  return value;
}

function getCalculatorsCollectionRef() {
  return collection(db, 'admin_settings', 'pointsCalculators', 'calculators');
}

function getCalculatorDocRef(calcId: string) {
  return doc(db, 'admin_settings', 'pointsCalculators', 'calculators', calcId);
}

function getBackupDocRef(backupId: string) {
  return doc(db, 'admin_settings', 'pointsCalculators', 'backups', backupId);
}

function formatBackupDocId(now: Date): string {
  const pad = (n: number, len = 2) => String(n).padStart(len, '0');
  return `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}_${pad(
    now.getHours()
  )}${pad(now.getMinutes())}${pad(now.getSeconds())}_${pad(now.getMilliseconds(), 3)}`;
}

function mapCalculatorDoc(docId: string, rawData: unknown): PointsCalculatorV2 {
  const data = (rawData || {}) as Partial<PointsCalculatorV2>;
  return {
    id: data.id || docId,
    visaCode: data.visaCode || '',
    title: data.title || '',
    taskScope: data.taskScope || '',
    maxScore: data.maxScore ?? null,
    passSummary: data.passSummary || '',
    notice: data.notice || '',
    source: data.source || '',
    order: typeof data.order === 'number' ? data.order : 999,
    enabled: data.enabled !== false,
    sections: Array.isArray(data.sections) ? data.sections : [],
    rules: Array.isArray(data.rules) ? data.rules : [],
    switches: Array.isArray(data.switches) ? data.switches : [],
    periods: Array.isArray(data.periods) ? data.periods : [],
    prereqs: Array.isArray(data.prereqs) ? data.prereqs : [],
    links: Array.isArray(data.links) ? data.links : [],
    autoRules: Array.isArray(data.autoRules) ? data.autoRules : [],
    updatedAt: data.updatedAt || '',
    updatedBy: data.updatedBy || '',
  };
}

function sortCalculators(list: PointsCalculatorV2[]): PointsCalculatorV2[] {
  return list.sort((a, b) => a.order - b.order || a.title.localeCompare(b.title, 'ko-KR'));
}

/**
 * Fetches all PointsCalculatorV2 documents from Firestore, sorted by `order` ascending.
 */
export async function fetchPointsCalculators(): Promise<PointsCalculatorV2[]> {
  try {
    const snap = await getDocs(getCalculatorsCollectionRef());
    const list: PointsCalculatorV2[] = snap.docs.map((d) => mapCalculatorDoc(d.id, d.data()));
    return sortCalculators(list);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, CALCULATORS_COLLECTION_PATH);
    throw err;
  }
}

/**
 * Subscribes to all PointsCalculatorV2 documents in Firestore with a single listener.
 */
export function subscribePointsCalculators(
  onData: (calculators: PointsCalculatorV2[]) => void,
  onError?: (err: unknown) => void
): () => void {
  return onSnapshot(
    getCalculatorsCollectionRef(),
    (snap) => {
      const list = sortCalculators(snap.docs.map((d) => mapCalculatorDoc(d.id, d.data())));
      onData(list);
    },
    (err) => {
      if (onError) onError(err);
      else console.warn('[pointsCalculatorService] onSnapshot error:', err);
    }
  );
}

/**
 * Saves ONLY the calculators present in `calculatorsToSave` using writeBatch.
 * Calculators not present in `calculatorsToSave` are NEVER deleted.
 * Before overwriting any existing calculators, saves a backup snapshot to
 * `admin_settings/pointsCalculators/backups/{timestamp}`.
 */
export async function savePointsCalculatorsWithBackup(
  calculatorsToSave: PointsCalculatorV2[],
  existingCalculators: PointsCalculatorV2[],
  updatedByEmail?: string
): Promise<{ savedCount: number; backupId: string | null }> {
  if (calculatorsToSave.length === 0) {
    return { savedCount: 0, backupId: null };
  }

  const now = new Date();
  const nowIso = now.toISOString();
  const existingMap = new Map<string, PointsCalculatorV2>();
  existingCalculators.forEach((c) => existingMap.set(c.id, c));

  const toBeOverwritten = calculatorsToSave
    .map((c) => existingMap.get(c.id))
    .filter((c): c is PointsCalculatorV2 => Boolean(c));

  const batch = writeBatch(db);
  let backupId: string | null = null;

  if (toBeOverwritten.length > 0) {
    backupId = formatBackupDocId(now);
    const backupPayload = stripUndefinedDeep({
      id: backupId,
      createdAt: nowIso,
      createdBy: updatedByEmail || '',
      overwrittenIds: toBeOverwritten.map((c) => c.id),
      calculators: toBeOverwritten,
    });
    batch.set(getBackupDocRef(backupId), backupPayload);
  }

  for (const calc of calculatorsToSave) {
    const payload = stripUndefinedDeep({
      ...calc,
      updatedAt: nowIso,
      updatedBy: updatedByEmail || '',
    });
    batch.set(getCalculatorDocRef(calc.id), payload);
  }

  try {
    await batch.commit();
    return { savedCount: calculatorsToSave.length, backupId };
  } catch (err) {
    handleFirestoreError(
      err,
      OperationType.WRITE,
      backupId ? `${CALCULATORS_COLLECTION_PATH} (+ ${BACKUPS_COLLECTION_PATH}/${backupId})` : CALCULATORS_COLLECTION_PATH
    );
    throw err;
  }
}

/**
 * Toggles the `enabled` status of a single calculator in Firestore.
 */
export async function togglePointsCalculatorEnabled(
  calcId: string,
  enabled: boolean,
  updatedByEmail?: string
): Promise<void> {
  try {
    await updateDoc(getCalculatorDocRef(calcId), {
      enabled,
      updatedAt: new Date().toISOString(),
      updatedBy: updatedByEmail || '',
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `${CALCULATORS_COLLECTION_PATH}/${calcId}`);
    throw err;
  }
}

/**
 * Deletes a single calculator document from Firestore.
 */
export async function deletePointsCalculator(calcId: string): Promise<void> {
  try {
    await deleteDoc(getCalculatorDocRef(calcId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `${CALCULATORS_COLLECTION_PATH}/${calcId}`);
    throw err;
  }
}
