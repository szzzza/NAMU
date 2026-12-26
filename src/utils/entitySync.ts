import { db } from '../firebase';
import { collection, query, where, getDocs, doc, updateDoc, writeBatch, serverTimestamp, getDoc, addDoc } from 'firebase/firestore';
import { getJobSeekerStatusMappings } from '../services/jobSeekerStatusMappingService';
import { isTaskCompleted, applyIfValid, updateLinkedActiveTasks, getSharedJobSeekerTaskFields, isDirectSeekerTaskLink } from '../services/jobSeekerTaskSyncService';
import { syncJobSeekerFeesToIncome, syncTaskFeesToIncome } from '../services/incomeSyncService';
import { normalizeName, removeUndefinedDeep } from '../lib/utils';
import { normalizeVisaType } from './visaNormalizer';
import { getTaskContentLabel } from './taskContentUtils';
import {
  SharedPersonEntity,
  SharedPersonFieldKey,
  SharedPersonSyncMeta,
  buildSharedPersonSyncPatch,
  diffDocumentUpdates,
  pickShared,
} from './sharedPersonFields';
import { callEntitySyncApi } from '../services/entitySyncApiClient';
import { isOwnTaskScope } from './scopedFirestoreQuery';

/**
 * Propagates ONLY directly changed shared person fields (Rule 4) to other non-completed tasks
 * belonging to the same `customerId`. Skips completed/deleted tasks and skips documents with no diff (Rule 5).
 */
export async function propagateChangedSharedFieldsToActiveTasks(params: {
  customerId?: string;
  from: SharedPersonEntity;
  source: any;
  meta?: SharedPersonSyncMeta;
  excludeTaskId?: string;
  excludeKeys?: SharedPersonFieldKey[];
}): Promise<number> {
  const { customerId, from, source, meta, excludeTaskId, excludeKeys } = params;
  if (!customerId || !meta?.changedKeys?.length) return 0;

  const excludeSet = new Set<SharedPersonFieldKey>(excludeKeys ?? []);
  const effectiveChangedKeys = meta.changedKeys.filter((k) => {
    if (excludeSet.has(k)) return false;
    if (meta.skipNameOverwrite && (k === 'name' || k === 'nameKor')) return false;
    return true;
  });
  if (effectiveChangedKeys.length === 0) return 0;

  try {
    if (isOwnTaskScope()) {
      const apiRes = await callEntitySyncApi<{ ok: boolean; updatedCount: number }>(
        'SYNC_CUSTOMER_SHARED_FIELDS',
        {
          customerId,
          from,
          source,
          meta: { ...meta, mode: 'propagate-changed-only', changedKeys: effectiveChangedKeys },
          excludeTaskId,
          excludeKeys,
        }
      );
      return Number(apiRes.updatedCount) || 0;
    }

    const q = query(collection(db, 'tasks'), where('customerId', '==', customerId));
    const snap = await getDocs(q);
    if (snap.empty) return 0;

    const batch = writeBatch(db);
    const nowIso = new Date().toISOString();
    let updatedCount = 0;

    for (const d of snap.docs) {
      if (excludeTaskId && d.id === excludeTaskId) continue;
      const tData = d.data();
      if (!tData || tData.isDeleted || isTaskCompleted(tData.status)) continue;

      const patch = buildSharedPersonSyncPatch({
        from,
        to: 'task',
        source,
        targetExisting: tData,
        meta: { ...meta, mode: 'propagate-changed-only', changedKeys: effectiveChangedKeys },
        excludeKeys,
      });
      const diff = diffDocumentUpdates(tData, removeUndefinedDeep(patch));
      if (Object.keys(diff).length === 0) continue;

      batch.update(doc(db, 'tasks', d.id), { ...diff, updatedAt: nowIso });
      updatedCount++;
    }

    if (updatedCount > 0) {
      await batch.commit();
    }
    return updatedCount;
  } catch (err) {
    console.warn('Failed to propagate changed shared fields to active tasks:', err);
    return 0;
  }
}

/**
 * Sync data when a Foreign Job Seeker is registered or updated
 * Synchronizes personal details, visa details, contact, and fee information to linked tasks and customers
 */
