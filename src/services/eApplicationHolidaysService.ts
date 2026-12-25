import { collection, deleteDoc, doc, getDocs, setDoc } from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../firebase';
import { EApplicationHolidayYearDoc } from '../types';
import { DEFAULT_2027_E_APPLICATION_HOLIDAYS } from '../utils/eApplicationScheduleUtils';

const COLLECTION_NAME = 'e_application_holidays';
const DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;

export interface EApplicationHolidaysState {
  /** Merged map of year -> sorted YYYY-MM-DD dates (includes 2027 defaults if 2027 doc is not in Firestore) */
  byYear: Record<string, string[]>;
  /** Optional holiday labels keyed by YYYY-MM-DD */
  labels: Record<string, string>;
}

type CacheListener = (state: EApplicationHolidaysState) => void;

let cachedDocs: Record<string, EApplicationHolidayYearDoc> | null = null;
let inflightFetch: Promise<EApplicationHolidaysState> | null = null;
const listeners = new Set<CacheListener>();

function normalizeDatesForYear(year: string, dates: string[]): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const raw of dates) {
    const trimmed = String(raw || '').trim();
    if (!DATE_REGEX.test(trimmed) || !trimmed.startsWith(`${year}-`)) continue;
    if (seen.has(trimmed)) continue;
    seen.add(trimmed);
    result.push(trimmed);
  }
  return result.sort();
}

function buildStateFromDocs(
  docsMap: Record<string, EApplicationHolidayYearDoc>
): EApplicationHolidaysState {
  const byYear: Record<string, string[]> = {};
  const labels: Record<string, string> = {};

  // Apply 2027 defaults unless explicitly customized in Firestore
  if (!Object.prototype.hasOwnProperty.call(docsMap, '2027')) {
    byYear['2027'] = [...DEFAULT_2027_E_APPLICATION_HOLIDAYS];
  }

  for (const [year, yearDoc] of Object.entries(docsMap)) {
    byYear[year] = normalizeDatesForYear(year, yearDoc.dates || []);
    if (yearDoc.labels && typeof yearDoc.labels === 'object') {
      for (const [dateKey, labelVal] of Object.entries(yearDoc.labels)) {
        if (typeof labelVal === 'string' && labelVal.trim()) {
          labels[dateKey] = labelVal.trim();
        }
      }
    }
  }

  return { byYear, labels };
}

function getDefaultState(): EApplicationHolidaysState {
  return {
    byYear: { '2027': [...DEFAULT_2027_E_APPLICATION_HOLIDAYS] },
    labels: {},
  };
}

function notifyListeners() {
  if (!cachedDocs) return;
  const state = buildStateFromDocs(cachedDocs);
  listeners.forEach((cb) => {
    try {
      cb(state);
    } catch (e) {
      console.error('[eApplicationHolidaysService] listener error:', e);
    }
  });
}

export function subscribeEApplicationHolidaysCache(
  listener: CacheListener
): () => void {
  listeners.add(listener);
  if (cachedDocs) {
    listener(buildStateFromDocs(cachedDocs));
  } else {
    listener(getDefaultState());
  }
  return () => {
    listeners.delete(listener);
  };
}

export async function fetchEApplicationHolidays(options?: {
  forceRefresh?: boolean;
}): Promise<EApplicationHolidaysState> {
  if (!options?.forceRefresh && cachedDocs !== null) {
    return buildStateFromDocs(cachedDocs);
  }
  if (!options?.forceRefresh && inflightFetch) {
    return inflightFetch;
  }

  inflightFetch = (async () => {
    try {
      const snapshot = await getDocs(collection(db, COLLECTION_NAME));
      const docsMap: Record<string, EApplicationHolidayYearDoc> = {};
      snapshot.docs.forEach((d) => {
        if (!/^\d{4}$/.test(d.id)) return;
        const data = d.data() as Partial<EApplicationHolidayYearDoc>;
        docsMap[d.id] = {
          year: d.id,
          dates: Array.isArray(data.dates)
            ? normalizeDatesForYear(d.id, data.dates)
            : [],
          labels:
            data.labels && typeof data.labels === 'object'
              ? { ...data.labels }
              : {},
          updatedAt: data.updatedAt,
          updatedById: data.updatedById,
        };
      });
      cachedDocs = docsMap;
      notifyListeners();
      return buildStateFromDocs(docsMap);
    } catch (error) {
      handleFirestoreError(error, OperationType.LIST, COLLECTION_NAME);
      throw error;
    } finally {
      inflightFetch = null;
    }
  })();

  return inflightFetch;
}

