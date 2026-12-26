import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  where,
  writeBatch,
} from 'firebase/firestore';
import { db } from '../firebase';
import { normalizeName } from '../lib/utils';
import type { Customer, Task } from '../types';
import {
  isContactEquivalent,
  type CustomerMatchCandidate,
} from '../utils/customerMatcher';
import {
  isMergedCustomer,
  lookupExistingCustomerInFirestore,
} from './customerLookupService';
import { callEntitySyncApi } from './entitySyncApiClient';
import { fetchOwnTasksForCurrentUser, isOwnTaskScope } from '../utils/scopedFirestoreQuery';

export interface CustomerNameSnapshot {
  name?: string | null;
  nameKor?: string | null;
}

export interface CustomerNameMismatchItem {
  customerId: string;
  currentName: string;
  currentNameKor: string;
  nextName: string;
  nextNameKor: string;
  currentDisplay: string;
  nextDisplay: string;
  latestTaskId: string;
  latestTaskSerialNumber: string;
  latestTaskTimestampMs: number | null;
  latestTaskTimestampSource: 'updatedAt' | 'createdAt' | 'none';
  totalTasksCount: number;
}

export interface PropagateCustomerNameResult {
  updatedTasksCount: number;
  updatedSeekersCount: number;
}

const MAX_BATCH_OPS = 400;

export function normalizeNameValue(value?: string | null): string {
  return typeof value === 'string' ? value.trim() : '';
}

export function hasCustomerNameChanged(
  initial: CustomerNameSnapshot | null | undefined,
  current: CustomerNameSnapshot | null | undefined
): boolean {
  if (!initial) return false;
  return (
    normalizeNameValue(initial.name) !== normalizeNameValue(current?.name) ||
    normalizeNameValue(initial.nameKor) !== normalizeNameValue(current?.nameKor)
  );
}

export function formatCustomerDisplayName(
  name?: string | null,
  nameKor?: string | null
): string {
  const eng = normalizeNameValue(name);
  const kor = normalizeNameValue(nameKor);
  if (eng && kor && eng !== kor) {
    return `${eng} (${kor})`;
  }
  if (eng) return eng;
  if (kor) return kor;
  return '(이름 없음)';
}

export function parseRecordTimestampMs(value: unknown): number | null {
  if (value === undefined || value === null || value === '') return null;
  if (typeof value === 'number') {
    return Number.isFinite(value) && value > 0 ? value : null;
  }
  if (value instanceof Date) {
    const ms = value.getTime();
    return Number.isFinite(ms) ? ms : null;
  }
  if (typeof value === 'object') {
    const obj = value as any;
    if (typeof obj.toMillis === 'function') {
      try {
        const ms = obj.toMillis();
        return Number.isFinite(ms) ? ms : null;
      } catch {
        return null;
      }
    }
    if (typeof obj.seconds === 'number') {
      const nanos = typeof obj.nanoseconds === 'number' ? obj.nanoseconds : 0;
      return obj.seconds * 1000 + Math.floor(nanos / 1_000_000);
    }
    if (typeof obj._seconds === 'number') {
      const nanos = typeof obj._nanoseconds === 'number' ? obj._nanoseconds : 0;
      return obj._seconds * 1000 + Math.floor(nanos / 1_000_000);
    }
    return null;
  }
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!trimmed) return null;
    const ms = Date.parse(trimmed);
    return Number.isFinite(ms) ? ms : null;
  }
  return null;
}

export function getTaskRecencyInfo(task: {
  updatedAt?: unknown;
  createdAt?: unknown;
}): {
  primaryMs: number | null;
  createdMs: number | null;
  source: 'updatedAt' | 'createdAt' | 'none';
} {
  const updatedMs = parseRecordTimestampMs(task?.updatedAt);
  const createdMs = parseRecordTimestampMs(task?.createdAt);
  if (updatedMs !== null) {
    return { primaryMs: updatedMs, createdMs, source: 'updatedAt' };
  }
  if (createdMs !== null) {
    return { primaryMs: createdMs, createdMs, source: 'createdAt' };
  }
  return { primaryMs: null, createdMs: null, source: 'none' };
}