export async function syncFromJobSeeker(
  seekerData: {
    id?: string;
    customerId?: string;
    managementNo?: string;
    taskId?: string;
    name?: string;
    nameKor?: string;
    contact?: string;
    registrationNumber?: string;
    birthDate?: string;
    gender?: string;
    residence?: string;
    detailedResidence?: string;
    visaType?: string;
    desiredVisaType?: string;
    visaExpiryDate?: string;
    jobSeekExpiryDate?: string;
    nationality?: string;
    currentWorkplace?: string;
    desiredJob1?: string;
    annualIncome?: string;
    annualIncomePrevYear2?: string;
    totalFee?: number;
    downPayment?: number;
    downPaymentDate?: string;
    isDownPaymentPaid?: boolean;
    balance?: number;
    balanceDate?: string;
    isBalancePaid?: boolean;
    itemizedFees?: any[];
    [key: string]: any;
  },
  options?: {
    skipCustomerSync?: boolean;
    skipIncomeSync?: boolean;
  }
) {
  try {
    const seekerId = seekerData.id;
    const customerId = seekerData.customerId;
    const managementNo = seekerData.managementNo;
    const taskId = seekerData.taskId;
    const jobSeekExpDate = seekerData.jobSeekExpiryDate || seekerData.jobSearchInfo?.jobSeekExpiryDate || '';

    // 1. Sync to Tasks
    let firstMatchedTaskId = '';
    let firstMatchedTaskSerial = '';

    const sharedMeta = seekerData.sharedPersonSyncMeta as SharedPersonSyncMeta | undefined;
    const activeTaskSharedMeta: SharedPersonSyncMeta = sharedMeta
      ? { ...sharedMeta, mode: 'propagate-changed-only' }
      : { mode: 'fill-empty-only', changedKeys: [] };

    if (isOwnTaskScope()) {
      try {
        const apiRes = await callEntitySyncApi<{
          ok: boolean;
          updatedCount: number;
          firstMatchedTaskId?: string;
          firstMatchedTaskSerial?: string;
        }>('SYNC_JOB_SEEKER_TO_TASKS', {
          mode: 'full',
          seekerId,
          seekerData,
        });
        firstMatchedTaskId = apiRes.firstMatchedTaskId || '';
        firstMatchedTaskSerial = apiRes.firstMatchedTaskSerial || '';
      } catch (apiErr) {
        console.warn('syncFromJobSeeker: server task sync failed:', apiErr);
      }
    } else {
      const tasksToUpdate = new Map<string, any>();

      // Run primary task lookups in parallel
      const primaryTaskLookups: Promise<void>[] = [];
      if (taskId) {
        primaryTaskLookups.push(
          getDoc(doc(db, 'tasks', taskId))
            .then((tSnap) => {
              if (tSnap.exists()) tasksToUpdate.set(taskId, tSnap.data());
            })
            .catch((tErr) => console.warn('Error fetching task by taskId in syncFromJobSeeker:', tErr))
        );
      }
      if (seekerData.taskSerialNumber) {
        primaryTaskLookups.push(
          getDocs(query(collection(db, 'tasks'), where('serialNumber', '==', seekerData.taskSerialNumber.trim())))
            .then((snapS) => snapS.forEach((d) => tasksToUpdate.set(d.id, d.data())))
            .catch((sErr) => console.warn('Error fetching tasks by serialNumber in syncFromJobSeeker:', sErr))
        );
      }
      if (seekerId) {
        primaryTaskLookups.push(
          getDocs(query(collection(db, 'tasks'), where('foreignJobSeekerId', '==', seekerId)))
            .then((snap1) => snap1.forEach((d) => tasksToUpdate.set(d.id, d.data()))),
          getDocs(query(collection(db, 'tasks'), where('jobSeekerId', '==', seekerId)))
            .then((snap2) => snap2.forEach((d) => tasksToUpdate.set(d.id, d.data())))
        );
      }
      if (managementNo) {
        primaryTaskLookups.push(
          getDocs(query(collection(db, 'tasks'), where('managementNo', '==', managementNo)))
            .then((snap3) => snap3.forEach((d) => tasksToUpdate.set(d.id, d.data())))
        );
      }
      if (customerId) {
        primaryTaskLookups.push(
          getDocs(query(collection(db, 'tasks'), where('customerId', '==', customerId)))
            .then((snap4) => snap4.forEach((d) => tasksToUpdate.set(d.id, d.data())))
        );
      }
      await Promise.all(primaryTaskLookups);

      if (tasksToUpdate.size === 0) {
        const fallbackLookups: Promise<void>[] = [];
        if (seekerData.registrationNumber) {
          fallbackLookups.push(
            getDocs(query(collection(db, 'tasks'), where('registrationNumber', '==', seekerData.registrationNumber.trim())))
              .then((snapReg) => snapReg.forEach((d) => tasksToUpdate.set(d.id, d.data())))
          );
        }
        if (seekerData.name) {
          fallbackLookups.push(
            getDocs(query(collection(db, 'tasks'), where('customerName', '==', seekerData.name.trim())))
              .then((snapName) => snapName.forEach((d) => tasksToUpdate.set(d.id, d.data())))
          );
        }
        if (seekerData.contact) {
          fallbackLookups.push(
            getDocs(query(collection(db, 'tasks'), where('customerContact', '==', seekerData.contact.trim())))
              .then((snapContact) => snapContact.forEach((d) => tasksToUpdate.set(d.id, d.data())))
          );
        }
        if (fallbackLookups.length > 0) {
          await Promise.all(fallbackLookups);
        }
      }

      if (tasksToUpdate.size > 0) {
        const batch = writeBatch(db);
        let batchWriteCount = 0;
        const nowIso = new Date().toISOString();

        for (const [tId, existingTaskData] of tasksToUpdate.entries()) {
          if (existingTaskData?.isDeleted) continue;
          if (!firstMatchedTaskId) firstMatchedTaskId = tId;
          if (!firstMatchedTaskSerial && existingTaskData?.serialNumber) firstMatchedTaskSerial = existingTaskData.serialNumber;

          const isDirectlyLinkedTask = isDirectSeekerTaskLink(
            {
              id: seekerId,
              taskId,
              taskSerialNumber: seekerData.taskSerialNumber,
            },
            {
              id: tId,
              serialNumber: existingTaskData?.serialNumber,
              jobSeekerId: existingTaskData?.jobSeekerId,
              foreignJobSeekerId: existingTaskData?.foreignJobSeekerId,
              isDeleted: existingTaskData?.isDeleted,
            }
          );

          const clearAction = seekerData.downPaymentClearAction as 'revert' | 'keep' | undefined;
          const clearedDateKey = String(seekerData.clearedDownPaymentDate || '').trim().replace(/\./g, '-');
          const existingContractKey = String(existingTaskData?.contractDate || '').trim().replace(/\./g, '-');

          // Skip completed tasks to preserve history, EXCEPT when directly linked task has an explicit deposit date clear/revert
          if (existingTaskData && isTaskCompleted(existingTaskData.status)) {
            if (isDirectlyLinkedTask && clearAction) {
              const completedClearUpdates: any = {
                downPaymentDate: '',
                isDownPaymentPaid: false,
              };
              if (clearAction === 'revert') {
                completedClearUpdates.status = 'consultation';
                if (clearedDateKey && existingContractKey === clearedDateKey) {
                  completedClearUpdates.contractDate = '';
                }
              }
              const clearDiff = diffDocumentUpdates(existingTaskData, removeUndefinedDeep(completedClearUpdates));
              if (Object.keys(clearDiff).length > 0) {
                batch.update(doc(db, 'tasks', tId), { ...clearDiff, updatedAt: nowIso });
                batchWriteCount++;
              }
            }
            continue;
          }

          const taskRef = doc(db, 'tasks', tId);
          const updates: any = {
            ...buildSharedPersonSyncPatch({
              from: 'seeker',
              to: 'task',
              source: seekerData,
              targetExisting: existingTaskData,
              meta: activeTaskSharedMeta,
            }),
            workplace: applyIfValid(seekerData.currentWorkplace, existingTaskData?.workplace) || '',
            job: applyIfValid(seekerData.desiredJob1, existingTaskData?.job) || '',
            isJobSeeker: true,
            jobSeekExpiryDate: applyIfValid(jobSeekExpDate, existingTaskData?.jobSeekExpiryDate) || '',
          };

          if (jobSeekExpDate || seekerData.jobSearchInfo) {
            updates.jobSearchInfo = {
              ...(existingTaskData?.jobSearchInfo || {}),
              ...(seekerData.jobSearchInfo || {}),
              jobSeekExpiryDate: jobSeekExpDate,
            };
          }

          if (seekerData.desiredVisaType) {
            updates.targetVisaType = normalizeVisaType(seekerData.desiredVisaType);
          }
          const syncedAnnualIncome = applyIfValid(seekerData.annualIncome, existingTaskData?.annualIncome);
          if (syncedAnnualIncome !== undefined) {
            updates.annualIncome = syncedAnnualIncome;
          }
          const syncedAnnualIncomePrevYear2 = applyIfValid(
            seekerData.annualIncomePrevYear2,
            existingTaskData?.annualIncomePrevYear2
          );
          if (syncedAnnualIncomePrevYear2 !== undefined) {
            updates.annualIncomePrevYear2 = syncedAnnualIncomePrevYear2;
          }
          if (managementNo) {
            updates.managementNo = managementNo;
          }
          if (seekerId) {
            updates.foreignJobSeekerId = seekerId;
            updates.jobSeekerId = seekerId;
          }
          if (customerId) {
            updates.customerId = customerId;
          }

          // Fee updates sync (strictly on directly linked task when clearing/updating deposit status)
          if (seekerData.totalFee !== undefined) {
            if (isDirectlyLinkedTask || !clearAction) {
              updates.totalFee = seekerData.totalFee || 0;
              updates.downPayment = seekerData.downPayment || 0;
              updates.downPaymentDate = seekerData.downPaymentDate || '';
              updates.isDownPaymentPaid = !!seekerData.downPaymentDate;
              updates.balance = seekerData.balance || 0;
              updates.balanceDate = seekerData.balanceDate || '';
              updates.isBalancePaid = !!seekerData.balanceDate;
              updates.itemizedFees = seekerData.itemizedFees || [];
            }

            if (isDirectlyLinkedTask && clearAction === 'revert') {
              updates.downPaymentDate = '';
              updates.isDownPaymentPaid = false;
              updates.status = 'consultation';
              if (clearedDateKey && existingContractKey === clearedDateKey) {
                updates.contractDate = '';
              }
            } else if (isDirectlyLinkedTask && clearAction === 'keep') {
              updates.downPaymentDate = '';
              updates.isDownPaymentPaid = false;
            } else if (isDirectlyLinkedTask) {
              const prevDownPaymentDate = (existingTaskData?.downPaymentDate || '').trim();
              const nextDownPaymentDate = (seekerData.downPaymentDate || '').trim();
              const isDownPaymentNewlyChanged =
                Boolean(nextDownPaymentDate) &&
                (seekerData.downPaymentDateChanged === true || nextDownPaymentDate !== prevDownPaymentDate);

              if (isDownPaymentNewlyChanged) {
                if (!existingTaskData?.contractDate) {
                  updates.contractDate = nextDownPaymentDate;
                }
                const existingStatusNorm = (existingTaskData?.status || '').trim().toLowerCase();
                if (existingStatusNorm === 'consultation' || existingStatusNorm === '상담') {
                  updates.status = 'contract';
                }
              }
            }
          }

          if (seekerData.photoUrl) {
            updates.customerPhotoUrl = seekerData.photoUrl;
            updates.photoUrl = seekerData.photoUrl;
          }

          if (seekerData.schedules !== undefined) {
            updates.schedules = seekerData.schedules;
          }

          const taskDiff = diffDocumentUpdates(existingTaskData, removeUndefinedDeep(updates));
          if (Object.keys(taskDiff).length > 0) {
            batch.update(taskRef, { ...taskDiff, updatedAt: nowIso });
            batchWriteCount++;
          }
        }

        if (batchWriteCount > 0) {
          await batch.commit();
        }

        if (seekerId && firstMatchedTaskId && !taskId) {
          try {
            const seekerUpdates: any = { taskId: firstMatchedTaskId };
            if (firstMatchedTaskSerial) seekerUpdates.taskSerialNumber = firstMatchedTaskSerial;
            await updateDoc(doc(db, 'foreign_job_seekers', seekerId), seekerUpdates);
          } catch (linkErr) {
            console.warn('Failed to update seeker with matched taskId:', linkErr);
          }
        }
      }
    }

    // 2 & 3. Run Customer sync and Finance Income sync in parallel
    const postTaskPromises: Promise<void>[] = [];
    if (customerId && !options?.skipCustomerSync) {
      postTaskPromises.push(
        (async () => {
          try {
            const custRef = doc(db, 'customers', customerId);
            const custSnap = await getDoc(custRef);
            if (custSnap.exists()) {
              const existingCustData = custSnap.data();
              const custUpdates: any = {
                ...buildSharedPersonSyncPatch({
                  from: 'seeker',
                  to: 'customer',
                  source: seekerData,
                  targetExisting: existingCustData,
                  meta: sharedMeta,
                }),
                isJobSeeker: true,
              };
              if (seekerData.currentWorkplace) custUpdates.workplace = applyIfValid(seekerData.currentWorkplace, existingCustData?.workplace);
              if (seekerData.desiredJob1) custUpdates.job = applyIfValid(seekerData.desiredJob1, existingCustData?.job);
              if (jobSeekExpDate) custUpdates.jobSeekExpiryDate = applyIfValid(jobSeekExpDate, existingCustData?.jobSeekExpiryDate);
              if (seekerData.annualIncome) custUpdates.annualIncome = applyIfValid(seekerData.annualIncome, existingCustData?.annualIncome);
              if (seekerData.photoUrl) custUpdates.photoUrl = applyIfValid(seekerData.photoUrl, existingCustData?.photoUrl);

              const custDiff = diffDocumentUpdates(existingCustData, removeUndefinedDeep(custUpdates));
              if (Object.keys(custDiff).length > 0) {
                await updateDoc(custRef, {
                  ...custDiff,
                  updatedAt: new Date().toISOString(),
                });
              }
            }
          } catch (custErr) {
            console.warn('Failed to update customer from job seeker:', custErr);
          }
        })()
      );
    }

    if (!options?.skipIncomeSync) {
      postTaskPromises.push(
        syncJobSeekerFeesToIncome({
          ...seekerData,
          id: seekerId,
          customerId,
          managementNo,
          taskId: taskId || firstMatchedTaskId,
        })
          .then(() => undefined)
          .catch((incomeErr) => {
            console.warn('Failed to sync job seeker fee to income:', incomeErr);
          })
      );
    }

    if (postTaskPromises.length > 0) {
      await Promise.all(postTaskPromises);
    }
  } catch (err) {
    console.error('Error syncing from job seeker to tasks/customers:', err);
  }
}

