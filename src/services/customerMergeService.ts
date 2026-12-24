import {
  collection,
  deleteField,
  doc,
  getDoc,
  getDocs,
  orderBy,
  query,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { db } from '../firebase';
import type { Customer } from '../types';
import {
  cleanAlphaNum,
  isContactEquivalent,
  isNameEquivalent,
} from '../utils/customerMatcher';
import { isMergedCustomer } from './customerLookupService';

export interface CustomerCollectionSpec {
  collection: string;
  label: string;
  category: 'tasks' | 'seekers' | 'docs' | 'signatures' | 'finance' | 'consultations';
  hasScopeKey?: boolean;
}

/**
 * Exhaustive list of Firestore collections referencing `customerId`.
 * Drive files and folders are NEVER moved or deleted during merge.
 */
export const CUSTOMER_REFERENCE_COLLECTIONS: CustomerCollectionSpec[] = [
  { collection: 'tasks', label: '업무 (tasks)', category: 'tasks' },
  { collection: 'foreign_job_seekers', label: '구직자 (foreign_job_seekers)', category: 'seekers' },
  { collection: 'customer_documents', label: '고객 서류 (customer_documents)', category: 'docs' },
  { collection: 'task_files', label: '통합 첨부 (task_files)', category: 'docs', hasScopeKey: true },
  { collection: 'signature_tokens', label: '전자서명 (signature_tokens)', category: 'signatures' },
  { collection: 'financial_transactions', label: '재무 거래 (financial_transactions)', category: 'finance' },
  { collection: 'financial_receivables', label: '미수금 (financial_receivables)', category: 'finance' },
  { collection: 'consultation_logs', label: '상담 일지 (consultation_logs)', category: 'consultations' },
];

export interface CustomerLinkedCounts {
  tasks: number;
  seekers: number;
  docs: number;
  signatures: number;
  finance: number;
  consultations: number;
  total: number;
  byCollection: Record<string, number>;
}

export interface DuplicateCustomerGroup {
  groupId: string;
  reasons: string[];
  customers: Customer[];
  countsByCustomerId: Record<string, CustomerLinkedCounts>;
  defaultKeepId: string;
}

export interface CustomerMergeFieldDiff {
  key: keyof Customer | string;
  label: string;
  valuesByCustomerId: Record<string, any>;
}

export const MERGEABLE_CUSTOMER_FIELDS: Array<{ key: string; label: string }> = [
  { key: 'name', label: '성명(영문/기본)' },
  { key: 'nameKor', label: '성명(한글)' },
  { key: 'type', label: '고객 유형' },
  { key: 'registrationNumber', label: '등록번호' },
  { key: 'passportNumber', label: '여권번호' },
  { key: 'passportIssueDate', label: '여권 발급일' },
  { key: 'passportExpiryDate', label: '여권 만료일' },
  { key: 'contact', label: '연락처' },
  { key: 'email', label: '이메일' },
  { key: 'birthDate', label: '생년월일' },
  { key: 'gender', label: '성별' },
  { key: 'nationality', label: '국적' },
  { key: 'visaType', label: '체류자격' },
  { key: 'visaExpiryDate', label: '체류만료일' },
  { key: 'stayStartDate', label: '체류시작일' },
  { key: 'zipCode', label: '우편번호' },
  { key: 'address', label: '주소' },
  { key: 'detailedAddress', label: '상세주소' },
  { key: 'bankName', label: '은행명' },
  { key: 'accountNumber', label: '계좌번호' },
  { key: 'job', label: '직업/희망직종' },
  { key: 'workplace', label: '근무처' },
  { key: 'annualIncome', label: '연소득' },
  { key: 'photoUrl', label: '프로필 사진 URL' },
  { key: 'driveFolderId', label: '드라이브 폴더 ID' },
];

export interface MovedDocRecord {
  collection: string;
  docId: string;
  prevCustomerId: string;
  prevScopeKey?: string;
}

export interface CustomerMergeHistoryEntry {
  id: string;
  keepId: string;
  keepName: string;
  mergedIds: string[];
  mergedNames: string[];
  previousKeepData: Record<string, any>;
  movedDocs: MovedDocRecord[];
  createdAt: string;
  executedByUid: string;
  executedByName: string;
  undone: boolean;
  undoneAt?: string;
}

const MERGE_HISTORY_SUBCOLLECTION = collection(
  db,
  'admin_settings',
  'customer_merge_history',
  'logs'
);

/**
 * Simple Union-Find structure to cluster transitive duplicate pairs into clean groups.
 */
class UnionFind {
  private parent: number[];
  constructor(n: number) {
    this.parent = Array.from({ length: n }, (_, i) => i);
  }
  find(x: number): number {
    while (this.parent[x] !== x) {
      this.parent[x] = this.parent[this.parent[x]];
      x = this.parent[x];
    }
    return x;
  }
  union(a: number, b: number): void {
    const ra = this.find(a);
    const rb = this.find(b);
    if (ra !== rb) this.parent[rb] = ra;
  }
}

function createEmptyCounts(): CustomerLinkedCounts {
  return {
    tasks: 0,
    seekers: 0,
    docs: 0,
    signatures: 0,
    finance: 0,
    consultations: 0,
    total: 0,
    byCollection: {},
  };
}

function normalizeScopeKeyForKeep(oldScopeKey: any, oldId: string, keepId: string): string | undefined {
  if (typeof oldScopeKey !== 'string' || !oldScopeKey) return undefined;
  if (oldScopeKey === `CUSTOMER:${oldId}`) return `CUSTOMER:${keepId}`;
  if (oldScopeKey === `customer_${oldId}`) return `customer_${keepId}`;
  return undefined;
}

/**
 * Counts linked records across all 8 collections referencing `customerId`.
 */
export async function fetchCustomerLinkedCounts(
  customerId: string
): Promise<CustomerLinkedCounts> {
  const counts = createEmptyCounts();
  await Promise.all(
    CUSTOMER_REFERENCE_COLLECTIONS.map(async (spec) => {
      const snap = await getDocs(
        query(collection(db, spec.collection), where('customerId', '==', customerId))
      );
      const count = snap.size;
      counts.byCollection[spec.collection] = count;
      counts[spec.category] += count;
      counts.total += count;
    })
  );
  return counts;
}

/**
 * Scans active (non-merged) customers and groups duplicates by:
 *   1. Same normalized `registrationNumber` (>= 7 alphanumeric chars)
 *   2. Same normalized `passportNumber` (>= 6 alphanumeric chars)
 *   3. Same **name + contact** (name-only is NEVER grouped)
 *
 * Also loads linked record counts across all 8 collections for each grouped customer.
 */
export async function scanDuplicateCustomerGroups(): Promise<DuplicateCustomerGroup[]> {
  const snap = await getDocs(collection(db, 'customers'));
  const activeCustomers: Customer[] = [];
  for (const d of snap.docs) {
    const data = { id: d.id, ...d.data() } as Customer;
    if (!isMergedCustomer(data)) {
      activeCustomers.push(data);
    }
  }

  const n = activeCustomers.length;
  if (n < 2) return [];

  const uf = new UnionFind(n);
  const reasonsByRoot = new Map<number, Set<string>>();
  const pairReasons: Array<{ i: number; j: number; reason: string }> = [];

  // Index by registrationNumber
  const regMap = new Map<string, number[]>();
  const passMap = new Map<string, number[]>();
  for (let i = 0; i < n; i++) {
    const c = activeCustomers[i];
    const reg = cleanAlphaNum(c.registrationNumber);
    if (reg && reg.length >= 7) {
      const arr = regMap.get(reg) || [];
      arr.push(i);
      regMap.set(reg, arr);
    }
    const pass = cleanAlphaNum(c.passportNumber);
    if (pass && pass.length >= 6) {
      const arr = passMap.get(pass) || [];
      arr.push(i);
      passMap.set(pass, arr);
    }
  }

  for (const indices of regMap.values()) {
    if (indices.length < 2) continue;
    for (let k = 1; k < indices.length; k++) {
      uf.union(indices[0], indices[k]);
      pairReasons.push({ i: indices[0], j: indices[k], reason: '등록번호 일치' });
    }
  }

  for (const indices of passMap.values()) {
    if (indices.length < 2) continue;
    for (let k = 1; k < indices.length; k++) {
      uf.union(indices[0], indices[k]);
      pairReasons.push({ i: indices[0], j: indices[k], reason: '여권번호 일치' });
    }
  }

  // Name + Contact matching (never name-only!)
  for (let i = 0; i < n; i++) {
    const ci = activeCustomers[i];
    if (!ci.contact) continue;
    for (let j = i + 1; j < n; j++) {
      const cj = activeCustomers[j];
      if (!cj.contact) continue;
      if (!isContactEquivalent(ci.contact, cj.contact)) continue;
      if (isNameEquivalent(ci.name, ci.nameKor, cj.name, cj.nameKor, cj.normalizedName)) {
        uf.union(i, j);
        pairReasons.push({ i, j, reason: '이름+연락처 일치' });
      }
    }
  }

  for (const pr of pairReasons) {
    const root = uf.find(pr.i);
    const set = reasonsByRoot.get(root) || new Set<string>();
    set.add(pr.reason);
    reasonsByRoot.set(root, set);
  }

  const buckets = new Map<number, Customer[]>();
  for (let i = 0; i < n; i++) {
    const root = uf.find(i);
    const arr = buckets.get(root) || [];
    arr.push(activeCustomers[i]);
    buckets.set(root, arr);
  }

  const groups: DuplicateCustomerGroup[] = [];
  for (const [root, members] of buckets.entries()) {
    if (members.length < 2) continue;

    // Sort by createdAt ascending for stable display
    const sortedMembers = [...members].sort((a, b) =>
      String(a.createdAt || '').localeCompare(String(b.createdAt || ''))
    );

    const countsByCustomerId: Record<string, CustomerLinkedCounts> = {};
    await Promise.all(
      sortedMembers.map(async (m) => {
        countsByCustomerId[m.id] = await fetchCustomerLinkedCounts(m.id);
      })
    );

    // Default keepId: most linked records; tie-break by earliest createdAt
    let defaultKeepId = sortedMembers[0].id;
    let maxTotal = countsByCustomerId[defaultKeepId]?.total ?? 0;
    for (let k = 1; k < sortedMembers.length; k++) {
      const cid = sortedMembers[k].id;
      const total = countsByCustomerId[cid]?.total ?? 0;
      if (total > maxTotal) {
        maxTotal = total;
        defaultKeepId = cid;
      }
    }

    groups.push({
      groupId: sortedMembers.map((m) => m.id).join('__'),
      reasons: Array.from(reasonsByRoot.get(root) || []),
      customers: sortedMembers,
      countsByCustomerId,
      defaultKeepId,
    });
  }

  return groups;
}

/**
 * Returns only fields whose values differ among the customers in a duplicate group.
 */
export function getMergeDiffFields(customers: Customer[]): CustomerMergeFieldDiff[] {
  const diffs: CustomerMergeFieldDiff[] = [];
  for (const field of MERGEABLE_CUSTOMER_FIELDS) {
    const valuesByCustomerId: Record<string, any> = {};
    const distinct = new Set<string>();
    for (const c of customers) {
      const rawVal = (c as any)[field.key];
      const norm =
        rawVal === undefined || rawVal === null ? '' : String(rawVal).trim();
      valuesByCustomerId[c.id] = rawVal ?? '';
      distinct.add(norm);
    }
    if (distinct.size > 1) {
      diffs.push({
        key: field.key,
        label: field.label,
        valuesByCustomerId,
      });
    }
  }
  return diffs;
}

/**
 * Builds the default chosen field map (prefers the kept customer's non-empty value, else first non-empty).
 */
export function buildDefaultChosenFields(
  customers: Customer[],
  keepId: string
): Record<string, any> {
  const keepCustomer = customers.find((c) => c.id === keepId) || customers[0];
  const result: Record<string, any> = {};
  for (const field of MERGEABLE_CUSTOMER_FIELDS) {
    const keepVal = (keepCustomer as any)?.[field.key];
    if (keepVal !== undefined && keepVal !== null && String(keepVal).trim() !== '') {
      result[field.key] = keepVal;
      continue;
    }
    const fallback = customers.find((c) => {
      const v = (c as any)?.[field.key];
      return v !== undefined && v !== null && String(v).trim() !== '';
    });
    if (fallback) {
      result[field.key] = (fallback as any)[field.key];
    }
  }
  return result;
}

/**
 * Generates a downloadable backup JSON object BEFORE executing a merge.
 */
export async function buildMergeBackupPayload(
  group: DuplicateCustomerGroup,
  keepId: string,
  chosenFields: Record<string, any>
): Promise<Record<string, any>> {
  const relatedRecords: Record<string, Record<string, any[]>> = {};
  for (const c of group.customers) {
    const byCol: Record<string, any[]> = {};
    await Promise.all(
      CUSTOMER_REFERENCE_COLLECTIONS.map(async (spec) => {
        const snap = await getDocs(
          query(collection(db, spec.collection), where('customerId', '==', c.id))
        );
        byCol[spec.collection] = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
      })
    );
    relatedRecords[c.id] = byCol;
  }

  return {
    exportedAt: new Date().toISOString(),
    keepId,
    mergedIds: group.customers.filter((c) => c.id !== keepId).map((c) => c.id),
    reasons: group.reasons,
    chosenFields,
    customers: group.customers,
    relatedRecords,
  };
}

/**
 * Applies a duplicate customer merge:
 *   - Moves `customerId` (and `scopeKey` in `task_files`) in ALL 8 referencing collections to `keepId`.
 *   - Does NOT touch Google Drive files or folders.
 *   - Does NOT delete duplicate customer docs; marks them with `mergedInto: keepId`.
 *   - Writes a rollback history log to `admin_settings/customer_merge_history/logs/{mergeId}`.
 */
export async function applyCustomerMerge(
  group: DuplicateCustomerGroup,
  keepId: string,
  chosenFields: Record<string, any>,
  adminUser: { uid: string; displayName: string }
): Promise<CustomerMergeHistoryEntry> {
  const keepCustomer = group.customers.find((c) => c.id === keepId);
  if (!keepCustomer) {
    throw new Error('남길 고객을 찾을 수 없습니다.');
  }
  const mergedCustomers = group.customers.filter((c) => c.id !== keepId);
  if (mergedCustomers.length === 0) {
    throw new Error('합칠 중복 고객이 없습니다.');
  }

  const nowIso = new Date().toISOString();
  const mergeLogRef = doc(MERGE_HISTORY_SUBCOLLECTION);
  const mergeLogId = mergeLogRef.id;

  // Snapshot previous keep customer fields so undo restores cleanly
  const keepSnap = await getDoc(doc(db, 'customers', keepId));
  const previousKeepData = keepSnap.exists() ? (keepSnap.data() as Record<string, any>) : {};

  // Gather all documents to reassign
  const movedDocs: MovedDocRecord[] = [];
  const pendingUpdates: Array<{
    ref: ReturnType<typeof doc>;
    data: Record<string, any>;
  }> = [];

  for (const dup of mergedCustomers) {
    for (const spec of CUSTOMER_REFERENCE_COLLECTIONS) {
      const snap = await getDocs(
        query(collection(db, spec.collection), where('customerId', '==', dup.id))
      );
      for (const d of snap.docs) {
        const docData = d.data() || {};
        const updatePayload: Record<string, any> = {
          customerId: keepId,
        };
        const movedEntry: MovedDocRecord = {
          collection: spec.collection,
          docId: d.id,
          prevCustomerId: dup.id,
        };
        if (spec.hasScopeKey) {
          const nextScopeKey = normalizeScopeKeyForKeep(docData.scopeKey, dup.id, keepId);
          if (nextScopeKey) {
            updatePayload.scopeKey = nextScopeKey;
            movedEntry.prevScopeKey = docData.scopeKey;
          }
        }
        movedDocs.push(movedEntry);
        pendingUpdates.push({
          ref: doc(db, spec.collection, d.id),
          data: updatePayload,
        });
      }
    }
  }

  // Update kept customer with chosen merged field values
  const safeKeepUpdate: Record<string, any> = {
    ...chosenFields,
    updatedAt: nowIso,
  };
  if (typeof safeKeepUpdate.name !== 'string' || !safeKeepUpdate.name.trim()) {
    safeKeepUpdate.name = previousKeepData.name || keepCustomer.name || '';
  }

  pendingUpdates.push({
    ref: doc(db, 'customers', keepId),
    data: safeKeepUpdate,
  });

  // Mark duplicate customer docs as merged (never delete!)
  for (const dup of mergedCustomers) {
    pendingUpdates.push({
      ref: doc(db, 'customers', dup.id),
      data: {
        mergedInto: keepId,
        mergedAt: nowIso,
        mergedByUid: adminUser.uid,
        mergedByName: adminUser.displayName,
        mergeLogId,
        updatedAt: nowIso,
      },
    });
  }

  // Commit in chunks of 400 (Firestore batch limit is 500)
  for (let i = 0; i < pendingUpdates.length; i += 400) {
    const chunk = pendingUpdates.slice(i, i + 400);
    const batch = writeBatch(db);
    for (const op of chunk) {
      batch.update(op.ref, op.data);
    }
    await batch.commit();
  }

  const historyEntry: CustomerMergeHistoryEntry = {
    id: mergeLogId,
    keepId,
    keepName: String(safeKeepUpdate.nameKor || safeKeepUpdate.name || keepCustomer.name || keepId),
    mergedIds: mergedCustomers.map((c) => c.id),
    mergedNames: mergedCustomers.map((c) => String(c.nameKor || c.name || c.id)),
    previousKeepData,
    movedDocs,
    createdAt: nowIso,
    executedByUid: adminUser.uid,
    executedByName: adminUser.displayName,
    undone: false,
  };

  await setDoc(mergeLogRef, historyEntry);
  return historyEntry;
}

/**
 * Fetches recent customer merge history entries for Undo.
 */
export async function listCustomerMergeHistory(): Promise<CustomerMergeHistoryEntry[]> {
  const snap = await getDocs(query(MERGE_HISTORY_SUBCOLLECTION, orderBy('createdAt', 'desc')));
  return snap.docs.map((d) => ({ id: d.id, ...(d.data() as any) } as CustomerMergeHistoryEntry));
}

/**
 * Reverses a previously executed customer merge using the stored history record.
 */
export async function undoCustomerMerge(mergeLogId: string): Promise<void> {
  const logRef = doc(MERGE_HISTORY_SUBCOLLECTION, mergeLogId);
  const logSnap = await getDoc(logRef);
  if (!logSnap.exists()) {
    throw new Error('합치기 기록을 찾을 수 없습니다.');
  }
  const entry = logSnap.data() as CustomerMergeHistoryEntry;
  if (entry.undone) {
    throw new Error('이미 되돌린 작업입니다.');
  }

  const nowIso = new Date().toISOString();
  const pendingUpdates: Array<{
    ref: ReturnType<typeof doc>;
    data: Record<string, any>;
  }> = [];

  // 1. Restore every moved doc's original customerId & scopeKey
  for (const moved of entry.movedDocs || []) {
    const restorePayload: Record<string, any> = {
      customerId: moved.prevCustomerId,
    };
    if (moved.prevScopeKey !== undefined) {
      restorePayload.scopeKey = moved.prevScopeKey;
    }
    pendingUpdates.push({
      ref: doc(db, moved.collection, moved.docId),
      data: restorePayload,
    });
  }

  // 2. Unmark merged customer docs so they reappear in lists/search
  for (const mergedId of entry.mergedIds || []) {
    pendingUpdates.push({
      ref: doc(db, 'customers', mergedId),
      data: {
        mergedInto: deleteField(),
        mergedAt: deleteField(),
        mergedByUid: deleteField(),
        mergedByName: deleteField(),
        mergeLogId: deleteField(),
        updatedAt: nowIso,
      },
    });
  }

  // 3. Restore kept customer fields that existed prior to merge
  if (entry.keepId && entry.previousKeepData && Object.keys(entry.previousKeepData).length > 0) {
    const restoreKeep: Record<string, any> = {};
    for (const field of MERGEABLE_CUSTOMER_FIELDS) {
      if (field.key in entry.previousKeepData) {
        restoreKeep[field.key] = entry.previousKeepData[field.key];
      }
    }
    restoreKeep.updatedAt = nowIso;
    pendingUpdates.push({
      ref: doc(db, 'customers', entry.keepId),
      data: restoreKeep,
    });
  }

  for (let i = 0; i < pendingUpdates.length; i += 400) {
    const chunk = pendingUpdates.slice(i, i + 400);
    const batch = writeBatch(db);
    for (const op of chunk) {
      batch.update(op.ref, op.data);
    }
    await batch.commit();
  }

  await updateDoc(logRef, {
    undone: true,
    undoneAt: nowIso,
  });
}
