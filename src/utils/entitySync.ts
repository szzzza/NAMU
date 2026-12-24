import { db } from '../firebase';
import { collection, query, where, getDocs, doc, updateDoc, writeBatch, serverTimestamp, getDoc, addDoc } from 'firebase/firestore';
import { getJobSeekerStatusMappings } from '../services/jobSeekerStatusMappingService';
import { isTaskCompleted, applyIfValid, updateLinkedActiveTasks, getSharedJobSeekerTaskFields, isDirectSeekerTaskLink } from '../services/jobSeekerTaskSyncService';
import { syncJobSeekerFeesToIncome, syncTaskFeesToIncome } from '../services/incomeSyncService';
import { normalizeName, removeUndefinedDeep } from '../lib/utils';
import { normalizeVisaType } from './visaNormalizer';
import { getTaskContentLabel } from './taskContentUtils';
import { pickShared } from './sharedPersonFields';

/**
 * Sync data when a Foreign Job Seeker is registered or updated
 * Synchronizes personal details, visa details, contact, and fee information to linked tasks and customers
 */
export async function syncFromJobSeeker(seekerData: {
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
}) {
  try {
    const seekerId = seekerData.id;
    const customerId = seekerData.customerId;
    const managementNo = seekerData.managementNo;
    const taskId = seekerData.taskId;
    const jobSeekExpDate = seekerData.jobSeekExpiryDate || seekerData.jobSearchInfo?.jobSeekExpiryDate || '';

    // 1. Sync to Tasks
    const tasksToUpdate = new Map<string, any>();

    if (taskId) {
      try {
        const tSnap = await getDoc(doc(db, 'tasks', taskId));
        if (tSnap.exists()) {
          tasksToUpdate.set(taskId, tSnap.data());
        }
      } catch (tErr) {
        console.warn('Error fetching task by taskId in syncFromJobSeeker:', tErr);
      }
    }

    if (seekerData.taskSerialNumber) {
      try {
        const qS = query(collection(db, 'tasks'), where('serialNumber', '==', seekerData.taskSerialNumber.trim()));
        const snapS = await getDocs(qS);
        snapS.forEach(d => tasksToUpdate.set(d.id, d.data()));
      } catch (sErr) {
        console.warn('Error fetching tasks by serialNumber in syncFromJobSeeker:', sErr);
      }
    }

    if (seekerId) {
      const q1 = query(collection(db, 'tasks'), where('foreignJobSeekerId', '==', seekerId));
      const snap1 = await getDocs(q1);
      snap1.forEach(d => tasksToUpdate.set(d.id, d.data()));

      const q2 = query(collection(db, 'tasks'), where('jobSeekerId', '==', seekerId));
      const snap2 = await getDocs(q2);
      snap2.forEach(d => tasksToUpdate.set(d.id, d.data()));
    }

    if (managementNo) {
      const q3 = query(collection(db, 'tasks'), where('managementNo', '==', managementNo));
      const snap3 = await getDocs(q3);
      snap3.forEach(d => tasksToUpdate.set(d.id, d.data()));
    }

    if (customerId) {
      const q4 = query(collection(db, 'tasks'), where('customerId', '==', customerId));
      const snap4 = await getDocs(q4);
      snap4.forEach(d => tasksToUpdate.set(d.id, d.data()));
    }

    if (tasksToUpdate.size === 0) {
      if (seekerData.registrationNumber) {
        const qReg = query(collection(db, 'tasks'), where('registrationNumber', '==', seekerData.registrationNumber.trim()));
        const snapReg = await getDocs(qReg);
        snapReg.forEach(d => tasksToUpdate.set(d.id, d.data()));
      }
      if (tasksToUpdate.size === 0 && seekerData.name) {
        const qName = query(collection(db, 'tasks'), where('customerName', '==', seekerData.name.trim()));
        const snapName = await getDocs(qName);
        snapName.forEach(d => tasksToUpdate.set(d.id, d.data()));
      }
      if (tasksToUpdate.size === 0 && seekerData.contact) {
        const qContact = query(collection(db, 'tasks'), where('customerContact', '==', seekerData.contact.trim()));
        const snapContact = await getDocs(qContact);
        snapContact.forEach(d => tasksToUpdate.set(d.id, d.data()));
      }
    }

    let firstMatchedTaskId = '';
    let firstMatchedTaskSerial = '';

    if (tasksToUpdate.size > 0) {
      const batch = writeBatch(db);
      for (const [tId, existingTaskData] of tasksToUpdate.entries()) {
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
              updatedAt: new Date().toISOString(),
            };
            if (clearAction === 'revert') {
              completedClearUpdates.status = 'consultation';
              if (clearedDateKey && existingContractKey === clearedDateKey) {
                completedClearUpdates.contractDate = '';
              }
            }
            batch.update(doc(db, 'tasks', tId), removeUndefinedDeep(completedClearUpdates));
          }
          continue;
        }

        const taskRef = doc(db, 'tasks', tId);
        const updates: any = {
          ...pickShared('seeker', 'task', seekerData, existingTaskData),
          workplace: applyIfValid(seekerData.currentWorkplace, existingTaskData?.workplace) || '',
          job: applyIfValid(seekerData.desiredJob1, existingTaskData?.job) || '',
          isJobSeeker: true,
          jobSeekExpiryDate: applyIfValid(jobSeekExpDate, existingTaskData?.jobSeekExpiryDate) || '',
          updatedAt: new Date().toISOString(),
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

        batch.update(taskRef, removeUndefinedDeep(updates));
      }
      await batch.commit();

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

    // 2. Sync to Customer Document
    if (customerId) {
      try {
        const custRef = doc(db, 'customers', customerId);
        const custSnap = await getDoc(custRef);
        const existingCustData = custSnap.exists() ? custSnap.data() : undefined;
        const custUpdates: any = {
          ...pickShared('seeker', 'customer', seekerData, existingCustData),
          isJobSeeker: true,
          updatedAt: new Date().toISOString(),
        };
        if (seekerData.currentWorkplace) custUpdates.workplace = applyIfValid(seekerData.currentWorkplace, existingCustData?.workplace);
        if (seekerData.desiredJob1) custUpdates.job = applyIfValid(seekerData.desiredJob1, existingCustData?.job);
        if (jobSeekExpDate) custUpdates.jobSeekExpiryDate = applyIfValid(jobSeekExpDate, existingCustData?.jobSeekExpiryDate);
        if (seekerData.annualIncome) custUpdates.annualIncome = applyIfValid(seekerData.annualIncome, existingCustData?.annualIncome);
        if (seekerData.photoUrl) custUpdates.photoUrl = applyIfValid(seekerData.photoUrl, existingCustData?.photoUrl);

        await updateDoc(custRef, removeUndefinedDeep(custUpdates));
      } catch (custErr) {
        console.warn('Failed to update customer from job seeker:', custErr);
      }
    }

    // 3. Auto-sync fee information to Finance Income module
    try {
      await syncJobSeekerFeesToIncome({
        ...seekerData,
        id: seekerId,
        customerId,
        managementNo,
        taskId: taskId || firstMatchedTaskId
      });
    } catch (incomeErr) {
      console.warn('Failed to sync job seeker fee to income:', incomeErr);
    }
  } catch (err) {
    console.error('Error syncing from job seeker to tasks/customers:', err);
  }
}