/**
 * Sync data when a Task or Fee is saved / updated in TaskList
 * Synchronizes customer details, visa details, contact, and fee information to linked foreign job seekers and customers
 */
export async function syncFromTask(
  taskData: {
    id?: string;
    customerId?: string;
    customerName?: string;
    customerNameKor?: string;
    customerContact?: string;
    customerBirthDate?: string;
    customerGender?: string;
    customerAddress?: string;
    customerAddressDetail?: string;
    registrationNumber?: string;
    visaType?: string;
    targetVisaType?: string;
    stayEndDate?: string;
    jobSeekExpiryDate?: string;
    nationality?: string;
    workplace?: string;
    job?: string;
    annualIncome?: string;
    annualIncomePrevYear2?: string;
    foreignJobSeekerId?: string;
    jobSeekerId?: string;
    managementNo?: string;
    serialNumber?: string;
    isJobSeeker?: boolean;
    status?: string;
    totalFee?: number;
    downPayment?: number;
    downPaymentDate?: string;
    isDownPaymentPaid?: boolean;
    balance?: number;
    balanceDate?: string;
    isBalancePaid?: boolean;
    itemizedFees?: any[];
    [key: string]: any;
  },
  options?: {
    skipSeekerSync?: boolean;
    skipCustomerSync?: boolean;
    skipLinkedTasksSync?: boolean;
    skipSharedPropagation?: boolean;
    skipIncomeSync?: boolean;
  }
) {
  try {
    const taskId = taskData.id;
    const seekerId = taskData.foreignJobSeekerId || taskData.jobSeekerId;
    const customerId = taskData.customerId;
    const managementNo = taskData.managementNo;
    const customerName = taskData.customerName?.trim();
    const registrationNumber = taskData.registrationNumber?.trim();
    const customerContact = taskData.customerContact?.trim();
    const jobSeekExpDate = taskData.jobSeekExpiryDate || taskData.jobSearchInfo?.jobSeekExpiryDate || '';

    const seekersToUpdate = new Map<string, any>();

    if (!options?.skipSeekerSync) {
      // Run primary seeker lookups in parallel
      const primarySeekerLookups: Promise<void>[] = [];
      if (seekerId) {
        primarySeekerLookups.push(
          getDoc(doc(db, 'foreign_job_seekers', seekerId))
            .then((sSnap) => {
              if (sSnap.exists()) seekersToUpdate.set(seekerId, sSnap.data());
            })
            .catch((sErr) => console.warn('Error fetching seeker by seekerId in syncFromTask:', sErr))
        );
      }
      if (taskId) {
        primarySeekerLookups.push(
          getDocs(query(collection(db, 'foreign_job_seekers'), where('taskId', '==', taskId)))
            .then((snap1) => snap1.forEach((d) => seekersToUpdate.set(d.id, d.data())))
        );
      }
      if (managementNo) {
        primarySeekerLookups.push(
          getDocs(query(collection(db, 'foreign_job_seekers'), where('managementNo', '==', managementNo)))
            .then((snap2) => snap2.forEach((d) => seekersToUpdate.set(d.id, d.data())))
        );
      }
      if (customerId) {
        primarySeekerLookups.push(
          getDocs(query(collection(db, 'foreign_job_seekers'), where('customerId', '==', customerId)))
            .then((snap3) => snap3.forEach((d) => seekersToUpdate.set(d.id, d.data())))
        );
      }
      if (primarySeekerLookups.length > 0) {
        await Promise.all(primarySeekerLookups);
      }

      if (seekersToUpdate.size === 0) {
        const fallbackSeekerLookups: Promise<void>[] = [];
        if (registrationNumber) {
          fallbackSeekerLookups.push(
            getDocs(query(collection(db, 'foreign_job_seekers'), where('registrationNumber', '==', registrationNumber)))
              .then((snapReg) => snapReg.forEach((d) => seekersToUpdate.set(d.id, d.data())))
          );
        }
        if (customerContact) {
          fallbackSeekerLookups.push(
            getDocs(query(collection(db, 'foreign_job_seekers'), where('contact', '==', customerContact)))
              .then((snapContact) => snapContact.forEach((d) => seekersToUpdate.set(d.id, d.data())))
          );
        }
        if (customerName) {
          fallbackSeekerLookups.push(
            getDocs(query(collection(db, 'foreign_job_seekers'), where('name', '==', customerName)))
              .then((snap4) => snap4.forEach((d) => seekersToUpdate.set(d.id, d.data()))),
            getDocs(query(collection(db, 'foreign_job_seekers'), where('nameKor', '==', customerName)))
              .then((snap5) => snap5.forEach((d) => seekersToUpdate.set(d.id, d.data())))
          );
        }
        if (fallbackSeekerLookups.length > 0) {
          await Promise.all(fallbackSeekerLookups);
        }
      }
    }

    const sharedMeta = taskData.sharedPersonSyncMeta as SharedPersonSyncMeta | undefined;
    let firstMatchedSeekerId = '';
    let firstMatchedManagementNo = '';
    let linkedActiveTasksAlreadyUpdated = false;

    if (seekersToUpdate.size > 0) {
      let statusMappings: any[] = [];
      if (taskData.status !== undefined) {
        try {
          statusMappings = await getJobSeekerStatusMappings();
        } catch {
          // ignore
        }
      }

      const batch = writeBatch(db);
      let batchWriteCount = 0;

      for (const [sId, existingSeekerData] of seekersToUpdate.entries()) {
        if (!firstMatchedSeekerId) firstMatchedSeekerId = sId;
        if (!firstMatchedManagementNo && existingSeekerData?.managementNo) firstMatchedManagementNo = existingSeekerData.managementNo;

        const seekerRef = doc(db, 'foreign_job_seekers', sId);
        const updates: any = {};

        const isCurrentLinkedTask =
          (existingSeekerData?.taskId && existingSeekerData.taskId === taskId) ||
          (existingSeekerData?.taskSerialNumber && taskData.serialNumber && existingSeekerData.taskSerialNumber === taskData.serialNumber) ||
          (taskData.jobSeekerId && taskData.jobSeekerId === sId) ||
          (taskData.foreignJobSeekerId && taskData.foreignJobSeekerId === sId);

        if (taskData.skipSeekerStatusSync) {
          // Keep seeker status unchanged
        } else if (taskData.explicitSeekerStatus && typeof taskData.explicitSeekerStatus === 'string') {
          if (isCurrentLinkedTask && taskData.explicitSeekerStatus !== existingSeekerData?.status) {
            updates.status = taskData.explicitSeekerStatus;
          }
        } else if (taskData.status !== undefined && statusMappings.length > 0 && isCurrentLinkedTask) {
          const normTaskStatus = (taskData.status || '').trim().toLowerCase();
          const matchedRule = statusMappings.find((m: any) =>
            (m.taskStatus || '').toLowerCase() === normTaskStatus ||
            m.taskStatusLabel === taskData.status
          );
          if (matchedRule && Array.isArray(matchedRule.seekerStatuses) && matchedRule.seekerStatuses.length > 0) {
            const currentSeekerStatus = existingSeekerData?.status || '등록';
            if (!matchedRule.seekerStatuses.includes(currentSeekerStatus)) {
              updates.status = matchedRule.seekerStatuses[0];
            }
          }
        }

        Object.assign(
          updates,
          buildSharedPersonSyncPatch({
            from: 'task',
            to: 'seeker',
            source: taskData,
            targetExisting: existingSeekerData,
            meta: sharedMeta,
          })
        );
        if (taskData.explicitNameSync) {
          const explicitName = typeof taskData.customerName === 'string' ? taskData.customerName.trim() : '';
          const explicitNameKor = typeof taskData.customerNameKor === 'string' ? taskData.customerNameKor.trim() : '';
          const canClearNameKor = Boolean(
            taskData.explicitClearNameKor ||
              (sharedMeta?.allowClearing && sharedMeta?.changedKeys?.includes('nameKor'))
          );
          if (explicitName) updates.name = explicitName;
          if (explicitNameKor || canClearNameKor) {
            updates.nameKor = explicitNameKor;
          }
        }
        if (taskData.targetVisaType) {
          updates.desiredVisaType = normalizeVisaType(taskData.targetVisaType);
        }
        if (jobSeekExpDate) {
          updates.jobSeekExpiryDate = jobSeekExpDate;
          updates.jobSearchInfo = {
            ...(existingSeekerData?.jobSearchInfo || {}),
            ...(taskData.jobSearchInfo || {}),
            jobSeekExpiryDate: jobSeekExpDate,
          };
        }
        if (taskData.workplace) {
          updates.currentWorkplace = applyIfValid(taskData.workplace, existingSeekerData?.currentWorkplace);
        }
        if (taskData.job !== undefined) {
          if (taskData.job && !existingSeekerData?.currentJobDescription) {
            updates.currentJobDescription = taskData.job;
          }
        }
        if (taskData.jobSearchInfo?.desiredJobConditions?.desiredJobType) {
          updates.desiredJobNotes = taskData.jobSearchInfo.desiredJobConditions.desiredJobType;
          updates.desiredJob1 = taskData.jobSearchInfo.desiredJobConditions.desiredJobType;
        }
        const syncedAnnualIncome = applyIfValid(taskData.annualIncome, existingSeekerData?.annualIncome);
        if (syncedAnnualIncome !== undefined) {
          updates.annualIncome = syncedAnnualIncome;
        }
        const syncedAnnualIncomePrevYear2 = applyIfValid(
          taskData.annualIncomePrevYear2,
          existingSeekerData?.annualIncomePrevYear2
        );
        if (syncedAnnualIncomePrevYear2 !== undefined) {
          updates.annualIncomePrevYear2 = syncedAnnualIncomePrevYear2;
        }

        const hasNoLinkedTask = !existingSeekerData?.taskId && !existingSeekerData?.taskSerialNumber;

        if (isCurrentLinkedTask || hasNoLinkedTask) {
          if (taskId) updates.taskId = taskId;
          if (taskData.serialNumber) updates.taskSerialNumber = taskData.serialNumber;

          if (taskData.totalFee !== undefined) {
            updates.totalFee = taskData.totalFee || 0;
            updates.downPayment = taskData.downPayment || 0;
            updates.downPaymentDate = taskData.downPaymentDate || '';
            updates.isDownPaymentPaid = !!taskData.downPaymentDate;
            updates.balance = taskData.balance || 0;
            updates.balanceDate = taskData.balanceDate || '';
            updates.isBalancePaid = !!taskData.balanceDate;
            updates.itemizedFees = taskData.itemizedFees || [];
          }

          if (taskData.schedules !== undefined) {
            updates.schedules = taskData.schedules;
          }
        }

        if (customerId) updates.customerId = customerId;

        const seekerDiff = diffDocumentUpdates(existingSeekerData, removeUndefinedDeep(updates));
        if (Object.keys(seekerDiff).length > 0) {
          batch.update(seekerRef, { ...seekerDiff, updatedAt: serverTimestamp() });
          batchWriteCount++;
        }
      }

      if (batchWriteCount > 0) {
        await batch.commit();
      }

      if (firstMatchedSeekerId && !options?.skipLinkedTasksSync) {
        try {
          const sharedTaskUpdates = getSharedJobSeekerTaskFields({
            ...taskData,
            ...pickShared('task', 'seeker', taskData),
          });
          await updateLinkedActiveTasks(
            firstMatchedSeekerId,
            sharedTaskUpdates,
            taskId,
            undefined,
            {
              sharedPersonSyncMeta: sharedMeta,
              excludeSharedKeys: taskData.explicitNameSync ? ['name', 'nameKor'] : undefined,
              sharedSource: { from: 'task', source: taskData },
            }
          );
          linkedActiveTasksAlreadyUpdated = true;
        } catch (otherTasksErr) {
          console.warn('Failed to propagate task updates to other linked tasks:', otherTasksErr);
        }
      }

      if (taskId && (firstMatchedSeekerId || firstMatchedManagementNo) && (!seekerId || !managementNo)) {
        try {
          const taskUpdates: any = {};
          if (firstMatchedSeekerId && !seekerId) {
            taskUpdates.foreignJobSeekerId = firstMatchedSeekerId;
            taskUpdates.jobSeekerId = firstMatchedSeekerId;
          }
          if (firstMatchedManagementNo && !managementNo) {
            taskUpdates.managementNo = firstMatchedManagementNo;
          }
          if (Object.keys(taskUpdates).length > 0) {
            await updateDoc(doc(db, 'tasks', taskId), taskUpdates);
          }
        } catch (tErr) {
          console.warn('Failed to update task with matched seeker info:', tErr);
        }
      }
    } else if (!options?.skipSeekerSync && taskData.isJobSeeker && (customerName || registrationNumber)) {
      try {
        const newSeekerData = {
          name: customerName || '',
          nameKor: taskData.customerNameKor || '',
          contact: customerContact || '',
          email: taskData.customerEmail || '',
          birthDate: taskData.customerBirthDate || '',
          gender: taskData.customerGender || 'male',
          postalCode: taskData.customerPostalCode || '',
          residence: taskData.customerAddress || '',
          detailedResidence: taskData.customerAddressDetail || '',
          registrationNumber: registrationNumber || '',
          passportNumber: taskData.passportNumber || '',
          visaType: normalizeVisaType(taskData.visaType) || '',
          desiredVisaType: normalizeVisaType(taskData.targetVisaType) || '',
          visaExpiryDate: taskData.stayEndDate || '',
          jobSeekExpiryDate: jobSeekExpDate,
          nationality: taskData.nationality || '',
          ...pickShared('task', 'seeker', taskData),
          currentWorkplace: taskData.workplace || '',
          currentJobDescription: taskData.job || '',
          desiredJobNotes: taskData.jobSearchInfo?.desiredJobConditions?.desiredJobType || '',
          desiredJob1: taskData.jobSearchInfo?.desiredJobConditions?.desiredJobType || '',
          taskId: taskId || '',
          taskSerialNumber: taskData.serialNumber || '',
          customerId: customerId || '',
          totalFee: taskData.totalFee || 0,
          downPayment: taskData.downPayment || 0,
          downPaymentDate: taskData.downPaymentDate || '',
          isDownPaymentPaid: !!taskData.downPaymentDate,
          balance: taskData.balance || 0,
          balanceDate: taskData.balanceDate || '',
          isBalancePaid: !!taskData.balanceDate,
          itemizedFees: taskData.itemizedFees || [],
          jobSearchInfo: taskData.jobSearchInfo || { jobSeekExpiryDate: jobSeekExpDate },
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        };
        const newDoc = await addDoc(collection(db, 'foreign_job_seekers'), removeUndefinedDeep(newSeekerData));
        if (taskId) {
          await updateDoc(doc(db, 'tasks', taskId), removeUndefinedDeep({
            foreignJobSeekerId: newDoc.id,
            jobSeekerId: newDoc.id,
          }));
        }
      } catch (createErr) {
        console.warn('Failed to auto-create foreign_job_seeker from task:', createErr);
      }
    }

    // Run Customer sync, shared-field propagation, and Finance Income sync in parallel
    const tailTasks: Promise<void>[] = [];

    if (customerId && !options?.skipCustomerSync) {
      tailTasks.push(
        (async () => {
          try {
            const custRef = doc(db, 'customers', customerId);
            const custSnap = await getDoc(custRef);
            if (custSnap.exists()) {
              const existingCustData = custSnap.data();
              const custUpdates: any = {
                ...buildSharedPersonSyncPatch({
                  from: 'task',
                  to: 'customer',
                  source: taskData,
                  targetExisting: existingCustData,
                  meta: sharedMeta,
                }),
              };
              if (taskData.skipCustomerNameOverwrite) {
                delete custUpdates.name;
                delete custUpdates.normalizedName;
                const existingCustNameKor = typeof existingCustData?.nameKor === 'string' ? existingCustData.nameKor.trim() : '';
                const nextTaskNameKor = typeof taskData.customerNameKor === 'string' ? taskData.customerNameKor.trim() : '';
                if (!existingCustNameKor && nextTaskNameKor) {
                  custUpdates.nameKor = nextTaskNameKor;
                } else {
                  delete custUpdates.nameKor;
                }
              } else if (taskData.explicitNameSync) {
                const explicitName = typeof taskData.customerName === 'string' ? taskData.customerName.trim() : '';
                const explicitNameKor = typeof taskData.customerNameKor === 'string' ? taskData.customerNameKor.trim() : '';
                const canClearNameKor = Boolean(
                  taskData.explicitClearNameKor ||
                    (sharedMeta?.allowClearing && sharedMeta?.changedKeys?.includes('nameKor'))
                );
                if (explicitName) {
                  custUpdates.name = explicitName;
                  custUpdates.normalizedName = normalizeName(explicitName);
                }
                if (explicitNameKor || canClearNameKor) {
                  custUpdates.nameKor = explicitNameKor;
                }
              }
              if (taskData.isJobSeeker !== undefined) custUpdates.isJobSeeker = taskData.isJobSeeker;
              if (jobSeekExpDate) custUpdates.jobSeekExpiryDate = applyIfValid(jobSeekExpDate, existingCustData?.jobSeekExpiryDate);

              const custDiff = diffDocumentUpdates(existingCustData, removeUndefinedDeep(custUpdates));
              if (Object.keys(custDiff).length > 0) {
                await updateDoc(custRef, {
                  ...custDiff,
                  updatedAt: new Date().toISOString(),
                });
              }
            }
          } catch (cErr) {
            console.warn('Failed to update customer from task:', cErr);
          }
        })()
      );
    }

    // Rule 4: Propagate directly changed shared person fields (skip if already handled by updateLinkedActiveTasks)
    if (
      !options?.skipSharedPropagation &&
      !linkedActiveTasksAlreadyUpdated &&
      customerId &&
      sharedMeta?.mode === 'existing-source' &&
      sharedMeta?.changedKeys?.length
    ) {
      tailTasks.push(
        propagateChangedSharedFieldsToActiveTasks({
          customerId,
          from: 'task',
          source: taskData,
          meta: sharedMeta,
          excludeTaskId: taskId,
          excludeKeys: taskData.explicitNameSync ? ['name', 'nameKor'] : undefined,
        }).then(() => undefined)
      );
    }

    // Auto-sync fee information to Finance Income module
    if (taskId && !options?.skipIncomeSync) {
      tailTasks.push(
        syncTaskFeesToIncome({
          ...taskData,
          id: taskId,
          customerId,
          managementNo: managementNo || firstMatchedManagementNo,
          customerName: customerName || taskData.customerName,
          taskContent: getTaskContentLabel(taskData.taskContent, taskData.customTaskContent),
        })
          .then(() => undefined)
          .catch((incomeErr) => {
            console.warn('Failed to sync task fee to income:', incomeErr);
          })
      );
    }

    if (tailTasks.length > 0) {
      await Promise.all(tailTasks);
    }
  } catch (err) {
    console.error('Error syncing from task to job seeker:', err);
  }
}

