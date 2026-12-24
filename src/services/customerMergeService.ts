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
import {
  ensureCustomerFolder,
  listDriveFolder,
  moveDriveFile,
} from './googleApiService';

const FOLDER_MIME_TYPE = 'application/vnd.google-apps.folder';

export interface CustomerCollectionSpec {
  collection: string;
  label: string;
  category: 'tasks' | 'seekers' | 'docs' | 'signatures' | 'finance' | 'consultations';
  hasScopeKey?: boolean;
}

/**
 * Exhaustive list of Firestore collections referencing `customerId`.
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
];

export interface MovedDocRecord {
  collection: string;
  docId: string;
  prevCustomerId: string;
  prevScopeKey?: string;
}

export interface PlannedDriveCommonFile {
  kind: 'common_file';
  driveFileId: string;
  name: string;
  sourceCustomerId: string;
  prevParents: string[];
  taskFileIds: string[];
  prevTaskFileFolderIds: Record<string, string>;
  customerDocIds: string[];
}

export interface PlannedDriveFolder {
  kind: 'task_folder' | 'seeker_folder' | 'other_folder';
  driveFileId: string;
  name: string;
  sourceCustomerId: string;
  prevParents: string[];
  fileCount: number;
}

export interface DocVersionMergePreview {
  documentType: string;
  label: string;
  totalCount: number;
  latestFileName: string;
  archivedCount: number;
}

export interface DriveMovePreview {
  commonFiles: PlannedDriveCommonFile[];
  folders: PlannedDriveFolder[];
  totalCommonFiles: number;
  totalFolders: number;
  totalFilesInFolders: number;
  totalFiles: number;
  docVersionMerges: DocVersionMergePreview[];
  warnings: string[];
}

export interface MovedDriveItem {
  kind: 'common_file' | 'task_folder' | 'seeker_folder' | 'other_folder';
  driveFileId: string;
  name: string;
  sourceCustomerId: string;
  prevParents: string[];
  targetParentId: string;
  fileCount?: number;
  taskFileIds?: string[];
  prevTaskFileFolderIds?: Record<string, string>;
  customerDocIds?: string[];
}

export interface FailedDriveMoveItem {
  kind: 'common_file' | 'task_folder' | 'seeker_folder' | 'other_folder';
  driveFileId: string;
  name: string;
  sourceCustomerId: string;
  prevParents: string[];
  targetParentId: string;
  fileCount?: number;
  taskFileIds?: string[];
  prevTaskFileFolderIds?: Record<string, string>;
  customerDocIds?: string[];
  error: string;
}

export interface FailedDriveUndoItem extends MovedDriveItem {
  error: string;
}

export interface DocVersionSnapshot {
  docId: string;
  prevIsCurrent: boolean | null;
  prevStatus: string | null;
  prevVersion: number | null;
}

export interface TaskLinkedDocSnapshot {
  taskId: string;
  prevLinkedDocuments: Record<string, any> | null;
}

export interface CustomerMergeHistoryEntry {
  id: string;
  keepId: string;
  keepName: string;
  mergedIds: string[];
  mergedNames: string[];
  previousKeepData: Record<string, any>;
  movedDocs: MovedDocRecord[];
  keepDriveFolderId?: string;
  keepCommonFolderId?: string;
  inheritedDriveFolder?: boolean;
  movedDriveItems?: MovedDriveItem[];
  failedDriveItems?: FailedDriveMoveItem[];
  failedDriveUndoItems?: FailedDriveUndoItem[];
  firestoreUndone?: boolean;
  docVersionSnapshots?: DocVersionSnapshot[];
  taskLinkedDocSnapshots?: TaskLinkedDocSnapshot[];
  createdAt: string;
  executedByUid: string;
  executedByName: string;
  status?: '진행 중' | '완료' | '되돌림 진행 중' | '되돌림 완료';
  undone: boolean;
  undoneAt?: string;
}

const MERGE_HISTORY_SUBCOLLECTION = collection(
  db,
  'admin_settings',
  'customer_merge_history',
  'logs'
);

const DOC_TYPE_LABELS: Record<string, string> = {
  passport: '여권',
  alien_registration_card: '외국인등록증',
  profile_image: '프로필 사진',
};

function getDocTypeLabel(docType: string): string {
  return DOC_TYPE_LABELS[docType] || docType;
}

function getDocSortKey(data: Record<string, any>, docId: string): string {
  return `${String(data.uploadedAt || data.createdAt || data.lastUsedAt || '')}__${docId}`;
}

/**
 * Recursively strips `undefined` values from objects/arrays before writing to Firestore,
 * preventing `Unsupported field value: undefined` errors.
 */
function stripUndefinedDeep<T>(value: T): T {
  if (Array.isArray(value)) {
    return value
      .filter((item) => item !== undefined)
      .map((item) => stripUndefinedDeep(item)) as unknown as T;
  }
  if (value !== null && typeof value === 'object') {
    const proto = Object.getPrototypeOf(value);
    if (proto === Object.prototype || proto === null) {
      const cleaned: Record<string, any> = {};
      for (const [k, v] of Object.entries(value as Record<string, any>)) {
        if (v !== undefined) {
          cleaned[k] = stripUndefinedDeep(v);
        }
      }
      return cleaned as T;
    }
  }
  return value;
}

function buildCleanMovedDriveItem(item: MovedDriveItem): MovedDriveItem {
  return stripUndefinedDeep({
    kind: item.kind,
    driveFileId: item.driveFileId,
    name: item.name,
    sourceCustomerId: item.sourceCustomerId,
    prevParents: item.prevParents || [],
    targetParentId: item.targetParentId,
    fileCount: item.fileCount,
    taskFileIds: item.taskFileIds,
    prevTaskFileFolderIds: item.prevTaskFileFolderIds,
    customerDocIds: item.customerDocIds,
  });
}

function buildCleanFailedDriveMoveItem(item: FailedDriveMoveItem): FailedDriveMoveItem {
  return stripUndefinedDeep({
    kind: item.kind,
    driveFileId: item.driveFileId,
    name: item.name,
    sourceCustomerId: item.sourceCustomerId,
    prevParents: item.prevParents || [],
    targetParentId: item.targetParentId,
    fileCount: item.fileCount,
    taskFileIds: item.taskFileIds,
    prevTaskFileFolderIds: item.prevTaskFileFolderIds,
    customerDocIds: item.customerDocIds,
    error: item.error,
  });
}