export function pickMostRecentlyModifiedTask<
  T extends { id: string; updatedAt?: unknown; createdAt?: unknown }
>(tasks: T[]): T | null {
  if (!tasks || tasks.length === 0) return null;
  let best = tasks[0];
  let bestInfo = getTaskRecencyInfo(best);

  for (let i = 1; i < tasks.length; i++) {
    const candidate = tasks[i];
    const candInfo = getTaskRecencyInfo(candidate);

    const bestHasTs = bestInfo.primaryMs !== null;
    const candHasTs = candInfo.primaryMs !== null;

    if (candHasTs && !bestHasTs) {
      best = candidate;
      bestInfo = candInfo;
      continue;
    }
    if (!candHasTs && bestHasTs) {
      continue;
    }

    if (candHasTs && bestHasTs && candInfo.primaryMs !== bestInfo.primaryMs) {
      if ((candInfo.primaryMs as number) > (bestInfo.primaryMs as number)) {
        best = candidate;
        bestInfo = candInfo;
      }
      continue;
    }

    const bestCreated = bestInfo.createdMs ?? -Infinity;
    const candCreated = candInfo.createdMs ?? -Infinity;
    if (candCreated !== bestCreated) {
      if (candCreated > bestCreated) {
        best = candidate;
        bestInfo = candInfo;
      }
      continue;
    }

    if (String(candidate.id) > String(best.id)) {
      best = candidate;
      bestInfo = candInfo;
    }
  }

  return best;
}

export function computeCustomerNameMismatches(
  customers: Customer[],
  tasks: Task[]
): CustomerNameMismatchItem[] {
  const tasksByCustomerId = new Map<string, Task[]>();
  for (const task of tasks) {
    if (!task || task.isDeleted) continue;
    const cid = typeof task.customerId === 'string' ? task.customerId.trim() : '';
    if (!cid) continue;
    const list = tasksByCustomerId.get(cid);
    if (list) {
      list.push(task);
    } else {
      tasksByCustomerId.set(cid, [task]);
    }
  }

  const mismatches: CustomerNameMismatchItem[] = [];

  for (const customer of customers) {
    if (!customer || !customer.id || isMergedCustomer(customer)) continue;
    const customerTasks = tasksByCustomerId.get(customer.id);
    if (!customerTasks || customerTasks.length === 0) continue;

    const latestTask = pickMostRecentlyModifiedTask(customerTasks);
    if (!latestTask) continue;

    const currentName = normalizeNameValue(customer.name);
    const currentNameKor = normalizeNameValue(customer.nameKor);
    const nextName = normalizeNameValue(latestTask.customerName);
    const nextNameKor = normalizeNameValue(latestTask.customerNameKor);

    // Never overwrite a customer's primary name with an empty string
    if (!nextName) continue;

    if (currentName === nextName && currentNameKor === nextNameKor) {
      continue;
    }

    const recency = getTaskRecencyInfo(latestTask);

    mismatches.push({
      customerId: customer.id,
      currentName,
      currentNameKor,
      nextName,
      nextNameKor,
      currentDisplay: formatCustomerDisplayName(currentName, currentNameKor),
      nextDisplay: formatCustomerDisplayName(nextName, nextNameKor),
      latestTaskId: latestTask.id,
      latestTaskSerialNumber: latestTask.serialNumber || '',
      latestTaskTimestampMs: recency.primaryMs,
      latestTaskTimestampSource: recency.source,
      totalTasksCount: customerTasks.length,
    });
  }

  mismatches.sort((a, b) => {
    const tsA = a.latestTaskTimestampMs ?? -Infinity;
    const tsB = b.latestTaskTimestampMs ?? -Infinity;
    if (tsA !== tsB) return tsB - tsA;
    return a.currentDisplay.localeCompare(b.currentDisplay, 'ko');
  });

  return mismatches;
}