/**
 * Sync data when Customer is updated in CustomerList
 * Synchronizes customer details, visa details, and contact to linked tasks and foreign job seekers
 */
export async function syncFromCustomer(customerData: {
  id: string;
  name?: string;
  nameKor?: string;
  contact?: string;
  registrationNumber?: string;
  birthDate?: string;
  gender?: string;
  address?: string;
  zipCode?: string;
  detailedAddress?: string;
  visaType?: string;
  visaExpiryDate?: string;
  jobSeekExpiryDate?: string;
  stayStartDate?: string;
  nationality?: string;
  job?: string;
  workplace?: string;
  passportNumber?: string;
  passportIssueDate?: string;
  passportExpiryDate?: string;
  isJobSeeker?: boolean;
  residenceProvider?: any;
  identityGuarantor?: any;
  [key: string]: any;
}) {
  try {
    const customerId = customerData.id;
    const name = customerData.name?.trim();
    const custBirthDate = (customerData.birthDate || '').trim();
    const custRegNo = (customerData.registrationNumber || '').trim();
    const hasIdentityGuard = Boolean(custBirthDate || custRegNo);
    const matchesSamePersonByIdentity = (docBirth?: string, docReg?: string) => {
      if (!hasIdentityGuard) return false;
      const bMatch = Boolean(custBirthDate && docBirth && docBirth.trim() === custBirthDate);
      const rMatch = Boolean(custRegNo && docReg && docReg.trim() === custRegNo);
      return bMatch || rMatch;
    };
    const jobSeekExpDate = customerData.jobSeekExpiryDate || customerData.jobSearchInfo?.jobSeekExpiryDate || '';

    // 1. Sync to foreign_job_seekers
    const seekersToUpdate = new Map<string, any>();
    if (customerId) {
      const q1 = query(collection(db, 'foreign_job_seekers'), where('customerId', '==', customerId));
      const snap1 = await getDocs(q1);
      snap1.forEach(d => seekersToUpdate.set(d.id, d.data()));
    }
    if (seekersToUpdate.size === 0 && name && hasIdentityGuard) {
      const q2 = query(collection(db, 'foreign_job_seekers'), where('name', '==', name));
      const snap2 = await getDocs(q2);
      snap2.forEach(d => {
        const data = d.data();
        if (matchesSamePersonByIdentity(data?.birthDate, data?.registrationNumber)) {
          seekersToUpdate.set(d.id, data);
        }
      });
    }

    const customerSharedMeta = customerData.sharedPersonSyncMeta as SharedPersonSyncMeta | undefined;

    if (seekersToUpdate.size > 0) {
      const batch = writeBatch(db);
      let seekerWriteCount = 0;
      for (const [sId, sData] of seekersToUpdate.entries()) {
        const sRef = doc(db, 'foreign_job_seekers', sId);
        const sharedPatch = customerSharedMeta
          ? buildSharedPersonSyncPatch({
              from: 'customer',
              to: 'seeker',
              source: customerData,
              targetExisting: sData,
              meta: customerSharedMeta,
            })
          : pickShared('customer', 'seeker', customerData, sData);
        const updates: any = {
          ...sharedPatch,
          customerId: customerId,
        };
        const nextWorkplace = applyIfValid(customerData.workplace, sData?.currentWorkplace);
        if (nextWorkplace !== undefined) updates.currentWorkplace = nextWorkplace;
        const nextJob = applyIfValid(customerData.job, sData?.currentJobDescription);
        if (nextJob !== undefined) updates.currentJobDescription = nextJob;
        if (jobSeekExpDate) {
          updates.jobSeekExpiryDate = applyIfValid(jobSeekExpDate, sData?.jobSeekExpiryDate);
          updates.jobSearchInfo = {
            ...(sData?.jobSearchInfo || {}),
            jobSeekExpiryDate: jobSeekExpDate,
          };
        }
        const seekerDiff = diffDocumentUpdates(sData, removeUndefinedDeep(updates));
        if (Object.keys(seekerDiff).length > 0) {
          batch.update(sRef, { ...seekerDiff, updatedAt: serverTimestamp() });
          seekerWriteCount++;
        }
      }
      if (seekerWriteCount > 0) {
        await batch.commit();
      }
    }

    // 2. Sync to tasks (all 14 shared fields, skip completed tasks, write only when diff exists)
    if (isOwnTaskScope()) {
      try {
        await callEntitySyncApi('SYNC_CUSTOMER_SHARED_FIELDS', {
          customerId,
          from: 'customer',
          source: customerData,
          meta: customerSharedMeta || { mode: 'pick-all' },
          isJobSeeker: customerData.isJobSeeker,
          jobSeekExpiryDate: jobSeekExpDate,
          fallbackName: hasIdentityGuard ? name : '',
          fallbackBirthDate: customerData.birthDate || '',
          fallbackRegistrationNumber: customerData.registrationNumber || '',
        });
      } catch (apiErr) {
        console.warn('syncFromCustomer: server task sync failed:', apiErr);
      }
    } else {
      const tasksToUpdate = new Map<string, any>();
      if (customerId) {
        const qT1 = query(collection(db, 'tasks'), where('customerId', '==', customerId));
        const snapT1 = await getDocs(qT1);
        snapT1.forEach(d => tasksToUpdate.set(d.id, d.data()));
      }
      if (tasksToUpdate.size === 0 && name && hasIdentityGuard) {
        const qT2 = query(collection(db, 'tasks'), where('customerName', '==', name));
        const snapT2 = await getDocs(qT2);
        snapT2.forEach(d => {
          const data = d.data();
          if (matchesSamePersonByIdentity(data?.customerBirthDate, data?.registrationNumber)) {
            tasksToUpdate.set(d.id, data);
          }
        });
      }

      if (tasksToUpdate.size > 0) {
        const batchT = writeBatch(db);
        const nowIso = new Date().toISOString();
        let activeTaskWriteCount = 0;
        for (const [tId, tData] of tasksToUpdate.entries()) {
          if (tData?.isDeleted || (tData && isTaskCompleted(tData.status))) {
            continue;
          }
          const tRef = doc(db, 'tasks', tId);
          const sharedTaskPatch = customerSharedMeta
            ? buildSharedPersonSyncPatch({
                from: 'customer',
                to: 'task',
                source: customerData,
                targetExisting: tData,
                meta: customerSharedMeta,
              })
            : pickShared('customer', 'task', customerData, tData);
          const tUpdates: any = {
            ...sharedTaskPatch,
          };
          if (customerData.isJobSeeker !== undefined) tUpdates.isJobSeeker = customerData.isJobSeeker;
          if (jobSeekExpDate) {
            tUpdates.jobSeekExpiryDate = applyIfValid(jobSeekExpDate, tData?.jobSeekExpiryDate);
          }
          const taskDiff = diffDocumentUpdates(tData, removeUndefinedDeep(tUpdates));
          if (Object.keys(taskDiff).length > 0) {
            batchT.update(tRef, { ...taskDiff, updatedAt: nowIso });
            activeTaskWriteCount++;
          }
        }
        if (activeTaskWriteCount > 0) {
          await batchT.commit();
        }
      }
    }
  } catch (err) {
    console.error('Error syncing from customer to job seeker/tasks:', err);
  }
}
