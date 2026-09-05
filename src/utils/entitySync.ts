import { db } from '../firebase';
import { collection, query, where, getDocs, doc, updateDoc, writeBatch, serverTimestamp, getDoc } from 'firebase/firestore';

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

    // 1. Sync to Tasks
    const tasksToUpdate = new Map<string, any>();

    // If specific taskId exists
    if (taskId) {
      tasksToUpdate.set(taskId, true);
    }

    // Query tasks by foreignJobSeekerId / jobSeekerId
    if (seekerId) {
      const q1 = query(collection(db, 'tasks'), where('foreignJobSeekerId', '==', seekerId));
      const snap1 = await getDocs(q1);
      snap1.forEach(d => tasksToUpdate.set(d.id, d.data()));

      const q2 = query(collection(db, 'tasks'), where('jobSeekerId', '==', seekerId));
      const snap2 = await getDocs(q2);
      snap2.forEach(d => tasksToUpdate.set(d.id, d.data()));
    }

    // Query tasks by managementNo
    if (managementNo) {
      const q3 = query(collection(db, 'tasks'), where('managementNo', '==', managementNo));
      const snap3 = await getDocs(q3);
      snap3.forEach(d => tasksToUpdate.set(d.id, d.data()));
    }

    // Query tasks by customerId if available
    if (customerId) {
      const q4 = query(collection(db, 'tasks'), where('customerId', '==', customerId));
      const snap4 = await getDocs(q4);
      snap4.forEach(d => tasksToUpdate.set(d.id, d.data()));
    }

    // Fallback: Query by registration number, contact or name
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

        const taskRef = doc(db, 'tasks', tId);
        const updates: any = {
          customerName: seekerData.name?.trim() || '',
          customerNameKor: (seekerData.nameKor || '').trim(),
          customerContact: seekerData.contact || '',
          customerBirthDate: seekerData.birthDate || '',
          customerGender: seekerData.gender === 'female' ? 'female' : 'male',
          customerAddress: seekerData.residence || '',
          customerAddressDetail: seekerData.detailedResidence || '',
          registrationNumber: seekerData.registrationNumber || '',
          visaType: seekerData.visaType || '',
          nationality: seekerData.nationality || '',
          workplace: seekerData.currentWorkplace || '',
          job: seekerData.desiredJob1 || '',
          isJobSeeker: true,
          updatedAt: new Date().toISOString(),
        };

        if (seekerData.desiredVisaType) {
          updates.targetVisaType = seekerData.desiredVisaType;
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

        batch.update(taskRef, updates);
      }
      await batch.commit();

      // If foreign_job_seeker did not have taskId recorded, link it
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
  } catch (err) {
    console.error('Error syncing from job seeker to tasks/customers:', err);
  }
}

/**
 * Sync data when a Task or Fee is saved / updated in TaskList
 * Synchronizes customer details, visa details, contact, and fee information to linked foreign job seekers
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
  nationality?: string;
  workplace?: string;
  job?: string;
  foreignJobSeekerId?: string;
  jobSeekerId?: string;
  managementNo?: string;
  serialNumber?: string;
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

    const seekersToUpdate = new Map<string, any>();

    if (seekerId) {
      seekersToUpdate.set(seekerId, true);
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
      const batch = writeBatch(db);
      for (const [sId, existingSeekerData] of seekersToUpdate.entries()) {
        if (!firstMatchedSeekerId) firstMatchedSeekerId = sId;
        if (!firstMatchedManagementNo && existingSeekerData?.managementNo) firstMatchedManagementNo = existingSeekerData.managementNo;

        const seekerRef = doc(db, 'foreign_job_seekers', sId);
        const updates: any = {
          updatedAt: serverTimestamp(),
        };

        if (customerName) updates.name = customerName;
        if (taskData.customerNameKor !== undefined) updates.nameKor = taskData.customerNameKor;
        if (taskData.customerContact !== undefined) updates.contact = taskData.customerContact;
        if (taskData.customerBirthDate !== undefined) updates.birthDate = taskData.customerBirthDate;
        if (taskData.customerGender !== undefined) updates.gender = taskData.customerGender;
        if (taskData.customerAddress !== undefined) updates.residence = taskData.customerAddress;
        if (taskData.customerAddressDetail !== undefined) updates.detailedResidence = taskData.customerAddressDetail;
        if (taskData.registrationNumber !== undefined) updates.registrationNumber = taskData.registrationNumber;
        if (taskData.visaType !== undefined) updates.visaType = taskData.visaType;
        if (taskData.targetVisaType !== undefined) updates.desiredVisaType = taskData.targetVisaType;
        if (taskData.stayEndDate !== undefined) updates.visaExpiryDate = taskData.stayEndDate;
        if (taskData.nationality !== undefined) updates.nationality = taskData.nationality;
        if (taskData.workplace !== undefined) updates.currentWorkplace = taskData.workplace;
        if (taskData.job !== undefined) updates.desiredJob1 = taskData.job;
        if (taskId) updates.taskId = taskId;
        if (taskData.serialNumber) updates.taskSerialNumber = taskData.serialNumber;
        if (customerId) updates.customerId = customerId;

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

        batch.update(seekerRef, updates);
      }
      await batch.commit();

      // If task did not have foreignJobSeekerId / managementNo, update task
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
  stayStartDate?: string;
  nationality?: string;
  job?: string;
  workplace?: string;
  passportNumber?: string;
  passportIssueDate?: string;
  passportExpiryDate?: string;
  residenceProvider?: any;
  identityGuarantor?: any;
  [key: string]: any;
}) {
  try {
    const customerId = customerData.id;
    const name = customerData.name?.trim();

    // 1. Sync to foreign_job_seekers
    const seekersToUpdate = new Map<string, boolean>();
    if (customerId) {
      const q1 = query(collection(db, 'foreign_job_seekers'), where('customerId', '==', customerId));
      const snap1 = await getDocs(q1);
      snap1.forEach(d => seekersToUpdate.set(d.id, true));
    }
    if (seekersToUpdate.size === 0 && name) {
      const q2 = query(collection(db, 'foreign_job_seekers'), where('name', '==', name));
      const snap2 = await getDocs(q2);
      snap2.forEach(d => seekersToUpdate.set(d.id, true));
    }

    if (seekersToUpdate.size > 0) {
      const batch = writeBatch(db);
      for (const sId of seekersToUpdate.keys()) {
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
          visaType: customerData.visaType || '',
          nationality: customerData.nationality || '',
          currentWorkplace: customerData.workplace || '',
          desiredJob1: customerData.job || '',
          customerId: customerId,
          updatedAt: serverTimestamp(),
        };
        if (customerData.visaExpiryDate) {
          updates.visaExpiryDate = customerData.visaExpiryDate;
        }
        batch.update(sRef, updates);
      }
      await batch.commit();
    }
  } catch (err) {
    console.error('Error syncing from customer to job seeker:', err);
  }
}