/**
 * Looks up the existing customer for an existing task save without creating duplicates
 * when only the customer name was edited:
 * 1) If customerId exists, resolves that exact customer directly.
 * 2) Otherwise, searches by pre-edit name + contact first (including exact name query
 *    filtered by contact equivalence), then falls back to current candidate fields.
 */
export async function lookupExistingCustomerForExistingTaskSave(params: {
  customerId?: string | null;
  initialName?: string | null;
  initialNameKor?: string | null;
  initialContact?: string | null;
  currentName?: string | null;
  currentNameKor?: string | null;
  currentContact?: string | null;
  registrationNumber?: string | null;
  passportNumber?: string | null;
  birthDate?: string | null;
  email?: string | null;
}): Promise<Customer | null> {
  const directCustomerId = (params.customerId || '').trim();
  const initialName = normalizeNameValue(params.initialName);
  const initialNameKor = normalizeNameValue(params.initialNameKor);
  const initialContact = (params.initialContact || '').trim();
  const currentName = normalizeNameValue(params.currentName);
  const currentNameKor = normalizeNameValue(params.currentNameKor);
  const currentContact = (params.currentContact || '').trim();

  // 1. Direct customerId lookup
  if (directCustomerId) {
    const directCandidate: CustomerMatchCandidate = {
      customerId: directCustomerId,
      name: currentName || initialName,
      nameKor: currentNameKor || initialNameKor,
      contact: currentContact || initialContact,
      registrationNumber: params.registrationNumber,
      passportNumber: params.passportNumber,
      birthDate: params.birthDate,
      email: params.email,
    };
    const foundById = await lookupExistingCustomerInFirestore(directCandidate);
    if (foundById) return foundById;
  }

  // 2. Pre-edit name + pre-edit contact lookup (prevents duplicate customer creation on rename)
  const preContact = initialContact || currentContact;
  if (initialName || initialNameKor) {
    const preCandidate: CustomerMatchCandidate = {
      customerId: null,
      name: initialName,
      nameKor: initialNameKor,
      contact: preContact,
      registrationNumber: params.registrationNumber,
      passportNumber: params.passportNumber,
      birthDate: params.birthDate,
      email: params.email,
    };
    const foundByPre = await lookupExistingCustomerInFirestore(preCandidate);
    if (foundByPre) return foundByPre;

    // Extra exact-name + contact-equivalence check in case stored contact formatting
    // did not match standard contact variants
    if (preContact) {
      const customersCol = collection(db, 'customers');
      const byId = new Map<string, Customer>();
      if (initialName) {
        const snapName = await getDocs(
          query(customersCol, where('name', '==', initialName), limit(25))
        );
        for (const d of snapName.docs) {
          const data = { id: d.id, ...d.data() } as Customer;
          if (!isMergedCustomer(data)) byId.set(d.id, data);
        }
      }
      if (initialNameKor) {
        const snapKor = await getDocs(
          query(customersCol, where('nameKor', '==', initialNameKor), limit(25))
        );
        for (const d of snapKor.docs) {
          const data = { id: d.id, ...d.data() } as Customer;
          if (!isMergedCustomer(data)) byId.set(d.id, data);
        }
      }
      for (const candidateCust of byId.values()) {
        if (isContactEquivalent(candidateCust.contact, preContact)) {
          return candidateCust;
        }
      }
    }

    // If contact was also changed, try pre-edit name + new contact
    if (
      initialContact &&
      currentContact &&
      !isContactEquivalent(initialContact, currentContact)
    ) {
      const preNameNewContact = await lookupExistingCustomerInFirestore({
        customerId: null,
        name: initialName,
        nameKor: initialNameKor,
        contact: currentContact,
        registrationNumber: params.registrationNumber,
        passportNumber: params.passportNumber,
        birthDate: params.birthDate,
        email: params.email,
      });
      if (preNameNewContact) return preNameNewContact;
    }
  }

  // 3. Fallback to current candidate fields
  if (currentName || currentNameKor || params.registrationNumber || params.passportNumber) {
    return lookupExistingCustomerInFirestore({
      customerId: null,
      name: currentName,
      nameKor: currentNameKor,
      contact: currentContact,
      registrationNumber: params.registrationNumber,
      passportNumber: params.passportNumber,
      birthDate: params.birthDate,
      email: params.email,
    });
  }

  return null;
}