/**
 * Sync data when a Task or Fee is saved / updated in TaskList
 * Synchronizes customer details, visa details, contact, and fee information to linked foreign job seekers and customers
 */
export async function syncFromTask(taskData: {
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
}) {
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

    if (seekerId) {
      try {
        const sSnap = await getDoc(doc(db, 'foreign_job_seekers', seekerId));
        if (sSnap.exists()) {
          seekersToUpdate.set(seekerId, sSnap.data());
        }
      } catch (sErr) {
        console.warn('Error fetching seeker by seekerId in syncFromTask:', sErr);
      }
    }

    if (taskId) {
      const q1 = query(collection(db, 'foreign_job_seekers'), where('taskId', '==', taskId));
      const snap1 = await getDocs(q1);
      snap1.forEach(d => seekersToUpdate.set(d.id, d.data()));
    }

    if (managementNo) {
      const q2 = query(collection(db, 'foreign_job_seekers'), where('managementNo', '==', managementNo));
      const snap2 = await getDocs(q2);
      snap2.forEach(d => seekersToUpdate.set(d.id, d.data()));
    }

    if (customerId) {
      const q3 = query(collection(db, 'foreign_job_seekers'), where('customerId', '==', customerId));
      const snap3 = await getDocs(q3);
      snap3.forEach(d => seekersToUpdate.set(d.id, d.data()));
    }

    if (seekersToUpdate.size === 0 && registrationNumber) {
      const qReg = query(collection(db, 'foreign_job_seekers'), where('registrationNumber', '==', registrationNumber));
      const snapReg = await getDocs(qReg);
      snapReg.forEach(d => seekersToUpdate.set(d.id, d.data()));
    }

    if (seekersToUpdate.size === 0 && customerContact) {
      const qContact = query(collection(db, 'foreign_job_seekers'), where('contact', '==', customerContact));
      const snapContact = await getDocs(qContact);
      snapContact.forEach(d => seekersToUpdate.set(d.id, d.data()));
    }

    if (seekersToUpdate.size === 0 && customerName) {
      const q4 = query(collection(db, 'foreign_job_seekers'), where('name', '==', customerName));
      const snap4 = await getDocs(q4);
      snap4.forEach(d => seekersToUpdate.set(d.id, d.data()));

      const q5 = query(collection(db, 'foreign_job_seekers'), where('nameKor', '==', customerName));
      const snap5 = await getDocs(q5);
      snap5.forEach(d => seekersToUpdate.set(d.id, d.data()));
    }

    let firstMatchedSeekerId = '';
    let firstMatchedManagementNo = '';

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
      for (const [sId, existingSeekerData] of seekersToUpdate.entries()) {
        if (!firstMatchedSeekerId) firstMatchedSeekerId = sId;
        if (!firstMatchedManagementNo && existingSeekerData?.managementNo) firstMatchedManagementNo = existingSeekerData.managementNo;

        const seekerRef = doc(db, 'foreign_job_seekers', sId);
        const updates: any = {
          updatedAt: serverTimestamp(),
        };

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
            // 이미 매칭된 상태군에 속해 있지 않으면 매칭 규칙의 첫 번째 상태로 갱신
            if (!matchedRule.seekerStatuses.includes(currentSeekerStatus)) {
              updates.status = matchedRule.seekerStatuses[0];
            }
          }
        }

        Object.assign(updates, pickShared('task', 'seeker', taskData, existingSeekerData));
        if (taskData.explicitNameSync) {
          const explicitName = typeof taskData.customerName === 'string' ? taskData.customerName.trim() : '';
          const explicitNameKor = typeof taskData.customerNameKor === 'string' ? taskData.customerNameKor.trim() : '';
          if (explicitName) updates.name = explicitName;
          updates.nameKor = explicitNameKor;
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

        // Only assign taskId/taskSerialNumber and fee info if this task IS the linked task or the seeker has no linked task yet!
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

        batch.update(seekerRef, updates);
      }
      await batch.commit();

      if (firstMatchedSeekerId) {
        try {
          const sharedTaskUpdates = getSharedJobSeekerTaskFields({
            ...taskData,
            ...pickShared('task', 'seeker', taskData),
          });
          await updateLinkedActiveTasks(firstMatchedSeekerId, sharedTaskUpdates, taskId);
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
    } else if (taskData.isJobSeeker && (customerName || registrationNumber)) {
      // Auto-create foreign_job_seekers record if task was registered as job seeker and no record exists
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

    // Sync shared person & job seeker info to Customer document
    if (customerId) {
      try {
        const custRef = doc(db, 'customers', customerId);
        const custSnap = await getDoc(custRef);
        const existingCustData = custSnap.exists() ? custSnap.data() : undefined;
        const custUpdates: any = {
          ...pickShared('task', 'customer', taskData, existingCustData),
          updatedAt: new Date().toISOString(),
        };
        if (taskData.skipCustomerNameOverwrite) {
          delete custUpdates.name;
          delete custUpdates.nameKor;
          delete custUpdates.normalizedName;
        } else if (taskData.explicitNameSync) {
          const explicitName = typeof taskData.customerName === 'string' ? taskData.customerName.trim() : '';
          const explicitNameKor = typeof taskData.customerNameKor === 'string' ? taskData.customerNameKor.trim() : '';
          if (explicitName) {
            custUpdates.name = explicitName;
            custUpdates.normalizedName = normalizeName(explicitName);
          }
          custUpdates.nameKor = explicitNameKor;
        }
        if (taskData.isJobSeeker !== undefined) custUpdates.isJobSeeker = taskData.isJobSeeker;
        if (jobSeekExpDate) custUpdates.jobSeekExpiryDate = applyIfValid(jobSeekExpDate, existingCustData?.jobSeekExpiryDate);
        await updateDoc(custRef, removeUndefinedDeep(custUpdates));
      } catch (cErr) {
        console.warn('Failed to update customer from task:', cErr);
      }
    }

    // Auto-sync fee information to Finance Income module
    if (taskId) {
      try {
        await syncTaskFeesToIncome({
          ...taskData,
          id: taskId,
          customerId,
          managementNo: managementNo || firstMatchedManagementNo,
          customerName: customerName || taskData.customerName,
          taskContent: getTaskContentLabel(taskData.taskContent, taskData.customTaskContent)
        });
      } catch (incomeErr) {
        console.warn('Failed to sync task fee to income:', incomeErr);
      }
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

    if (seekersToUpdate.size > 0) {
      const batch = writeBatch(db);
      for (const [sId, sData] of seekersToUpdate.entries()) {
        const sRef = doc(db, 'foreign_job_seekers', sId);
        const updates: any = {
          ...pickShared('customer', 'seeker', customerData, sData),
          customerId: customerId,
          updatedAt: serverTimestamp(),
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
        batch.update(sRef, removeUndefinedDeep(updates));
      }
      await batch.commit();
    }

    // 2. Sync to tasks (all 14 shared fields, skip completed tasks)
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
      let hasActiveTaskUpdate = false;
      for (const [tId, tData] of tasksToUpdate.entries()) {
        // Skip completed tasks to preserve history
        if (tData && isTaskCompleted(tData.status)) {
          continue;
        }
        const tRef = doc(db, 'tasks', tId);
        const tUpdates: any = {
          ...pickShared('customer', 'task', customerData, tData),
          updatedAt: new Date().toISOString(),
        };
        if (customerData.isJobSeeker !== undefined) tUpdates.isJobSeeker = customerData.isJobSeeker;
        if (jobSeekExpDate) {
          tUpdates.jobSeekExpiryDate = applyIfValid(jobSeekExpDate, tData?.jobSeekExpiryDate);
        }
        batchT.update(tRef, removeUndefinedDeep(tUpdates));
        hasActiveTaskUpdate = true;
      }
      if (hasActiveTaskUpdate) {
        await batchT.commit();
      }
    }
  } catch (err) {
    console.error('Error syncing from customer to job seeker/tasks:', err);
  }
}