export async function addEApplicationHoliday(
  dateStr: string,
  label: string,
  actorUid: string
): Promise<EApplicationHolidaysState> {
  const normalizedDate = String(dateStr || '').trim();
  if (!DATE_REGEX.test(normalizedDate)) {
    throw new Error('올바른 날짜 형식(YYYY-MM-DD)이 아닙니다.');
  }

  if (cachedDocs === null) {
    await fetchEApplicationHolidays();
  }

  const year = normalizedDate.slice(0, 4);
  const currentDocs = { ...(cachedDocs || {}) };
  const existingDoc = currentDocs[year];
  const baseDates = existingDoc
    ? existingDoc.dates
    : year === '2027'
      ? [...DEFAULT_2027_E_APPLICATION_HOLIDAYS]
      : [];

  const nextDates = normalizeDatesForYear(year, [...baseDates, normalizedDate]).slice(
    0,
    100
  );
  const nextLabels: Record<string, string> = { ...(existingDoc?.labels || {}) };
  const cleanedLabel = String(label || '').trim().slice(0, 60);
  if (cleanedLabel) {
    nextLabels[normalizedDate] = cleanedLabel;
  }

  const payload: EApplicationHolidayYearDoc = {
    year,
    dates: nextDates,
    labels: nextLabels,
    updatedAt: new Date().toISOString(),
    updatedById: actorUid,
  };

  try {
    await setDoc(doc(db, COLLECTION_NAME, year), payload);
    currentDocs[year] = payload;
    cachedDocs = currentDocs;
    notifyListeners();
    return buildStateFromDocs(currentDocs);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `${COLLECTION_NAME}/${year}`);
    throw error;
  }
}

export async function removeEApplicationHoliday(
  dateStr: string,
  actorUid: string
): Promise<EApplicationHolidaysState> {
  const normalizedDate = String(dateStr || '').trim();
  if (!DATE_REGEX.test(normalizedDate)) {
    throw new Error('올바른 날짜 형식(YYYY-MM-DD)이 아닙니다.');
  }

  if (cachedDocs === null) {
    await fetchEApplicationHolidays();
  }

  const year = normalizedDate.slice(0, 4);
  const currentDocs = { ...(cachedDocs || {}) };
  const existingDoc = currentDocs[year];
  const baseDates = existingDoc
    ? existingDoc.dates
    : year === '2027'
      ? [...DEFAULT_2027_E_APPLICATION_HOLIDAYS]
      : [];

  const nextDates = normalizeDatesForYear(
    year,
    baseDates.filter((d) => d !== normalizedDate)
  );
  const nextLabels: Record<string, string> = { ...(existingDoc?.labels || {}) };
  delete nextLabels[normalizedDate];

  // For non-2027 years, deleting the last holiday removes the year doc so it reverts to "공휴일 목록 없음".
  // For 2027, persist the doc (even if empty) so deleted defaults do not reappear.
  if (nextDates.length === 0 && year !== '2027') {
    try {
      if (existingDoc) {
        await deleteDoc(doc(db, COLLECTION_NAME, year));
      }
      delete currentDocs[year];
      cachedDocs = currentDocs;
      notifyListeners();
      return buildStateFromDocs(currentDocs);
    } catch (error) {
      handleFirestoreError(
        error,
        OperationType.DELETE,
        `${COLLECTION_NAME}/${year}`
      );
      throw error;
    }
  }

  const payload: EApplicationHolidayYearDoc = {
    year,
    dates: nextDates,
    labels: nextLabels,
    updatedAt: new Date().toISOString(),
    updatedById: actorUid,
  };

  try {
    await setDoc(doc(db, COLLECTION_NAME, year), payload);
    currentDocs[year] = payload;
    cachedDocs = currentDocs;
    notifyListeners();
    return buildStateFromDocs(currentDocs);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `${COLLECTION_NAME}/${year}`);
    throw error;
  }
}