/**
 * Propagates updated name/nameKor to the customer document, ALL non-deleted tasks
 * (including completed tasks) sharing customerId, and all linked foreign_job_seekers.
 * Explicitly preserves cleared Korean name ("").
 * NEVER modifies linkedDocuments, PDFs, Drive files/folders, or other tasks' updatedAt.
 */
export async function propagateCustomerNameToEntities(params: {
  customerId: string;
  name: string;
  nameKor: string;
  excludeTaskId?: string;
  extraSeekerIds?: string[];
  updateCustomerDoc?: boolean;
  allowClearNameKor?: boolean;
}): Promise<PropagateCustomerNameResult> {
  const customerId = (params.customerId || '').trim();
  const cleanName = normalizeNameValue(params.name);
  const cleanNameKor = normalizeNameValue(params.nameKor);
  const shouldWriteNameKor = cleanNameKor !== '' || params.allowClearNameKor !== false;

  if (!customerId || !cleanName) {
    return { updatedTasksCount: 0, updatedSeekersCount: 0 };
  }

  if (isOwnTaskScope()) {
    const apiRes = await callEntitySyncApi<{
      ok: boolean;
      updatedTasksCount: number;
      updatedSeekersCount: number;
    }>('SYNC_CUSTOMER_NAME', {
      customerId,
      name: cleanName,
      nameKor: cleanNameKor,
      excludeTaskId: params.excludeTaskId,
      extraSeekerIds: params.extraSeekerIds,
      updateCustomerDoc: params.updateCustomerDoc,
      allowClearNameKor: params.allowClearNameKor,
    });
    return {
      updatedTasksCount: Number(apiRes.updatedTasksCount) || 0,
      updatedSeekersCount: Number(apiRes.updatedSeekersCount) || 0,
    };
  }

  const ops: Array<{ ref: ReturnType<typeof doc>; data: Record<string, any> }> = [];

  if (params.updateCustomerDoc !== false) {
    ops.push({
      ref: doc(db, 'customers', customerId),
      data: {
        name: cleanName,
        ...(shouldWriteNameKor ? { nameKor: cleanNameKor } : {}),
        normalizedName: normalizeName(cleanName),
        updatedAt: new Date().toISOString(),
      },
    });
  }

  // 1. All non-deleted tasks for this customer (including completed tasks)
  const tasksSnap = await getDocs(
    query(collection(db, 'tasks'), where('customerId', '==', customerId))
  );
  let updatedTasksCount = 0;
  for (const tDoc of tasksSnap.docs) {
    if (params.excludeTaskId && tDoc.id === params.excludeTaskId) continue;
    const tData = tDoc.data() || {};
    if (tData.isDeleted === true) continue;

    const existingTaskName = typeof tData.customerName === 'string' ? tData.customerName : '';
    const existingTaskNameKor = typeof tData.customerNameKor === 'string' ? tData.customerNameKor : '';
    const nextTaskNameKor = shouldWriteNameKor ? cleanNameKor : existingTaskNameKor;

    if (existingTaskName !== cleanName || existingTaskNameKor !== nextTaskNameKor) {
      ops.push({
        ref: doc(db, 'tasks', tDoc.id),
        data: {
          customerName: cleanName,
          ...(shouldWriteNameKor ? { customerNameKor: cleanNameKor } : {}),
        },
      });
      updatedTasksCount += 1;
    }
  }

  // 2. All foreign_job_seekers linked to this customer (plus explicit extraSeekerIds)
  const seekerMap = new Map<string, Record<string, any>>();
  const seekersSnap = await getDocs(
    query(collection(db, 'foreign_job_seekers'), where('customerId', '==', customerId))
  );
  for (const sDoc of seekersSnap.docs) {
    seekerMap.set(sDoc.id, sDoc.data() || {});
  }

  if (params.extraSeekerIds && params.extraSeekerIds.length > 0) {
    for (const rawId of params.extraSeekerIds) {
      const sId = (rawId || '').trim();
      if (!sId || seekerMap.has(sId)) continue;
      try {
        const sSnap = await getDoc(doc(db, 'foreign_job_seekers', sId));
        if (sSnap.exists()) {
          seekerMap.set(sSnap.id, sSnap.data() || {});
        }
      } catch (err) {
        console.warn('[customerNameSyncService] Failed to read extra seeker doc:', sId, err);
      }
    }
  }

  let updatedSeekersCount = 0;
  for (const [sId, sData] of seekerMap.entries()) {
    const existingSeekerName = typeof sData.name === 'string' ? sData.name : '';
    const existingSeekerNameKor = typeof sData.nameKor === 'string' ? sData.nameKor : '';
    const nextSeekerNameKor = shouldWriteNameKor ? cleanNameKor : existingSeekerNameKor;

    if (existingSeekerName !== cleanName || existingSeekerNameKor !== nextSeekerNameKor) {
      ops.push({
        ref: doc(db, 'foreign_job_seekers', sId),
        data: {
          name: cleanName,
          ...(shouldWriteNameKor ? { nameKor: cleanNameKor } : {}),
        },
      });
      updatedSeekersCount += 1;
    }
  }

  // Commit in chunks of MAX_BATCH_OPS
  for (let i = 0; i < ops.length; i += MAX_BATCH_OPS) {
    const chunk = ops.slice(i, i + MAX_BATCH_OPS);
    const batch = writeBatch(db);
    for (const op of chunk) {
      batch.update(op.ref, op.data);
    }
    await batch.commit();
  }

  return { updatedTasksCount, updatedSeekersCount };
}

