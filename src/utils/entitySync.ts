import { db } from '../firebase';
import { collection, query, where, getDocs, doc, updateDoc, writeBatch, serverTimestamp, getDoc, addDoc } from 'firebase/firestore';
import { getJobSeekerStatusMappings } from '../services/jobSeekerStatusMappingService';
import { isTaskCompleted, applyIfValid, updateLinkedActiveTasks, getSharedJobSeekerTaskFields } from '../services/jobSeekerTaskSyncService';
import { syncJobSeekerFeesToIncome, syncTaskFeesToIncome } from '../services/incomeSyncService';
import { removeUndefinedDeep } from '../lib/utils';
import { normalizeVisaType } from './visaNormalizer';
import { getTaskContentLabel } from './taskContentUtils';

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

        // Skip completed tasks to preserve history!
        if (existingTaskData && isTaskCompleted(existingTaskData.status)) {
          continue;
        }

        const taskRef = doc(db, 'tasks', tId);
        const updates: any = {
          customerName: applyIfValid(seekerData.name?.trim(), existingTaskData?.customerName) || '',
          customerNameKor: applyIfValid((seekerData.nameKor || '').trim(), existingTaskData?.customerNameKor) || '',
          customerContact: applyIfValid(seekerData.contact, existingTaskData?.customerContact) || '',
          customerBirthDate: applyIfValid(seekerData.birthDate, existingTaskData?.customerBirthDate) || '',
          customerGender: (applyIfValid(seekerData.gender === 'female' ? 'female' : seekerData.gender === 'male' ? 'male' : undefined, existingTaskData?.customerGender) || 'male'),
          customerAddress: applyIfValid(seekerData.residence, existingTaskData?.customerAddress) || '',
          customerAddressDetail: applyIfValid(seekerData.detailedResidence, existingTaskData?.customerAddressDetail) || '',
          registrationNumber: applyIfValid(seekerData.registrationNumber, existingTaskData?.registrationNumber) || '',
          visaType: normalizeVisaType(applyIfValid(seekerData.visaType, existingTaskData?.visaType)) || '',
          nationality: applyIfValid(seekerData.nationality, existingTaskData?.nationality) || '',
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
        if (seekerData.visaExpiryDate) {
          updates.stayEndDate = seekerData.visaExpiryDate;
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

        // Fee updates sync
        if (seekerData.totalFee !== undefined) {
          updates.totalFee = seekerData.totalFee || 0;
          updates.downPayment = seekerData.downPayment || 0;
          updates.downPaymentDate = seekerData.downPaymentDate || '';
          updates.isDownPaymentPaid = !!seekerData.downPaymentDate;
          updates.balance = seekerData.balance || 0;
          updates.balanceDate = seekerData.balanceDate || '';
          updates.isBalancePaid = !!seekerData.balanceDate;
          updates.itemizedFees = seekerData.itemizedFees || [];

          if (seekerData.downPaymentDate) {
            updates.contractDate = seekerData.downPaymentDate;
            if (existingTaskData && (existingTaskData.status === 'consultation' || existingTaskData.status === 'reception' || existingTaskData.status === '접수')) {
              updates.status = 'contract';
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
        const custUpdates: any = {
          isJobSeeker: true,
          updatedAt: new Date().toISOString(),
        };
        if (seekerData.name) custUpdates.name = seekerData.name.trim();
        if (seekerData.nameKor) custUpdates.nameKor = seekerData.nameKor.trim();
        if (seekerData.contact) custUpdates.contact = seekerData.contact.trim();
        if (seekerData.registrationNumber) custUpdates.registrationNumber = seekerData.registrationNumber.trim();
        if (seekerData.birthDate) custUpdates.birthDate = seekerData.birthDate;
        if (seekerData.gender) custUpdates.gender = seekerData.gender;
        if (seekerData.residence) custUpdates.address = seekerData.residence;
        if (seekerData.detailedResidence) custUpdates.detailedAddress = seekerData.detailedResidence;
        if (seekerData.visaType) custUpdates.visaType = normalizeVisaType(seekerData.visaType);
        if (seekerData.visaExpiryDate) custUpdates.visaExpiryDate = seekerData.visaExpiryDate;
        if (seekerData.nationality) custUpdates.nationality = seekerData.nationality;
        if (seekerData.currentWorkplace) custUpdates.workplace = seekerData.currentWorkplace;
        if (seekerData.desiredJob1) custUpdates.job = seekerData.desiredJob1;
        if (jobSeekExpDate) custUpdates.jobSeekExpiryDate = jobSeekExpDate;
        if (seekerData.photoUrl) custUpdates.photoUrl = seekerData.photoUrl;

        await updateDoc(custRef, custUpdates);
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

        if (taskData.status !== undefined && statusMappings.length > 0) {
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

        if (customerName) updates.name = customerName;
        if (taskData.customerNameKor !== undefined) updates.nameKor = taskData.customerNameKor;
        if (taskData.customerContact !== undefined) updates.contact = taskData.customerContact;
        if (taskData.customerBirthDate !== undefined) updates.birthDate = taskData.customerBirthDate;
        if (taskData.customerGender !== undefined) updates.gender = taskData.customerGender;
        if (taskData.customerAddress !== undefined) updates.residence = taskData.customerAddress;
        if (taskData.customerAddressDetail !== undefined) updates.detailedResidence = taskData.customerAddressDetail;
        if (taskData.registrationNumber !== undefined) updates.registrationNumber = taskData.registrationNumber;
        if (taskData.visaType !== undefined) updates.visaType = normalizeVisaType(taskData.visaType);
        if (taskData.targetVisaType !== undefined) updates.desiredVisaType = normalizeVisaType(taskData.targetVisaType);
        if (taskData.stayEndDate !== undefined) updates.visaExpiryDate = taskData.stayEndDate;
        if (jobSeekExpDate) {
          updates.jobSeekExpiryDate = jobSeekExpDate;
          updates.jobSearchInfo = {
            ...(existingSeekerData?.jobSearchInfo || {}),
            ...(taskData.jobSearchInfo || {}),
            jobSeekExpiryDate: jobSeekExpDate,
          };
        }
        if (taskData.nationality !== undefined) updates.nationality = taskData.nationality;
        if (taskData.workplace !== undefined) updates.currentWorkplace = taskData.workplace;
        if (taskData.job !== undefined) {
          if (taskData.job && !existingSeekerData?.currentJobDescription) {
            updates.currentJobDescription = taskData.job;
          }
        }
        if (taskData.jobSearchInfo?.desiredJobConditions?.desiredJobType) {
          updates.desiredJobNotes = taskData.jobSearchInfo.desiredJobConditions.desiredJobType;
          updates.desiredJob1 = taskData.jobSearchInfo.desiredJobConditions.desiredJobType;
        }

        const isCurrentLinkedTask = 
          (existingSeekerData?.taskId && existingSeekerData.taskId === taskId) ||
          (existingSeekerData?.taskSerialNumber && taskData.serialNumber && existingSeekerData.taskSerialNumber === taskData.serialNumber) ||
          (taskData.jobSeekerId && taskData.jobSeekerId === sId) ||
          (taskData.foreignJobSeekerId && taskData.foreignJobSeekerId === sId);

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
            name: customerName || taskData.customerName,
            nameKor: taskData.customerNameKor,
            contact: customerContact || taskData.customerContact,
            registrationNumber,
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
          birthDate: taskData.customerBirthDate || '',
          gender: taskData.customerGender || 'male',
          residence: taskData.customerAddress || '',
          detailedResidence: taskData.customerAddressDetail || '',
          registrationNumber: registrationNumber || '',
          visaType: normalizeVisaType(taskData.visaType) || '',
          desiredVisaType: normalizeVisaType(taskData.targetVisaType) || '',
          visaExpiryDate: taskData.stayEndDate || '',
          jobSeekExpiryDate: jobSeekExpDate,
          nationality: taskData.nationality || '',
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

    // Sync job seeker info to Customer document
    if (customerId) {
      try {
        const custRef = doc(db, 'customers', customerId);
        const custUpdates: any = {
          updatedAt: new Date().toISOString(),
        };
        if (taskData.isJobSeeker !== undefined) custUpdates.isJobSeeker = taskData.isJobSeeker;
        if (jobSeekExpDate) custUpdates.jobSeekExpiryDate = jobSeekExpDate;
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
    const jobSeekExpDate = customerData.jobSeekExpiryDate || customerData.jobSearchInfo?.jobSeekExpiryDate || '';

    // 1. Sync to foreign_job_seekers
    const seekersToUpdate = new Map<string, any>();
    if (customerId) {
      const q1 = query(collection(db, 'foreign_job_seekers'), where('customerId', '==', customerId));
      const snap1 = await getDocs(q1);
      snap1.forEach(d => seekersToUpdate.set(d.id, d.data()));
    }
    if (seekersToUpdate.size === 0 && name) {
      const q2 = query(collection(db, 'foreign_job_seekers'), where('name', '==', name));
      const snap2 = await getDocs(q2);
      snap2.forEach(d => seekersToUpdate.set(d.id, d.data()));
    }

    if (seekersToUpdate.size > 0) {
      const batch = writeBatch(db);
      for (const [sId, sData] of seekersToUpdate.entries()) {
        const sRef = doc(db, 'foreign_job_seekers', sId);
        const updates: any = {
          name: customerData.name,
          nameKor: customerData.nameKor || '',
          contact: customerData.contact || '',
          registrationNumber: customerData.registrationNumber || '',
          birthDate: customerData.birthDate || '',
          gender: customerData.gender || 'male',
          residence: customerData.address || '',
          detailedResidence: customerData.detailedAddress || '',
          visaType: normalizeVisaType(customerData.visaType) || '',
          nationality: customerData.nationality || '',
          currentWorkplace: customerData.workplace || '',
          currentJobDescription: customerData.job || sData?.currentJobDescription || '',
          customerId: customerId,
          updatedAt: serverTimestamp(),
        };
        if (customerData.visaExpiryDate) {
          updates.visaExpiryDate = customerData.visaExpiryDate;
        }
        if (jobSeekExpDate) {
          updates.jobSeekExpiryDate = jobSeekExpDate;
          updates.jobSearchInfo = {
            ...(sData?.jobSearchInfo || {}),
            jobSeekExpiryDate: jobSeekExpDate,
          };
        }
        batch.update(sRef, updates);
      }
      await batch.commit();
    }

    // 2. Sync to tasks
    const tasksToUpdate = new Map<string, boolean>();
    if (customerId) {
      const qT1 = query(collection(db, 'tasks'), where('customerId', '==', customerId));
      const snapT1 = await getDocs(qT1);
      snapT1.forEach(d => tasksToUpdate.set(d.id, true));
    }
    if (tasksToUpdate.size === 0 && name) {
      const qT2 = query(collection(db, 'tasks'), where('customerName', '==', name));
      const snapT2 = await getDocs(qT2);
      snapT2.forEach(d => tasksToUpdate.set(d.id, true));
    }

    if (tasksToUpdate.size > 0) {
      const batchT = writeBatch(db);
      for (const tId of tasksToUpdate.keys()) {
        const tRef = doc(db, 'tasks', tId);
        const tUpdates: any = {
          customerName: customerData.name || '',
          customerContact: customerData.contact || '',
          registrationNumber: customerData.registrationNumber || '',
          visaType: normalizeVisaType(customerData.visaType) || '',
          stayEndDate: customerData.visaExpiryDate || '',
          updatedAt: new Date().toISOString(),
        };
        if (customerData.isJobSeeker !== undefined) tUpdates.isJobSeeker = customerData.isJobSeeker;
        if (jobSeekExpDate) {
          tUpdates.jobSeekExpiryDate = jobSeekExpDate;
        }
        batchT.update(tRef, removeUndefinedDeep(tUpdates));
      }
      await batchT.commit();
    }
  } catch (err) {
    console.error('Error syncing from customer to job seeker/tasks:', err);
  }
}