function buildCleanFailedDriveUndoItem(item: FailedDriveUndoItem): FailedDriveUndoItem {
  return stripUndefinedDeep({
    kind: item.kind,
    driveFileId: item.driveFileId,
    name: item.name,
    sourceCustomerId: item.sourceCustomerId,
    prevParents: item.prevParents || [],
    targetParentId: item.targetParentId,
    fileCount: item.fileCount,
    taskFileIds: item.taskFileIds,
    prevTaskFileFolderIds: item.prevTaskFileFolderIds,
    customerDocIds: item.customerDocIds,
    error: item.error,
  });
}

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
 * Counts all files (recursively across nested subfolders, with depth guard) inside a Drive folder.
 */
async function countFilesInDriveFolder(folderId: string, depth = 0, maxDepth = 4): Promise<number> {
  if (!folderId || depth > maxDepth) return 0;
  try {
    const items = await listDriveFolder(folderId);
    let total = 0;
    for (const item of items) {
      if (item.mimeType === FOLDER_MIME_TYPE) {
        total += await countFilesInDriveFolder(item.id, depth + 1, maxDepth);
      } else {
        total += 1;
      }
    }
    return total;
  } catch (err) {
    console.warn(`countFilesInDriveFolder failed for ${folderId}:`, err);
    return 0;
  }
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

    const sortedMembers = [...members].sort((a, b) =>
      String(a.createdAt || '').localeCompare(String(b.createdAt || ''))
    );

    const countsByCustomerId: Record<string, CustomerLinkedCounts> = {};
    await Promise.all(
      sortedMembers.map(async (m) => {
        countsByCustomerId[m.id] = await fetchCustomerLinkedCounts(m.id);
      })
    );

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
 * Read-only preview of all Google Drive files & folders that will be moved when merging `group` into `keepId`,
 * plus duplicate `customer_documents` version consolidation summary.
 * Does NOT create folders or move any files.
 */
export async function buildCustomerDriveMovePreview(
  group: DuplicateCustomerGroup,
  keepId: string
): Promise<DriveMovePreview> {
  const keepCustomer = group.customers.find((c) => c.id === keepId);
  const dupCustomers = group.customers.filter((c) => c.id !== keepId);
  const ownKeepRootFolderId = (keepCustomer?.driveFolderId || '').trim();
  const inheritedRootFolderId = ownKeepRootFolderId
    ? ''
    : dupCustomers.map((c) => (c.driveFolderId || '').trim()).find(Boolean) || '';
  const keepRootFolderId = ownKeepRootFolderId || inheritedRootFolderId;
  const warnings: string[] = [];

  const commonMap = new Map<string, PlannedDriveCommonFile>();
  const folderMap = new Map<string, PlannedDriveFolder>();
  const dupRootFolderIds = new Set(
    dupCustomers.map((c) => (c.driveFolderId || '').trim()).filter(Boolean)
  );

  // Gather customer_documents across ALL group members for version-merge preview
  const allDocsForVersionCheck: Array<{ id: string; data: Record<string, any> }> = [];

  for (const member of group.customers) {
    const docSnap = await getDocs(
      query(collection(db, 'customer_documents'), where('customerId', '==', member.id))
    );
    for (const d of docSnap.docs) {
      const data = d.data() || {};
      if (data.status === 'deleted') continue;
      allDocsForVersionCheck.push({ id: d.id, data });
    }
  }

  // Inspect each duplicate customer's Drive files & folders
  for (const dup of dupCustomers) {
    const dupRootFolderId = (dup.driveFolderId || '').trim();
    // If keepCustomer had no Drive folder and will inherit this duplicate's folder directly,
    // its files & subfolders are already inside the target folder and do not need moving.
    if (inheritedRootFolderId && dupRootFolderId === inheritedRootFolderId) {
      continue;
    }
    const knownCommonFolderIds = new Set<string>();

    // 1. Inspect duplicate customer's root Drive folder (if any)
    if (dupRootFolderId) {
      try {
        const rootChildren = await listDriveFolder(dupRootFolderId);
        for (const child of rootChildren) {
          if (child.mimeType === FOLDER_MIME_TYPE) {
            if ((child.name || '').trim() === '공통서류') {
              knownCommonFolderIds.add(child.id);
              // List files inside 공통서류 folder
              try {
                const commonChildren = await listDriveFolder(child.id);
                for (const fileItem of commonChildren) {
                  if (fileItem.mimeType === FOLDER_MIME_TYPE) continue;
                  const existing = commonMap.get(fileItem.id);
                  if (existing) {
                    if (fileItem.parents?.length && existing.prevParents.length === 0) {
                      existing.prevParents = [...fileItem.parents];
                    }
                  } else {
                    commonMap.set(fileItem.id, {
                      kind: 'common_file',
                      driveFileId: fileItem.id,
                      name: fileItem.name || fileItem.id,
                      sourceCustomerId: dup.id,
                      prevParents: fileItem.parents?.length ? [...fileItem.parents] : [child.id],
                      taskFileIds: [],
                      prevTaskFileFolderIds: {},
                      customerDocIds: [],
                    });
                  }
                }
              } catch (err: any) {
                warnings.push(
                  `${dup.nameKor || dup.name}의 '공통서류' 폴더를 조회하지 못했습니다: ${err?.message || err}`
                );
              }
            } else if (
              child.id !== keepRootFolderId &&
              !dupRootFolderIds.has(child.id) &&
              !folderMap.has(child.id)
            ) {
              const fileCount = await countFilesInDriveFolder(child.id);
              folderMap.set(child.id, {
                kind: 'other_folder',
                driveFileId: child.id,
                name: child.name || child.id,
                sourceCustomerId: dup.id,
                prevParents: child.parents?.length ? [...child.parents] : [dupRootFolderId],
                fileCount,
              });
            }
          }
        }
      } catch (err: any) {
        warnings.push(
          `${dup.nameKor || dup.name}의 고객 드라이브 폴더(${dupRootFolderId})를 조회하지 못했습니다: ${err?.message || err}`
        );
      }
    }

    // 2. Collect common documents from Firestore `customer_documents`
    const dupDocs = allDocsForVersionCheck.filter((x) => x.data.customerId === dup.id);
    for (const d of dupDocs) {
      const driveFileId = String(d.data.driveFileId || '').trim();
      if (!driveFileId) continue;
      const existing = commonMap.get(driveFileId);
      if (existing) {
        if (!existing.customerDocIds.includes(d.id)) existing.customerDocIds.push(d.id);
      } else {
        commonMap.set(driveFileId, {
          kind: 'common_file',
          driveFileId,
          name: String(d.data.fileName || d.data.name || driveFileId),
          sourceCustomerId: dup.id,
          prevParents: Array.from(knownCommonFolderIds),
          taskFileIds: [],
          prevTaskFileFolderIds: {},
          customerDocIds: [d.id],
        });
      }
    }

    // 3. Collect common documents from Firestore `task_files` (CUSTOMER scope or no taskId)
    const tfSnap = await getDocs(
      query(collection(db, 'task_files'), where('customerId', '==', dup.id))
    );
    for (const tf of tfSnap.docs) {
      const tfData = tf.data() || {};
      const driveFileId = String(tfData.driveFileId || '').trim();
      if (!driveFileId) continue;
      const isCommonScope = tfData.fileScope === 'CUSTOMER' || !tfData.taskId;
      if (!isCommonScope) continue;
      const existing = commonMap.get(driveFileId);
      if (existing) {
        if (!existing.taskFileIds.includes(tf.id)) existing.taskFileIds.push(tf.id);
        if (tfData.driveFolderId) {
          existing.prevTaskFileFolderIds[tf.id] = String(tfData.driveFolderId);
        }
        if (existing.prevParents.length === 0 && tfData.driveFolderId) {
          existing.prevParents = [String(tfData.driveFolderId)];
        }
      } else {
        commonMap.set(driveFileId, {
          kind: 'common_file',
          driveFileId,
          name: String(tfData.name || driveFileId),
          sourceCustomerId: dup.id,
          prevParents: tfData.driveFolderId
            ? [String(tfData.driveFolderId)]
            : Array.from(knownCommonFolderIds),
          taskFileIds: [tf.id],
          prevTaskFileFolderIds: tfData.driveFolderId
            ? { [tf.id]: String(tfData.driveFolderId) }
            : {},
          customerDocIds: [],
        });
      }
    }

    // 4. Collect task folders from Firestore `tasks`
    const tasksSnap = await getDocs(
      query(collection(db, 'tasks'), where('customerId', '==', dup.id))
    );
    for (const tDoc of tasksSnap.docs) {
      const tData = tDoc.data() || {};
      const folderId = String(tData.driveFolderId || '').trim();
      if (!folderId || folderId === keepRootFolderId || dupRootFolderIds.has(folderId)) continue;
      if (knownCommonFolderIds.has(folderId)) continue;
      const existing = folderMap.get(folderId);
      if (existing) {
        existing.kind = 'task_folder';
        if (tData.driveFolderName && existing.name === folderId) {
          existing.name = String(tData.driveFolderName);
        }
      } else {
        const fileCount = await countFilesInDriveFolder(folderId);
        folderMap.set(folderId, {
          kind: 'task_folder',
          driveFileId: folderId,
          name: String(
            tData.driveFolderName || tData.taskContent || tData.serialNumber || folderId
          ),
          sourceCustomerId: dup.id,
          prevParents: dupRootFolderId ? [dupRootFolderId] : [],
          fileCount,
        });
      }
    }

    // 5. Collect job seeker folders from Firestore `foreign_job_seekers`
    const seekersSnap = await getDocs(
      query(collection(db, 'foreign_job_seekers'), where('customerId', '==', dup.id))
    );
    for (const sDoc of seekersSnap.docs) {
      const sData = sDoc.data() || {};
      const folderId = String(sData.driveFolderId || '').trim();
      if (!folderId || folderId === keepRootFolderId || dupRootFolderIds.has(folderId)) continue;
      if (knownCommonFolderIds.has(folderId)) continue;
      const existing = folderMap.get(folderId);
      if (existing) {
        if (existing.kind === 'other_folder') existing.kind = 'seeker_folder';
      } else {
        const fileCount = await countFilesInDriveFolder(folderId);
        folderMap.set(folderId, {
          kind: 'seeker_folder',
          driveFileId: folderId,
          name: String(sData.driveFolderName || sData.managementNo || folderId),
          sourceCustomerId: dup.id,
          prevParents: dupRootFolderId ? [dupRootFolderId] : [],
          fileCount,
        });
      }
    }
  }

  // Deduplicate if a common file is somehow already inside a moved folder
  const movedFolderIds = new Set(folderMap.keys());
  const commonFiles = Array.from(commonMap.values()).filter(
    (cf) => !cf.prevParents.some((p) => movedFolderIds.has(p))
  );
  const folders = Array.from(folderMap.values());
  const totalFilesInFolders = folders.reduce((sum, f) => sum + (f.fileCount || 0), 0);

  // Build version-consolidation preview for customer_documents
  const docsByType = new Map<string, Array<{ id: string; data: Record<string, any> }>>();
  for (const item of allDocsForVersionCheck) {
    const dt = String(item.data.documentType || '').trim();
    if (!dt) continue;
    const arr = docsByType.get(dt) || [];
    arr.push(item);
    docsByType.set(dt, arr);
  }
  const docVersionMerges: DocVersionMergePreview[] = [];
  for (const [docType, items] of docsByType.entries()) {
    if (items.length < 2) continue;
    const sorted = [...items].sort((a, b) =>
      getDocSortKey(a.data, a.id).localeCompare(getDocSortKey(b.data, b.id))
    );
    const activeIds = new Set<string>();
    if (docType === 'alien_registration_card') {
      const fronts = sorted.filter((it) => it.data.documentSide === 'front');
      const backs = sorted.filter((it) => it.data.documentSide === 'back');
      const singles = sorted.filter(
        (it) => it.data.documentSide !== 'front' && it.data.documentSide !== 'back'
      );
      const latestFront = fronts[fronts.length - 1];
      const latestBack = backs[backs.length - 1];
      const latestSingle = singles[singles.length - 1];
      const latestFrontKey = latestFront ? getDocSortKey(latestFront.data, latestFront.id) : '';
      const latestBackKey = latestBack ? getDocSortKey(latestBack.data, latestBack.id) : '';
      const latestSideKey = latestFrontKey >= latestBackKey ? latestFrontKey : latestBackKey;
      const latestSingleKey = latestSingle ? getDocSortKey(latestSingle.data, latestSingle.id) : '';
      if (latestSingle && latestSingleKey > latestSideKey) {
        activeIds.add(latestSingle.id);
      } else {
        if (latestFront) activeIds.add(latestFront.id);
        if (latestBack) activeIds.add(latestBack.id);
        if (!latestFront && !latestBack && latestSingle) activeIds.add(latestSingle.id);
      }
    } else {
      activeIds.add(sorted[sorted.length - 1].id);
    }
    const activeItems = sorted.filter((it) => activeIds.has(it.id));
    const latestFileName = activeItems
      .map((it) => String(it.data.fileName || it.data.name || it.id))
      .join(', ');
    docVersionMerges.push({
      documentType: docType,
      label: getDocTypeLabel(docType),
      totalCount: sorted.length,
      latestFileName,
      archivedCount: Math.max(0, sorted.length - activeItems.length),
    });
  }

  return {
    commonFiles,
    folders,
    totalCommonFiles: commonFiles.length,
    totalFolders: folders.length,
    totalFilesInFolders,
    totalFiles: commonFiles.length + totalFilesInFolders,
    docVersionMerges,
    warnings,
  };
}

/**
 * Generates a downloadable backup JSON object BEFORE executing a merge,
 * including original Drive parent folder IDs for every file/folder to be moved.
 */
export async function buildMergeBackupPayload(
  group: DuplicateCustomerGroup,
  keepId: string,
  chosenFields: Record<string, any>,
  drivePreview?: DriveMovePreview | null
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

  const resolvedDrivePreview =
    drivePreview ?? (await buildCustomerDriveMovePreview(group, keepId));

  return {
    exportedAt: new Date().toISOString(),
    keepId,
    mergedIds: group.customers.filter((c) => c.id !== keepId).map((c) => c.id),
    reasons: group.reasons,
    chosenFields,
    customers: group.customers,
    relatedRecords,
    driveMovePlan: {
      commonFiles: resolvedDrivePreview.commonFiles,
      folders: resolvedDrivePreview.folders,
      totalCommonFiles: resolvedDrivePreview.totalCommonFiles,
      totalFolders: resolvedDrivePreview.totalFolders,
      totalFilesInFolders: resolvedDrivePreview.totalFilesInFolders,
      totalFiles: resolvedDrivePreview.totalFiles,
      docVersionMerges: resolvedDrivePreview.docVersionMerges,
      warnings: resolvedDrivePreview.warnings,
    },
  };
}

/**
 * Reconciles `customer_documents` for `keepId` so that for each `documentType`
 * (passport, alien_registration_card, profile_image), the most recent doc
 * is marked current (`isCurrent: true, status: 'active'`) and older ones are
 * marked previous (`isCurrent: false, status: 'archived'`).
 * - Preserves `alien_registration_card` front/back pair together when they are the latest!
 * - NEVER modifies `tasks.linkedDocuments` so existing task versions stay intact.
 * Returns snapshots for Undo.
 */
async function reconcileCustomerDocumentVersions(keepId: string): Promise<{
  docVersionSnapshots: DocVersionSnapshot[];
  taskLinkedDocSnapshots: TaskLinkedDocSnapshot[];
}> {
  const docVersionSnapshots: DocVersionSnapshot[] = [];
  const taskLinkedDocSnapshots: TaskLinkedDocSnapshot[] = [];

  const docsSnap = await getDocs(
    query(collection(db, 'customer_documents'), where('customerId', '==', keepId))
  );

  const docsByType = new Map<string, Array<{ id: string; data: Record<string, any> }>>();
  for (const d of docsSnap.docs) {
    const data = d.data() || {};
    if (data.status === 'deleted') continue;
    const dt = String(data.documentType || '').trim();
    if (!dt) continue;
    const arr = docsByType.get(dt) || [];
    arr.push({ id: d.id, data });
    docsByType.set(dt, arr);
  }

  const batchOps: Array<{ ref: ReturnType<typeof doc>; data: Record<string, any> }> = [];

  for (const [docType, items] of docsByType.entries()) {
    if (items.length < 2) continue;
    const sorted = [...items].sort((a, b) =>
      getDocSortKey(a.data, a.id).localeCompare(getDocSortKey(b.data, b.id))
    );

    const activeIds = new Set<string>();
    if (docType === 'alien_registration_card') {
      const fronts = sorted.filter((it) => it.data.documentSide === 'front');
      const backs = sorted.filter((it) => it.data.documentSide === 'back');
      const singles = sorted.filter(
        (it) => it.data.documentSide !== 'front' && it.data.documentSide !== 'back'
      );

      const latestFront = fronts[fronts.length - 1];
      const latestBack = backs[backs.length - 1];
      const latestSingle = singles[singles.length - 1];

      const latestFrontKey = latestFront ? getDocSortKey(latestFront.data, latestFront.id) : '';
      const latestBackKey = latestBack ? getDocSortKey(latestBack.data, latestBack.id) : '';
      const latestSideKey = latestFrontKey >= latestBackKey ? latestFrontKey : latestBackKey;
      const latestSingleKey = latestSingle ? getDocSortKey(latestSingle.data, latestSingle.id) : '';

      if (latestSingle && latestSingleKey > latestSideKey) {
        activeIds.add(latestSingle.id);
      } else {
        if (latestFront) activeIds.add(latestFront.id);
        if (latestBack) activeIds.add(latestBack.id);
        if (!latestFront && !latestBack && latestSingle) activeIds.add(latestSingle.id);
      }
    } else {
      activeIds.add(sorted[sorted.length - 1].id);
    }

    sorted.forEach((item, idx) => {
      const nextVersion = idx + 1;
      const isLatest = activeIds.has(item.id);
      const nextStatus = isLatest ? 'active' : 'archived';

      docVersionSnapshots.push({
        docId: item.id,
        prevIsCurrent: typeof item.data.isCurrent === 'boolean' ? item.data.isCurrent : null,
        prevStatus: typeof item.data.status === 'string' ? item.data.status : null,
        prevVersion: typeof item.data.version === 'number' ? item.data.version : null,
      });

      if (
        item.data.isCurrent !== isLatest ||
        item.data.status !== nextStatus ||
        item.data.version !== nextVersion
      ) {
        batchOps.push({
          ref: doc(db, 'customer_documents', item.id),
          data: {
            isCurrent: isLatest,
            status: nextStatus,
            version: nextVersion,
          },
        });
      }
    });
  }

  for (let i = 0; i < batchOps.length; i += 400) {
    const chunk = batchOps.slice(i, i + 400);
    const batch = writeBatch(db);
    for (const op of chunk) {
      batch.update(op.ref, op.data);
    }
    await batch.commit();
  }

  return { docVersionSnapshots, taskLinkedDocSnapshots };
}

/**
 * Applies a duplicate customer merge:
 *   1. Moves `customerId` (and `scopeKey` in `task_files`) in ALL 8 referencing collections to `keepId`.
 *   2. Reconciles `customer_documents` versions (most recent = current, older = previous/archived).
 *   3. Moves Drive files (common docs -> keep's 공통서류 folder) & task/seeker folders (whole folder -> keep's root folder)
 *      by ID without copying (file IDs preserved, same-name files kept, empty old folders NEVER deleted).
 *   4. Does NOT delete duplicate customer docs; marks them with `mergedInto: keepId`.
 *   5. Stores rollback metadata & any failed Drive items in `admin_settings/customer_merge_history/logs/{mergeId}`.
 */
export async function applyCustomerMerge(
  group: DuplicateCustomerGroup,
  keepId: string,
  chosenFields: Record<string, any>,
  adminUser: { uid: string; displayName: string },
  drivePreview?: DriveMovePreview | null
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

  const keepSnap = await getDoc(doc(db, 'customers', keepId));
  const previousKeepData = keepSnap.exists() ? (keepSnap.data() as Record<string, any>) : {};

  // Prepare Drive plan BEFORE reassigning customerId in Firestore
  const resolvedDrivePreview =
    drivePreview ?? (await buildCustomerDriveMovePreview(group, keepId));

  // Gather all Firestore documents to reassign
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

  // Prepare kept customer update (NEVER allow choosing another customer's driveFolderId;
  // always keep keepCustomer's own driveFolderId, and ONLY inherit if keepCustomer has none).
  const safeKeepUpdate: Record<string, any> = {
    ...chosenFields,
    updatedAt: nowIso,
  };
  delete safeKeepUpdate.driveFolderId;

  if (typeof safeKeepUpdate.name !== 'string' || !safeKeepUpdate.name.trim()) {
    safeKeepUpdate.name = previousKeepData.name || keepCustomer.name || '';
  }

  const ownKeepDriveFolderId = String(previousKeepData.driveFolderId || '').trim();
  let inheritedDriveFolder = false;
  let keepDriveFolderId = ownKeepDriveFolderId;
  if (!keepDriveFolderId) {
    const inheritedFromDup = mergedCustomers
      .map((c) => String(c.driveFolderId || '').trim())
      .find(Boolean);
    if (inheritedFromDup) {
      keepDriveFolderId = inheritedFromDup;
      safeKeepUpdate.driveFolderId = inheritedFromDup;
      inheritedDriveFolder = true;
    }
  }

  // Save rollback log BEFORE moving ANY Drive files or Firestore docs (status: '진행 중')
  let keepCommonFolderId = '';
  const movedDriveItems: MovedDriveItem[] = [];
  const failedDriveItems: FailedDriveMoveItem[] = [];

  const initialHistoryEntry: CustomerMergeHistoryEntry = stripUndefinedDeep({
    id: mergeLogId,
    keepId,
    keepName: String(safeKeepUpdate.nameKor || safeKeepUpdate.name || keepCustomer.name || keepId),
    mergedIds: mergedCustomers.map((c) => c.id),
    mergedNames: mergedCustomers.map((c) => String(c.nameKor || c.name || c.id)),
    previousKeepData,
    movedDocs,
    keepDriveFolderId,
    keepCommonFolderId,
    inheritedDriveFolder,
    movedDriveItems: [],
    failedDriveItems: [],
    failedDriveUndoItems: [],
    firestoreUndone: false,
    docVersionSnapshots: [],
    taskLinkedDocSnapshots: [],
    createdAt: nowIso,
    executedByUid: adminUser.uid,
    executedByName: adminUser.displayName,
    status: '진행 중',
    undone: false,
  });
  await setDoc(mergeLogRef, initialHistoryEntry);

  const persistDriveMoveProgress = async () => {
    await updateDoc(
      mergeLogRef,
      stripUndefinedDeep({
        keepDriveFolderId,
        keepCommonFolderId,
        movedDriveItems,
        failedDriveItems,
      })
    );
  };

  const hasDriveWork =
    resolvedDrivePreview.commonFiles.length > 0 || resolvedDrivePreview.folders.length > 0;

  if (hasDriveWork) {
    try {
      const custFolderRes = await ensureCustomerFolder(keepId, {
        ...previousKeepData,
        ...safeKeepUpdate,
        driveFolderId: keepDriveFolderId || undefined,
        name: safeKeepUpdate.nameKor || safeKeepUpdate.name || '고객',
      });
      keepDriveFolderId = custFolderRes.folderId;
      keepCommonFolderId = custFolderRes.subfolders?.common || custFolderRes.folderId;
      if (!ownKeepDriveFolderId) {
        safeKeepUpdate.driveFolderId = keepDriveFolderId;
      }
      await persistDriveMoveProgress();
    } catch (folderErr: any) {
      const msg = folderErr?.message || '남길 고객 폴더 준비 실패';
      for (const cf of resolvedDrivePreview.commonFiles) {
        failedDriveItems.push(
          buildCleanFailedDriveMoveItem({
            kind: 'common_file',
            driveFileId: cf.driveFileId,
            name: cf.name,
            sourceCustomerId: cf.sourceCustomerId,
            prevParents: cf.prevParents,
            targetParentId: '',
            taskFileIds: cf.taskFileIds,
            prevTaskFileFolderIds: cf.prevTaskFileFolderIds,
            customerDocIds: cf.customerDocIds,
            error: msg,
          })
        );
      }
      for (const f of resolvedDrivePreview.folders) {
        failedDriveItems.push(
          buildCleanFailedDriveMoveItem({
            kind: f.kind,
            driveFileId: f.driveFileId,
            name: f.name,
            sourceCustomerId: f.sourceCustomerId,
            prevParents: f.prevParents,
            targetParentId: '',
            fileCount: f.fileCount,
            error: msg,
          })
        );
      }
      await persistDriveMoveProgress();
    }

    if (keepDriveFolderId && keepCommonFolderId) {
      // 1. Move common document files into keep's 공통서류 folder (persist after EACH item)
      for (const cf of resolvedDrivePreview.commonFiles) {
        if (cf.prevParents.includes(keepCommonFolderId)) continue;
        try {
          const moveRes = await moveDriveFile(cf.driveFileId, keepCommonFolderId, undefined, {
            removeCurrentParents: true,
          });
          const recordedPrevParents =
            moveRes.prevParents && moveRes.prevParents.length > 0
              ? moveRes.prevParents
              : cf.prevParents;
          movedDriveItems.push(
            buildCleanMovedDriveItem({
              kind: 'common_file',
              driveFileId: cf.driveFileId,
              name: cf.name,
              sourceCustomerId: cf.sourceCustomerId,
              prevParents: recordedPrevParents,
              targetParentId: keepCommonFolderId,
              taskFileIds: cf.taskFileIds,
              prevTaskFileFolderIds: cf.prevTaskFileFolderIds,
              customerDocIds: cf.customerDocIds,
            })
          );

          // Update task_files.driveFolderId for moved common files
          for (const tfId of cf.taskFileIds) {
            pendingUpdates.push({
              ref: doc(db, 'task_files', tfId),
              data: { driveFolderId: keepCommonFolderId },
            });
          }
        } catch (err: any) {
          failedDriveItems.push(
            buildCleanFailedDriveMoveItem({
              kind: 'common_file',
              driveFileId: cf.driveFileId,
              name: cf.name,
              sourceCustomerId: cf.sourceCustomerId,
              prevParents: cf.prevParents,
              targetParentId: keepCommonFolderId,
              taskFileIds: cf.taskFileIds,
              prevTaskFileFolderIds: cf.prevTaskFileFolderIds,
              customerDocIds: cf.customerDocIds,
              error: err?.message || String(err),
            })
          );
        }
        await persistDriveMoveProgress();
      }

      // 2. Move task / job seeker folders whole directly under keep's root folder (persist after EACH item)
      for (const f of resolvedDrivePreview.folders) {
        if (f.driveFileId === keepDriveFolderId || f.prevParents.includes(keepDriveFolderId)) {
          continue;
        }
        try {
          const moveRes = await moveDriveFile(f.driveFileId, keepDriveFolderId, undefined, {
            removeCurrentParents: true,
          });
          const recordedPrevParents =
            moveRes.prevParents && moveRes.prevParents.length > 0
              ? moveRes.prevParents
              : f.prevParents;
          movedDriveItems.push(
            buildCleanMovedDriveItem({
              kind: f.kind,
              driveFileId: f.driveFileId,
              name: f.name,
              sourceCustomerId: f.sourceCustomerId,
              prevParents: recordedPrevParents,
              targetParentId: keepDriveFolderId,
              fileCount: f.fileCount,
            })
          );
        } catch (err: any) {
          failedDriveItems.push(
            buildCleanFailedDriveMoveItem({
              kind: f.kind,
              driveFileId: f.driveFileId,
              name: f.name,
              sourceCustomerId: f.sourceCustomerId,
              prevParents: f.prevParents,
              targetParentId: keepDriveFolderId,
              fileCount: f.fileCount,
              error: err?.message || String(err),
            })
          );
        }
        await persistDriveMoveProgress();
      }
    }
  }

  pendingUpdates.push({
    ref: doc(db, 'customers', keepId),
    data: stripUndefinedDeep(safeKeepUpdate),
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

  // Commit Firestore reassignment in chunks of 400
  for (let i = 0; i < pendingUpdates.length; i += 400) {
    const chunk = pendingUpdates.slice(i, i + 400);
    const batch = writeBatch(db);
    for (const op of chunk) {
      batch.update(op.ref, op.data);
    }
    await batch.commit();
  }

  // Reconcile customer_documents versions (most recent = current, rest = archived/previous; preserves ARC front/back pair)
  const { docVersionSnapshots, taskLinkedDocSnapshots } =
    await reconcileCustomerDocumentVersions(keepId);

  const historyEntry: CustomerMergeHistoryEntry = stripUndefinedDeep({
    ...initialHistoryEntry,
    keepDriveFolderId,
    keepCommonFolderId,
    movedDriveItems,
    failedDriveItems,
    docVersionSnapshots,
    taskLinkedDocSnapshots,
    status: '완료',
    undone: false,
  });

  await updateDoc(
    mergeLogRef,
    stripUndefinedDeep({
      keepDriveFolderId,
      keepCommonFolderId,
      movedDriveItems,
      failedDriveItems,
      docVersionSnapshots,
      taskLinkedDocSnapshots,
      status: '완료',
    })
  );
  return historyEntry;
}

/**
 * Retries ONLY the failed Drive file/folder moves stored on a merge history entry.
 * Strips all `undefined` fields before writing to Firestore and persists progress after each item.
 */
export async function retryFailedDriveMoves(mergeLogId: string): Promise<{
  succeededCount: number;
  failedDriveItems: FailedDriveMoveItem[];
  updatedEntry: CustomerMergeHistoryEntry;
}> {
  const logRef = doc(MERGE_HISTORY_SUBCOLLECTION, mergeLogId);
  const logSnap = await getDoc(logRef);
  if (!logSnap.exists()) {
    throw new Error('합치기 기록을 찾을 수 없습니다.');
  }
  const entry = { id: logSnap.id, ...(logSnap.data() as any) } as CustomerMergeHistoryEntry;
  if (entry.undone || entry.status === '되돌림 진행 중' || entry.status === '되돌림 완료') {
    throw new Error('되돌리기가 진행 중이거나 이미 완료된 작업입니다.');
  }
  const failedList = entry.failedDriveItems || [];
  if (failedList.length === 0) {
    return { succeededCount: 0, failedDriveItems: [], updatedEntry: entry };
  }

  let keepDriveFolderId = entry.keepDriveFolderId || '';
  let keepCommonFolderId = entry.keepCommonFolderId || '';

  if (!keepDriveFolderId || !keepCommonFolderId) {
    const keepSnap = await getDoc(doc(db, 'customers', entry.keepId));
    const keepData = keepSnap.exists() ? keepSnap.data() : { name: entry.keepName };
    const custFolderRes = await ensureCustomerFolder(entry.keepId, keepData);
    keepDriveFolderId = custFolderRes.folderId;
    keepCommonFolderId = custFolderRes.subfolders?.common || custFolderRes.folderId;
    await updateDoc(doc(db, 'customers', entry.keepId), {
      driveFolderId: keepDriveFolderId,
    });
  }

  const nextMoved: MovedDriveItem[] = (entry.movedDriveItems || []).map((it) =>
    buildCleanMovedDriveItem(it)
  );
  const remainingFailed: FailedDriveMoveItem[] = [];
  let succeededCount = 0;

  for (let idx = 0; idx < failedList.length; idx++) {
    const item = failedList[idx];
    const targetParentId =
      item.targetParentId ||
      (item.kind === 'common_file' ? keepCommonFolderId : keepDriveFolderId);
    try {
      const moveRes = await moveDriveFile(item.driveFileId, targetParentId, undefined, {
        removeCurrentParents: true,
      });
      const recordedPrevParents =
        moveRes.prevParents && moveRes.prevParents.length > 0
          ? moveRes.prevParents
          : item.prevParents;
      nextMoved.push(
        buildCleanMovedDriveItem({
          kind: item.kind,
          driveFileId: item.driveFileId,
          name: item.name,
          sourceCustomerId: item.sourceCustomerId,
          prevParents: recordedPrevParents,
          targetParentId,
          fileCount: item.fileCount,
          taskFileIds: item.taskFileIds,
          prevTaskFileFolderIds: item.prevTaskFileFolderIds,
          customerDocIds: item.customerDocIds,
        })
      );
      if (item.kind === 'common_file' && item.taskFileIds?.length) {
        for (const tfId of item.taskFileIds) {
          await updateDoc(doc(db, 'task_files', tfId), { driveFolderId: targetParentId });
        }
      }
      succeededCount++;
    } catch (err: any) {
      remainingFailed.push(
        buildCleanFailedDriveMoveItem({
          ...item,
          targetParentId,
          error: err?.message || String(err),
        })
      );
    }

    // Persist progress after EACH item so interrupted retries never lose state
    const untouchedRemaining = failedList
      .slice(idx + 1)
      .map((f) => buildCleanFailedDriveMoveItem(f));
    await updateDoc(
      logRef,
      stripUndefinedDeep({
        keepDriveFolderId,
        keepCommonFolderId,
        movedDriveItems: nextMoved,
        failedDriveItems: [...remainingFailed, ...untouchedRemaining],
      })
    );
  }

  const updatedEntry: CustomerMergeHistoryEntry = stripUndefinedDeep({
    ...entry,
    keepDriveFolderId,
    keepCommonFolderId,
    movedDriveItems: nextMoved,
    failedDriveItems: remainingFailed,
  });

  return { succeededCount, failedDriveItems: remainingFailed, updatedEntry };
}

/**
 * Fetches recent customer merge history entries for Undo & Drive retry.
 */
export async function listCustomerMergeHistory(): Promise<CustomerMergeHistoryEntry[]> {
  const snap = await getDocs(query(MERGE_HISTORY_SUBCOLLECTION, orderBy('createdAt', 'desc')));
  return snap.docs.map((d) => ({ id: d.id, ...(d.data() as any) } as CustomerMergeHistoryEntry));
}

/**
 * Reverses a previously executed customer merge:
 *   - Moves Drive files/folders back to their recorded original `prevParents`.
 *   - Restores `task_files.driveFolderId`.
 *   - Restores `customer_documents` version/isCurrent/status snapshots.
 *   - Restores `tasks.linkedDocuments` snapshots.
 *   - Restores all moved docs' original `customerId` & `scopeKey`.
 *   - Unmarks merged duplicate customer docs and restores kept customer fields.
 *   - If ANY Drive item fails to move back, keeps status as `'되돌림 진행 중'` (`undone: false`)
 *     and persists `failedDriveUndoItems` so the user can retry ONLY those failed undo items.
 */
export async function undoCustomerMerge(mergeLogId: string): Promise<{
  driveUndoFailures: FailedDriveUndoItem[];
  updatedEntry: CustomerMergeHistoryEntry;
}> {
  const logRef = doc(MERGE_HISTORY_SUBCOLLECTION, mergeLogId);
  const logSnap = await getDoc(logRef);
  if (!logSnap.exists()) {
    throw new Error('합치기 기록을 찾을 수 없습니다.');
  }
  const entry = { id: logSnap.id, ...(logSnap.data() as any) } as CustomerMergeHistoryEntry;
  if (entry.undone && entry.status === '되돌림 완료') {
    throw new Error('이미 되돌린 작업입니다.');
  }

  const nowIso = new Date().toISOString();
  const driveUndoFailures: FailedDriveUndoItem[] = [];
  const remainingMovedItems: MovedDriveItem[] = [];
  const pendingUpdates: Array<{
    ref: ReturnType<typeof doc>;
    data: Record<string, any>;
  }> = [];

  // 1. Move Drive files & folders back to original parent folders
  const itemsToRestore = entry.movedDriveItems || [];
  for (const movedItem of itemsToRestore) {
    const restoreParents = (movedItem.prevParents || []).filter(
      (p) => p && p !== movedItem.targetParentId
    );
    if (restoreParents.length === 0) continue;
    try {
      await moveDriveFile(
        movedItem.driveFileId,
        restoreParents.join(','),
        movedItem.targetParentId || undefined
      );
      // Restore task_files.driveFolderId if recorded
      if (movedItem.prevTaskFileFolderIds) {
        for (const [tfId, prevFolderId] of Object.entries(movedItem.prevTaskFileFolderIds)) {
          pendingUpdates.push({
            ref: doc(db, 'task_files', tfId),
            data: { driveFolderId: prevFolderId },
          });
        }
      }
    } catch (err: any) {
      const cleanMoved = buildCleanMovedDriveItem(movedItem);
      remainingMovedItems.push(cleanMoved);
      driveUndoFailures.push(
        buildCleanFailedDriveUndoItem({
          ...cleanMoved,
          error: err?.message || String(err),
        })
      );
    }
  }

  // Run Firestore rollback steps ONLY if not already rolled back
  if (!entry.firestoreUndone) {
    // 2. Restore customer_documents version / isCurrent / status snapshots
    for (const snap of entry.docVersionSnapshots || []) {
      const restorePayload: Record<string, any> = {};
      if (snap.prevIsCurrent !== null) restorePayload.isCurrent = snap.prevIsCurrent;
      if (snap.prevStatus !== null) restorePayload.status = snap.prevStatus;
      if (snap.prevVersion !== null) restorePayload.version = snap.prevVersion;
      if (Object.keys(restorePayload).length > 0) {
        pendingUpdates.push({
          ref: doc(db, 'customer_documents', snap.docId),
          data: restorePayload,
        });
      }
    }

    // 3. Restore tasks.linkedDocuments snapshots
    for (const snap of entry.taskLinkedDocSnapshots || []) {
      if (snap.prevLinkedDocuments !== null) {
        pendingUpdates.push({
          ref: doc(db, 'tasks', snap.taskId),
          data: { linkedDocuments: snap.prevLinkedDocuments },
        });
      }
    }

    // 4. Restore every moved doc's original customerId & scopeKey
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

    // 5. Unmark merged customer docs so they reappear in lists/search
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

    // 6. Restore kept customer fields that existed prior to merge (including driveFolderId)
    if (entry.keepId && entry.previousKeepData && Object.keys(entry.previousKeepData).length > 0) {
      const restoreKeep: Record<string, any> = {};
      for (const field of MERGEABLE_CUSTOMER_FIELDS) {
        if (field.key in entry.previousKeepData) {
          restoreKeep[field.key] = entry.previousKeepData[field.key];
        }
      }
      if ('driveFolderId' in entry.previousKeepData) {
        restoreKeep.driveFolderId = entry.previousKeepData.driveFolderId;
      } else if (entry.inheritedDriveFolder) {
        restoreKeep.driveFolderId = deleteField();
      }
      restoreKeep.updatedAt = nowIso;
      pendingUpdates.push({
        ref: doc(db, 'customers', entry.keepId),
        data: restoreKeep,
      });
    }
  }

  for (let i = 0; i < pendingUpdates.length; i += 400) {
    const chunk = pendingUpdates.slice(i, i + 400);
    const batch = writeBatch(db);
    for (const op of chunk) {
      batch.update(op.ref, op.data);
    }
    await batch.commit();
  }

  const allDriveRestored = driveUndoFailures.length === 0;
  const logPatch: Record<string, any> = stripUndefinedDeep({
    status: allDriveRestored ? '되돌림 완료' : '되돌림 진행 중',
    undone: allDriveRestored,
    firestoreUndone: true,
    movedDriveItems: remainingMovedItems,
    failedDriveUndoItems: driveUndoFailures,
    ...(allDriveRestored ? { undoneAt: nowIso } : {}),
  });

  await updateDoc(logRef, logPatch);

  const updatedEntry: CustomerMergeHistoryEntry = stripUndefinedDeep({
    ...entry,
    ...logPatch,
  });

  return { driveUndoFailures, updatedEntry };
}

/**
 * Retries ONLY the Drive items that failed during `undoCustomerMerge`.
 * Marks status as `'되돌림 완료'` (`undone: true`) ONLY once every failed Drive undo item succeeds.
 */
export async function retryFailedDriveUndo(mergeLogId: string): Promise<{
  succeededCount: number;
  failedDriveUndoItems: FailedDriveUndoItem[];
  updatedEntry: CustomerMergeHistoryEntry;
}> {
  const logRef = doc(MERGE_HISTORY_SUBCOLLECTION, mergeLogId);
  const logSnap = await getDoc(logRef);
  if (!logSnap.exists()) {
    throw new Error('합치기 기록을 찾을 수 없습니다.');
  }
  const entry = { id: logSnap.id, ...(logSnap.data() as any) } as CustomerMergeHistoryEntry;
  if (entry.undone && entry.status === '되돌림 완료') {
    throw new Error('이미 되돌림 완료된 작업입니다.');
  }

  const failedUndoList = entry.failedDriveUndoItems || [];
  if (failedUndoList.length === 0) {
    const nowIso = new Date().toISOString();
    await updateDoc(logRef, {
      status: '되돌림 완료',
      undone: true,
      undoneAt: nowIso,
      movedDriveItems: [],
      failedDriveUndoItems: [],
    });
    return {
      succeededCount: 0,
      failedDriveUndoItems: [],
      updatedEntry: {
        ...entry,
        status: '되돌림 완료',
        undone: true,
        undoneAt: nowIso,
        movedDriveItems: [],
        failedDriveUndoItems: [],
      },
    };
  }

  const remainingFailedUndo: FailedDriveUndoItem[] = [];
  let succeededCount = 0;

  for (let idx = 0; idx < failedUndoList.length; idx++) {
    const item = failedUndoList[idx];
    const restoreParents = (item.prevParents || []).filter(
      (p) => p && p !== item.targetParentId
    );
    if (restoreParents.length === 0) {
      succeededCount++;
    } else {
      try {
        await moveDriveFile(
          item.driveFileId,
          restoreParents.join(','),
          item.targetParentId || undefined
        );
        if (item.prevTaskFileFolderIds) {
          for (const [tfId, prevFolderId] of Object.entries(item.prevTaskFileFolderIds)) {
            await updateDoc(doc(db, 'task_files', tfId), { driveFolderId: prevFolderId });
          }
        }
        succeededCount++;
      } catch (err: any) {
        remainingFailedUndo.push(
          buildCleanFailedDriveUndoItem({
            ...item,
            error: err?.message || String(err),
          })
        );
      }
    }

    const untouched = failedUndoList
      .slice(idx + 1)
      .map((u) => buildCleanFailedDriveUndoItem(u));
    const currentRemaining = [...remainingFailedUndo, ...untouched];
    const isFinished = idx === failedUndoList.length - 1 && currentRemaining.length === 0;
    const nowIso = new Date().toISOString();

    await updateDoc(
      logRef,
      stripUndefinedDeep({
        status: isFinished ? '되돌림 완료' : '되돌림 진행 중',
        undone: isFinished,
        movedDriveItems: currentRemaining.map((u) => buildCleanMovedDriveItem(u)),
        failedDriveUndoItems: currentRemaining,
        ...(isFinished ? { undoneAt: nowIso } : {}),
      })
    );
  }

  const allDone = remainingFailedUndo.length === 0;
  const nowIso = new Date().toISOString();
  const updatedEntry: CustomerMergeHistoryEntry = stripUndefinedDeep({
    ...entry,
    status: allDone ? '되돌림 완료' : '되돌림 진행 중',
    undone: allDone,
    movedDriveItems: remainingFailedUndo.map((u) => buildCleanMovedDriveItem(u)),
    failedDriveUndoItems: remainingFailedUndo,
    ...(allDone ? { undoneAt: nowIso } : {}),
  });

  return {
    succeededCount,
    failedDriveUndoItems: remainingFailedUndo,
    updatedEntry,
  };
}