/**
 * Scans customers and tasks on demand (ONLY when admin explicitly triggers it)
 * to preview customers whose name differs from their most recently modified task.
 */
export async function scanCustomerNameMismatches(): Promise<{
  items: CustomerNameMismatchItem[];
  scannedCustomersCount: number;
  scannedTasksCount: number;
}> {
  const [customersSnap, tasks] = await Promise.all([
    getDocs(collection(db, 'customers')),
    isOwnTaskScope()
      ? fetchOwnTasksForCurrentUser().then((rows) => rows.map((r) => r.data))
      : getDocs(collection(db, 'tasks')).then((snap) =>
          snap.docs.map((d) => ({ id: d.id, ...d.data() } as Task))
        ),
  ]);

  const customers = customersSnap.docs.map(
    (d) => ({ id: d.id, ...d.data() } as Customer)
  );

  const items = computeCustomerNameMismatches(customers, tasks);

  return {
    items,
    scannedCustomersCount: customers.filter((c) => !isMergedCustomer(c)).length,
    scannedTasksCount: tasks.filter((t) => !t.isDeleted).length,
  };
}

/**
 * Applies name synchronization ONLY for the items explicitly checked by the admin.
 */
export async function applyCustomerNameSyncItems(
  items: CustomerNameMismatchItem[]
): Promise<{
  appliedCount: number;
  updatedTasksCount: number;
  updatedSeekersCount: number;
  errors: Array<{ customerId: string; display: string; message: string }>;
}> {
  let appliedCount = 0;
  let updatedTasksCount = 0;
  let updatedSeekersCount = 0;
  const errors: Array<{ customerId: string; display: string; message: string }> = [];

  for (const item of items) {
    try {
      const res = await propagateCustomerNameToEntities({
        customerId: item.customerId,
        name: item.nextName,
        nameKor: item.nextNameKor,
        updateCustomerDoc: true,
      });
      appliedCount += 1;
      updatedTasksCount += res.updatedTasksCount;
      updatedSeekersCount += res.updatedSeekersCount;
    } catch (err: any) {
      console.error('[customerNameSyncService] Failed to sync customer:', item.customerId, err);
      errors.push({
        customerId: item.customerId,
        display: `${item.currentDisplay} → ${item.nextDisplay}`,
        message: err?.message || String(err),
      });
    }
  }

  return {
    appliedCount,
    updatedTasksCount,
    updatedSeekersCount,
    errors,
  };
}
