import { db, handleFirestoreError, OperationType } from '../firebase';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  updateDoc,
  query,
  where,
  writeBatch,
  serverTimestamp,
} from 'firebase/firestore';
import { Task, JobSearchInfo } from '../types';
import { removeUndefinedDeep } from '../lib/utils';

export { removeUndefinedDeep } from '../lib/utils';

/**
 * Global in-memory lock registry to prevent recursive/infinite sync loops.
 */
const activeSyncLocks = new Set<string>();

/**
 * Checks if a task is marked as completed (historical archive protection).
 */
export function isTaskCompleted(status?: string): boolean {
  if (!status) return false;
  const s = status.trim().toLowerCase();
  return s === 'completion' || s === '완료';
}

/**
 * Safe value applicator: Do NOT overwrite a non-empty existing value with an empty/blank value.
 */
export function applyIfValid<T>(newVal: T | undefined | null, existingVal: T | undefined | null): T | undefined {
  if (newVal === undefined || newVal === null) {
    return existingVal ?? undefined;
  }
  if (typeof newVal === 'string') {
    if (newVal.trim() === '' && existingVal && typeof existingVal === 'string' && existingVal.trim() !== '') {
      return existingVal;
    }
    return newVal as unknown as T;
  }
  if (Array.isArray(newVal)) {
    if (newVal.length === 0 && Array.isArray(existingVal) && existingVal.length > 0) {
      return existingVal;
    }
    return newVal as unknown as T;
  }
  return newVal;
}

/**
 * Maps common fields from a ForeignJobSeeker record into Task field structure.
 * Task-exclusive fields (serialNumber, taskContent, status, fee, etc.) are strictly excluded.
 */
export function getSharedJobSeekerTaskFields(
  seekerData: Record<string, any>,
  existingTaskData?: Partial<Task> | null
): Partial<Task> {
  const existingJobSearchInfo = existingTaskData?.jobSearchInfo || {};
  const seekerJobSearchInfo = seekerData.jobSearchInfo || {};

  // Build careers array from seeker experience or existing
  const careers = (seekerData.experience && seekerData.experience.length > 0)
    ? seekerData.experience.map((c: any, idx: number) => ({
        id: c.id || `career_${idx}_${Date.now()}`,
        startDate: c.startDate || '',
        endDate: c.endDate || '',
        companyName: c.companyName || '',
        jobRole: c.jobTitle || c.jobRole || '',
        sourceId: c.sourceType || c.source || 'manual',
      }))
    : (existingJobSearchInfo.careers || []);

  // Build prevWorkplace1
  const prevWorkplace1 = {
    companyName: applyIfValid(seekerData.currentWorkplace, existingJobSearchInfo.prevWorkplace1?.companyName) || '',
    representative: applyIfValid(seekerData.currentManager, existingJobSearchInfo.prevWorkplace1?.representative) || '',
    jobRole: applyIfValid(seekerData.currentJobDescription, existingJobSearchInfo.prevWorkplace1?.jobRole) || '',
    contact: applyIfValid(seekerData.currentWorkplaceContact, existingJobSearchInfo.prevWorkplace1?.contact) || '',
    period: applyIfValid(seekerData.workPeriod, existingJobSearchInfo.prevWorkplace1?.period) || '',
    startDate: existingJobSearchInfo.prevWorkplace1?.startDate || '',
    endDate: existingJobSearchInfo.prevWorkplace1?.endDate || '',
    salary: applyIfValid(seekerData.currentSalary, existingJobSearchInfo.prevWorkplace1?.salary) || '',
    location: applyIfValid(seekerData.currentWorkplaceAddress, existingJobSearchInfo.prevWorkplace1?.location) || '',
    detailedAddress: applyIfValid(seekerData.currentWorkplaceDetailAddress, existingJobSearchInfo.prevWorkplace1?.detailedAddress) || '',
  };

  // Build desiredJobConditions
  const desiredJobConditions = {
    ...(existingJobSearchInfo.desiredJobConditions || {}),
    desiredJobType: applyIfValid(seekerData.desiredJobNotes || seekerData.desiredJob1, existingJobSearchInfo.desiredJobConditions?.desiredJobType) || '',
    desiredWorkArea: applyIfValid(seekerData.desiredLocation, existingJobSearchInfo.desiredJobConditions?.desiredWorkArea) || '',
    desiredSalary: applyIfValid(seekerData.desiredSalary, existingJobSearchInfo.desiredJobConditions?.desiredSalary) || '',
    desiredBonus: applyIfValid(seekerData.desiredBonus, existingJobSearchInfo.desiredJobConditions?.desiredBonus) || '',
    availableStartDate: applyIfValid(seekerData.availableStartDate, (existingJobSearchInfo.desiredJobConditions as any)?.availableStartDate) || '',
    workDaysPerWeek: applyIfValid(seekerData.desiredWorkDaysPerWeek, existingJobSearchInfo.desiredJobConditions?.workDaysPerWeek) || '',
    dayNightShift: (applyIfValid(seekerData.dayNightShift, existingJobSearchInfo.desiredJobConditions?.dayNightShift) as any) || 'none',
    rotationShift: (applyIfValid(
      seekerData.shiftWorkPossible === 'possible' ? 'possible' : seekerData.shiftWorkPossible === 'impossible' ? 'impossible' : undefined,
      existingJobSearchInfo.desiredJobConditions?.rotationShift
    ) as any) || 'impossible',
  };

  // Build koreanLevel
  const koreanLevel: Record<string, any> = {
    topik: applyIfValid(seekerData.topikLevel, existingJobSearchInfo.koreanLevel?.topik) || '',
    kiip: applyIfValid(seekerData.kiipLevel, existingJobSearchInfo.koreanLevel?.kiip) || '',
  };
  const klGeneral = applyIfValid(seekerData.koreanEvaluation, existingJobSearchInfo.koreanLevel?.general);
  if (klGeneral) {
    koreanLevel.general = klGeneral;
  }

  // Compiled jobSearchInfo
  const compiledJobSearchInfo: Record<string, any> = {
    ...existingJobSearchInfo,
    ...seekerJobSearchInfo,
    jobSeekExpiryDate: applyIfValid(seekerData.jobSeekExpiryDate, existingJobSearchInfo.jobSeekExpiryDate) || '',
    finalSchoolName: applyIfValid(seekerData.schoolName, existingJobSearchInfo.finalSchoolName) || '',
    certifications: applyIfValid(seekerData.certifications, existingJobSearchInfo.certifications) || '',
    height: applyIfValid(seekerData.height, existingJobSearchInfo.height) || '',
    weight: applyIfValid(seekerData.weight, existingJobSearchInfo.weight) || '',
    residencePeriod: applyIfValid(seekerData.residencePeriod, existingJobSearchInfo.residencePeriod) || '',
    desiredVisaType: applyIfValid(seekerData.desiredVisaType, existingJobSearchInfo.desiredVisaType) || '',
    specialNotes: applyIfValid(seekerData.notes, existingJobSearchInfo.specialNotes) || '',
    careers,
    prevWorkplace1,
    prevWorkplaces: seekerData.prevWorkplaces || existingJobSearchInfo.prevWorkplaces || [],
    koreanLevel,
    desiredJobConditions,
  };

  const validMaritalStatus = applyIfValid(seekerData.maritalStatus, existingJobSearchInfo.maritalStatus);
  if (validMaritalStatus) {
    compiledJobSearchInfo.maritalStatus = validMaritalStatus;
  }

  const validEducationLevel = applyIfValid(seekerData.educationLevel, existingJobSearchInfo.educationLevel);
  if (validEducationLevel) {
    compiledJobSearchInfo.educationLevel = validEducationLevel;
  }

  const validDriverLicense = applyIfValid(seekerData.hasDriverLicense, existingJobSearchInfo.hasDriverLicense);
  if (validDriverLicense) {
    compiledJobSearchInfo.hasDriverLicense = validDriverLicense;
  }

  const sharedTaskUpdates: Partial<Task> = {
    customerName: applyIfValid(seekerData.name?.trim(), existingTaskData?.customerName) || '',
    customerNameKor: applyIfValid(seekerData.nameKor?.trim(), (existingTaskData as any)?.customerNameKor) || '',
    customerContact: applyIfValid(seekerData.contact?.trim(), existingTaskData?.customerContact) || '',
    customerBirthDate: applyIfValid(seekerData.birthDate, existingTaskData?.customerBirthDate) || '',
    customerGender: (applyIfValid(
      seekerData.gender === 'female' ? 'female' : seekerData.gender === 'male' ? 'male' : undefined,
      existingTaskData?.customerGender
    ) as any) || (existingTaskData?.customerGender || 'male'),
    customerAddress: applyIfValid(seekerData.residence, existingTaskData?.customerAddress) || '',
    customerAddressDetail: applyIfValid(seekerData.detailedResidence, existingTaskData?.customerAddressDetail) || '',
    customerType: 'foreigner',
    registrationNumber: applyIfValid(seekerData.registrationNumber?.trim(), existingTaskData?.registrationNumber) || '',
    passportNumber: applyIfValid(seekerData.passportNumber?.trim(), existingTaskData?.passportNumber) || '',
    visaType: applyIfValid(seekerData.visaType, existingTaskData?.visaType) || '',
    targetVisaType: applyIfValid(seekerData.desiredVisaType, existingTaskData?.targetVisaType) || '',
    stayEndDate: applyIfValid(seekerData.visaExpiryDate, existingTaskData?.stayEndDate) || '',
    jobSeekExpiryDate: applyIfValid(seekerData.jobSeekExpiryDate, existingTaskData?.jobSeekExpiryDate) || '',
    nationality: applyIfValid(seekerData.nationality, existingTaskData?.nationality) || '',
    workplace: applyIfValid(seekerData.currentWorkplace, existingTaskData?.workplace) || '',
    job: applyIfValid(seekerData.desiredJob1 || seekerData.currentJobDescription, existingTaskData?.job) || '',
    schoolName: applyIfValid(seekerData.schoolName, existingTaskData?.schoolName) || '',
    isJobSeeker: true,
    jobSearchInfo: removeUndefinedDeep(compiledJobSearchInfo) as JobSearchInfo,
  };

  // Connection keys (must be maintained)
  const jobSeekerIdVal = seekerData.id || seekerData.jobSeekerId || seekerData.foreignJobSeekerId;
  if (jobSeekerIdVal) {
    sharedTaskUpdates.jobSeekerId = jobSeekerIdVal;
    sharedTaskUpdates.foreignJobSeekerId = jobSeekerIdVal;
  }
  if (seekerData.managementNo) {
    sharedTaskUpdates.managementNo = seekerData.managementNo;
  }
  if (seekerData.customerId) {
    sharedTaskUpdates.customerId = seekerData.customerId;
  }

  // Photo URL
  if (seekerData.photoUrl) {
    sharedTaskUpdates.photoUrl = seekerData.photoUrl;
    sharedTaskUpdates.customerPhotoUrl = seekerData.photoUrl;
  }

  return removeUndefinedDeep(sharedTaskUpdates);
}

/**
 * Extracts common fields from a Task record to update ForeignJobSeeker.
 * Excludes all task-exclusive fields (serialNumber, taskContent, status, fee, etc.).
 */
export function extractCommonFieldsFromTask(
  taskData: Partial<Task> & Record<string, any>,
  existingSeekerData?: Record<string, any> | null
): Record<string, any> {
  const existingJobSearchInfo = existingSeekerData?.jobSearchInfo || {};
  const taskJobSearchInfo = taskData.jobSearchInfo || {};

  const commonUpdates: Record<string, any> = {
    updatedAt: serverTimestamp(),
  };

  // 1. 성명
  if (taskData.customerName !== undefined) {
    commonUpdates.name = applyIfValid(taskData.customerName?.trim(), existingSeekerData?.name);
  }
  if (taskData.customerNameKor !== undefined) {
    commonUpdates.nameKor = applyIfValid(taskData.customerNameKor?.trim(), existingSeekerData?.nameKor);
  }

  // 2. 연락처
  if (taskData.customerContact !== undefined) {
    commonUpdates.contact = applyIfValid(taskData.customerContact?.trim(), existingSeekerData?.contact);
  }

  // 3. 생년월일
  if (taskData.customerBirthDate !== undefined) {
    commonUpdates.birthDate = applyIfValid(taskData.customerBirthDate, existingSeekerData?.birthDate);
  }

  // 4. 성별
  if (taskData.customerGender !== undefined) {
    commonUpdates.gender = applyIfValid(taskData.customerGender, existingSeekerData?.gender);
  }

  // 5. 국적
  if (taskData.nationality !== undefined) {
    commonUpdates.nationality = applyIfValid(taskData.nationality, existingSeekerData?.nationality);
  }

  // 6. 외국인등록번호
  if (taskData.registrationNumber !== undefined) {
    commonUpdates.registrationNumber = applyIfValid(taskData.registrationNumber?.trim(), existingSeekerData?.registrationNumber);
  }

  // 7. 여권번호
  if (taskData.passportNumber !== undefined) {
    commonUpdates.passportNumber = applyIfValid(taskData.passportNumber?.trim(), existingSeekerData?.passportNumber);
  }

  // 8. 체류자격 및 희망자격
  if (taskData.visaType !== undefined) {
    commonUpdates.visaType = applyIfValid(taskData.visaType, existingSeekerData?.visaType);
  }
  if (taskData.targetVisaType !== undefined) {
    commonUpdates.desiredVisaType = applyIfValid(taskData.targetVisaType, existingSeekerData?.desiredVisaType);
  }

  // 9. 체류기간 만료일 및 구직만료일
  if (taskData.stayEndDate !== undefined) {
    commonUpdates.visaExpiryDate = applyIfValid(taskData.stayEndDate, existingSeekerData?.visaExpiryDate);
  }
  const jobSeekExp = taskData.jobSeekExpiryDate || taskJobSearchInfo.jobSeekExpiryDate;
  if (jobSeekExp !== undefined) {
    commonUpdates.jobSeekExpiryDate = applyIfValid(jobSeekExp, existingSeekerData?.jobSeekExpiryDate);
  }

  // 10. 체류지
  if (taskData.customerAddress !== undefined) {
    commonUpdates.residence = applyIfValid(taskData.customerAddress, existingSeekerData?.residence);
  }
  if (taskData.customerAddressDetail !== undefined) {
    commonUpdates.detailedResidence = applyIfValid(taskData.customerAddressDetail, existingSeekerData?.detailedResidence);
  }

  // 11. 현재 근무처
  if (taskData.workplace !== undefined) {
    commonUpdates.currentWorkplace = applyIfValid(taskData.workplace, existingSeekerData?.currentWorkplace);
  }
  if (taskJobSearchInfo.prevWorkplace1) {
    const pw1 = taskJobSearchInfo.prevWorkplace1;
    if (pw1.companyName) commonUpdates.currentWorkplace = pw1.companyName;
    if (pw1.representative) commonUpdates.currentManager = pw1.representative;
    if (pw1.jobRole) commonUpdates.currentJobDescription = pw1.jobRole;
    if (pw1.contact) commonUpdates.currentWorkplaceContact = pw1.contact;
    if (pw1.salary) commonUpdates.currentSalary = pw1.salary;
    if (pw1.location) commonUpdates.currentWorkplaceAddress = pw1.location;
    if (pw1.detailedAddress) commonUpdates.currentWorkplaceDetailAddress = pw1.detailedAddress;
    if (pw1.period) commonUpdates.workPeriod = pw1.period;
  }

  // 12. 직종 (taskData.job은 현재 직업/직무이므로 desiredJob이 아닌 currentJobDescription에 반영)
  if (taskData.job !== undefined) {
    if (taskData.job && !existingSeekerData?.currentJobDescription) {
      commonUpdates.currentJobDescription = taskData.job;
    }
  }

  // 13. 한국어 수준
  if (taskJobSearchInfo.koreanLevel) {
    if (taskJobSearchInfo.koreanLevel.topik) commonUpdates.topikLevel = taskJobSearchInfo.koreanLevel.topik;
    if (taskJobSearchInfo.koreanLevel.kiip) commonUpdates.kiipLevel = taskJobSearchInfo.koreanLevel.kiip;
    if (taskJobSearchInfo.koreanLevel.general) commonUpdates.koreanEvaluation = taskJobSearchInfo.koreanLevel.general;
  }

  // 14. 경력
  if (taskJobSearchInfo.careers && taskJobSearchInfo.careers.length > 0) {
    commonUpdates.experience = taskJobSearchInfo.careers.map((c, i) => ({
      id: c.id || `exp_${i}`,
      companyName: c.companyName || '',
      jobTitle: c.jobRole || '',
      period: c.startDate && c.endDate ? `${c.startDate} ~ ${c.endDate}` : '',
      startDate: c.startDate || '',
      endDate: c.endDate || '',
      source: c.sourceId || 'task_sync',
      badge: '수기'
    }));
  }
  if (taskJobSearchInfo.prevWorkplaces) {
    commonUpdates.prevWorkplaces = taskJobSearchInfo.prevWorkplaces;
  }

  // 15. 학력
  if (taskJobSearchInfo.educationLevel !== undefined) {
    commonUpdates.educationLevel = applyIfValid(taskJobSearchInfo.educationLevel, existingSeekerData?.educationLevel);
  }
  if (taskData.schoolName !== undefined || taskJobSearchInfo.finalSchoolName !== undefined) {
    commonUpdates.schoolName = applyIfValid(taskData.schoolName || taskJobSearchInfo.finalSchoolName, existingSeekerData?.schoolName);
  }

  // 16. 희망 구직조건 (희망 직무/조건 특이사항, 희망지역, 급여, 직종, 교대근무 등)
  if (taskJobSearchInfo.desiredJobConditions) {
    const dc = taskJobSearchInfo.desiredJobConditions;
    if (dc.desiredJobType) {
      commonUpdates.desiredJobNotes = dc.desiredJobType;
      commonUpdates.desiredJob1 = dc.desiredJobType;
    }
    if (dc.desiredWorkArea) commonUpdates.desiredLocation = dc.desiredWorkArea;
    if (dc.desiredSalary) commonUpdates.desiredSalary = dc.desiredSalary;
    if (dc.desiredBonus) commonUpdates.desiredBonus = dc.desiredBonus;
    if ((dc as any).availableStartDate) commonUpdates.availableStartDate = (dc as any).availableStartDate;
    if (dc.workDaysPerWeek) commonUpdates.desiredWorkDaysPerWeek = dc.workDaysPerWeek;
    if (dc.dayNightShift) commonUpdates.dayNightShift = dc.dayNightShift;
    if (dc.rotationShift) {
      commonUpdates.shiftWorkPossible = dc.rotationShift === 'possible' ? 'possible' : 'impossible';
    }
  }

  // 17. 기타 공통 구직조건
  if (taskJobSearchInfo.maritalStatus !== undefined) {
    commonUpdates.maritalStatus = applyIfValid(taskJobSearchInfo.maritalStatus, existingSeekerData?.maritalStatus);
  }
  if (taskJobSearchInfo.height !== undefined) {
    commonUpdates.height = applyIfValid(taskJobSearchInfo.height, existingSeekerData?.height);
  }
  if (taskJobSearchInfo.weight !== undefined) {
    commonUpdates.weight = applyIfValid(taskJobSearchInfo.weight, existingSeekerData?.weight);
  }
  if (taskJobSearchInfo.residencePeriod !== undefined) {
    commonUpdates.residencePeriod = applyIfValid(taskJobSearchInfo.residencePeriod, existingSeekerData?.residencePeriod);
  }
  if (taskJobSearchInfo.hasDriverLicense !== undefined) {
    commonUpdates.hasDriverLicense = applyIfValid(taskJobSearchInfo.hasDriverLicense, existingSeekerData?.hasDriverLicense);
  }
  if (taskJobSearchInfo.certifications !== undefined) {
    commonUpdates.certifications = applyIfValid(taskJobSearchInfo.certifications, existingSeekerData?.certifications);
  }
  if (taskJobSearchInfo.specialNotes !== undefined) {
    commonUpdates.notes = applyIfValid(taskJobSearchInfo.specialNotes, existingSeekerData?.notes);
  }

  // Keep full jobSearchInfo object synchronized as well
  commonUpdates.jobSearchInfo = {
    ...existingJobSearchInfo,
    ...taskJobSearchInfo,
  };

  // Connection keys (strictly maintain)
  const taskSeekerId = taskData.jobSeekerId || taskData.foreignJobSeekerId;
  if (taskSeekerId) {
    commonUpdates.id = taskSeekerId;
  }
  if (taskData.managementNo) {
    commonUpdates.managementNo = taskData.managementNo;
  }
  if (taskData.customerId) {
    commonUpdates.customerId = taskData.customerId;
  }

  // Photo URL
  const photo = taskData.photoUrl || taskData.customerPhotoUrl;
  if (photo) {
    commonUpdates.photoUrl = photo;
  }

  // Clean undefined keys recursively
  return removeUndefinedDeep(commonUpdates);
}

/**
 * Loads foreign_job_seekers record by jobSeekerId and returns mapped initial fields for Task creation.
 */
export async function loadJobSeekerCommonFieldsForTask(jobSeekerId: string): Promise<Partial<Task> | null> {
  if (!jobSeekerId) return null;
  try {
    const docRef = doc(db, 'foreign_job_seekers', jobSeekerId);
    const snap = await getDoc(docRef);
    if (!snap.exists()) {
      return null;
    }
    const seekerData = { id: snap.id, ...snap.data() };
    return getSharedJobSeekerTaskFields(seekerData);
  } catch (err) {
    console.error('Failed to load job seeker data for task initialization:', err);
    return null;
  }
}

/**
 * Updates all active (non-completed) tasks linked to a given jobSeekerId.
 * Completes requirement:
 * "A. 구직자 등록/수정 -> foreign_job_seekers 저장 성공 -> 해당 jobSeekerId와 연결된 진행중 업무카드들의 공통 필드 업데이트"
 * "완료 업무(status === 'completion')는 과거 이력 보존을 위해 자동 수정 금지"
 */
export async function updateLinkedActiveTasks(
  jobSeekerId: string,
  updates: Partial<Task>,
  excludeTaskId?: string
): Promise<number> {
  if (!jobSeekerId) return 0;

  try {
    const tasksToUpdate = new Map<string, any>();

    // 1. Query by jobSeekerId
    const q1 = query(collection(db, 'tasks'), where('jobSeekerId', '==', jobSeekerId));
    const snap1 = await getDocs(q1);
    snap1.forEach((d) => {
      if (d.id !== excludeTaskId) {
        tasksToUpdate.set(d.id, d.data());
      }
    });

    // 2. Query by legacy foreignJobSeekerId
    const q2 = query(collection(db, 'tasks'), where('foreignJobSeekerId', '==', jobSeekerId));
    const snap2 = await getDocs(q2);
    snap2.forEach((d) => {
      if (d.id !== excludeTaskId) {
        tasksToUpdate.set(d.id, d.data());
      }
    });

    if (tasksToUpdate.size === 0) return 0;

    let updatedCount = 0;
    const batch = writeBatch(db);

    for (const [taskId, taskData] of tasksToUpdate.entries()) {
      // Safety rule 2: Skip completed tasks to preserve history!
      if (isTaskCompleted(taskData.status)) {
        continue;
      }

      const taskRef = doc(db, 'tasks', taskId);
      const sanitizedUpdates: Record<string, any> = {
        ...updates,
        updatedAt: new Date().toISOString(),
      };

      // Ensure connection keys are intact
      sanitizedUpdates.jobSeekerId = jobSeekerId;
      sanitizedUpdates.foreignJobSeekerId = jobSeekerId;
      if (updates.managementNo || taskData.managementNo) {
        sanitizedUpdates.managementNo = updates.managementNo || taskData.managementNo;
      }
      if (updates.customerId || taskData.customerId) {
        sanitizedUpdates.customerId = updates.customerId || taskData.customerId;
      }

      // Merge nested jobSearchInfo safely
      if (updates.jobSearchInfo || taskData.jobSearchInfo) {
        sanitizedUpdates.jobSearchInfo = {
          ...(taskData.jobSearchInfo || {}),
          ...(updates.jobSearchInfo || {}),
        };
      }

      batch.update(taskRef, removeUndefinedDeep(sanitizedUpdates));
      updatedCount++;
    }

    if (updatedCount > 0) {
      await batch.commit();
    }
    return updatedCount;
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `tasks(linkedToSeeker:${jobSeekerId})`);
    return 0;
  }
}

/**
 * Direction A: Sync from foreign_job_seekers to linked active tasks.
 * Called when a Job Seeker is registered or updated.
 */
export async function syncJobSeekerToTasks(
  jobSeekerId: string,
  seekerData?: Record<string, any>
): Promise<{ updatedTaskCount: number }> {
  if (!jobSeekerId) return { updatedTaskCount: 0 };

  const lockKey = `seeker:${jobSeekerId}`;
  if (activeSyncLocks.has(lockKey)) {
    return { updatedTaskCount: 0 };
  }

  activeSyncLocks.add(lockKey);
  try {
    let fullSeekerData = seekerData;
    if (!fullSeekerData) {
      const sDoc = await getDoc(doc(db, 'foreign_job_seekers', jobSeekerId));
      if (!sDoc.exists()) return { updatedTaskCount: 0 };
      fullSeekerData = { id: sDoc.id, ...sDoc.data() };
    }

    const taskUpdates = getSharedJobSeekerTaskFields(fullSeekerData);
    const updatedCount = await updateLinkedActiveTasks(jobSeekerId, taskUpdates);

    // Also sync to customer document if customerId is present
    const customerId = fullSeekerData.customerId;
    if (customerId) {
      try {
        const custRef = doc(db, 'customers', customerId);
        const custSnap = await getDoc(custRef);
        if (custSnap.exists()) {
          const custData = custSnap.data();
          const custUpdates: Record<string, any> = {
            isJobSeeker: true,
            updatedAt: new Date().toISOString(),
          };
          if (fullSeekerData.name) custUpdates.name = applyIfValid(fullSeekerData.name.trim(), custData.name);
          if (fullSeekerData.nameKor) custUpdates.nameKor = applyIfValid(fullSeekerData.nameKor.trim(), custData.nameKor);
          if (fullSeekerData.contact) custUpdates.contact = applyIfValid(fullSeekerData.contact.trim(), custData.contact);
          if (fullSeekerData.registrationNumber) custUpdates.registrationNumber = applyIfValid(fullSeekerData.registrationNumber.trim(), custData.registrationNumber);
          if (fullSeekerData.birthDate) custUpdates.birthDate = applyIfValid(fullSeekerData.birthDate, custData.birthDate);
          if (fullSeekerData.gender) custUpdates.gender = applyIfValid(fullSeekerData.gender, custData.gender);
          if (fullSeekerData.residence) custUpdates.address = applyIfValid(fullSeekerData.residence, custData.address);
          if (fullSeekerData.detailedResidence) custUpdates.detailedAddress = applyIfValid(fullSeekerData.detailedResidence, custData.detailedAddress);
          if (fullSeekerData.visaType) custUpdates.visaType = applyIfValid(fullSeekerData.visaType, custData.visaType);
          if (fullSeekerData.visaExpiryDate) custUpdates.visaExpiryDate = applyIfValid(fullSeekerData.visaExpiryDate, custData.visaExpiryDate);
          if (fullSeekerData.nationality) custUpdates.nationality = applyIfValid(fullSeekerData.nationality, custData.nationality);
          if (fullSeekerData.currentWorkplace) custUpdates.workplace = applyIfValid(fullSeekerData.currentWorkplace, custData.workplace);
          if (fullSeekerData.desiredJob1) custUpdates.job = applyIfValid(fullSeekerData.desiredJob1, custData.job);
          if (fullSeekerData.jobSeekExpiryDate) custUpdates.jobSeekExpiryDate = applyIfValid(fullSeekerData.jobSeekExpiryDate, custData.jobSeekExpiryDate);
          if (fullSeekerData.photoUrl) custUpdates.photoUrl = applyIfValid(fullSeekerData.photoUrl, custData.photoUrl);

          await updateDoc(custRef, custUpdates);
        }
      } catch (custErr) {
        console.warn('Failed to update customer document from job seeker sync:', custErr);
      }
    }

    return { updatedTaskCount: updatedCount };
  } finally {
    activeSyncLocks.delete(lockKey);
  }
}

/**
 * Direction B: Sync from a modified Task to foreign_job_seekers AND to other linked active tasks.
 * Called when a Task is saved or modified in TaskList.
 */
export async function syncTaskToJobSeeker(taskData: {
  id: string;
  jobSeekerId?: string;
  foreignJobSeekerId?: string;
  managementNo?: string;
  customerId?: string;
  [key: string]: any;
}): Promise<{ seekerUpdated: boolean; otherTasksUpdatedCount: number }> {
  const taskId = taskData.id;
  if (!taskId) return { seekerUpdated: false, otherTasksUpdatedCount: 0 };

  const taskLockKey = `task:${taskId}`;
  if (activeSyncLocks.has(taskLockKey)) {
    return { seekerUpdated: false, otherTasksUpdatedCount: 0 };
  }

  activeSyncLocks.add(taskLockKey);

  try {
    let seekerId = taskData.jobSeekerId || taskData.foreignJobSeekerId;

    // If jobSeekerId is not on taskData, search by managementNo or customerId
    if (!seekerId) {
      if (taskData.managementNo) {
        const qM = query(collection(db, 'foreign_job_seekers'), where('managementNo', '==', taskData.managementNo));
        const snapM = await getDocs(qM);
        if (!snapM.empty) {
          seekerId = snapM.docs[0].id;
        }
      }
      if (!seekerId && taskData.customerId) {
        const qC = query(collection(db, 'foreign_job_seekers'), where('customerId', '==', taskData.customerId));
        const snapC = await getDocs(qC);
        if (!snapC.empty) {
          seekerId = snapC.docs[0].id;
        }
      }
      if (!seekerId && taskData.registrationNumber) {
        const qR = query(collection(db, 'foreign_job_seekers'), where('registrationNumber', '==', taskData.registrationNumber.trim()));
        const snapR = await getDocs(qR);
        if (!snapR.empty) {
          seekerId = snapR.docs[0].id;
        }
      }
    }

    if (!seekerId) {
      // Not a job-seeker-linked task, no sync required
      return { seekerUpdated: false, otherTasksUpdatedCount: 0 };
    }

    const seekerLockKey = `seeker:${seekerId}`;
    if (activeSyncLocks.has(seekerLockKey)) {
      return { seekerUpdated: false, otherTasksUpdatedCount: 0 };
    }
    activeSyncLocks.add(seekerLockKey);

    try {
      // 1. Fetch current seeker document to avoid overwriting valid fields with empty values
      const seekerDocRef = doc(db, 'foreign_job_seekers', seekerId);
      const seekerDocSnap = await getDoc(seekerDocRef);

      let existingSeekerData: Record<string, any> = {};
      if (seekerDocSnap.exists()) {
        existingSeekerData = seekerDocSnap.data();
      }

      // 2. Extract shared fields from taskData
      const seekerUpdates = extractCommonFieldsFromTask(taskData, existingSeekerData);

      // Strict check: make sure connection keys are preserved
      if (!seekerUpdates.customerId && taskData.customerId) seekerUpdates.customerId = taskData.customerId;
      if (!seekerUpdates.managementNo && taskData.managementNo) seekerUpdates.managementNo = taskData.managementNo;

      // 3. Update foreign_job_seekers
      if (seekerDocSnap.exists()) {
        await updateDoc(seekerDocRef, seekerUpdates);
      }

      // Also ensure the current task stores jobSeekerId & foreignJobSeekerId & managementNo
      const taskBackLinks: Record<string, any> = {};
      if (!taskData.jobSeekerId) taskBackLinks.jobSeekerId = seekerId;
      if (!taskData.foreignJobSeekerId) taskBackLinks.foreignJobSeekerId = seekerId;
      if (!taskData.managementNo && (existingSeekerData.managementNo || seekerUpdates.managementNo)) {
        taskBackLinks.managementNo = existingSeekerData.managementNo || seekerUpdates.managementNo;
      }
      if (Object.keys(taskBackLinks).length > 0) {
        try {
          await updateDoc(doc(db, 'tasks', taskId), taskBackLinks);
        } catch (linkErr) {
          console.warn('Failed to update task with backlink connection keys:', linkErr);
        }
      }

      // 4. Propagate common fields to OTHER linked active tasks with the same jobSeekerId
      const mergedSeeker = { ...existingSeekerData, ...seekerUpdates, id: seekerId };
      const sharedTaskUpdates = getSharedJobSeekerTaskFields(mergedSeeker);
      const otherTasksUpdatedCount = await updateLinkedActiveTasks(seekerId, sharedTaskUpdates, taskId);

      // 5. Update linked customer document if customerId is present
      const customerId = taskData.customerId || existingSeekerData.customerId;
      if (customerId) {
        try {
          const custRef = doc(db, 'customers', customerId);
          const custSnap = await getDoc(custRef);
          if (custSnap.exists()) {
            const custData = custSnap.data();
            const custUpdates: Record<string, any> = {
              updatedAt: new Date().toISOString(),
            };
            if (taskData.customerName) custUpdates.name = applyIfValid(taskData.customerName.trim(), custData.name);
            if (taskData.customerNameKor) custUpdates.nameKor = applyIfValid(taskData.customerNameKor.trim(), custData.nameKor);
            if (taskData.customerContact) custUpdates.contact = applyIfValid(taskData.customerContact.trim(), custData.contact);
            if (taskData.registrationNumber) custUpdates.registrationNumber = applyIfValid(taskData.registrationNumber.trim(), custData.registrationNumber);
            if (taskData.customerBirthDate) custUpdates.birthDate = applyIfValid(taskData.customerBirthDate, custData.birthDate);
            if (taskData.customerGender) custUpdates.gender = applyIfValid(taskData.customerGender, custData.gender);
            if (taskData.customerAddress) custUpdates.address = applyIfValid(taskData.customerAddress, custData.address);
            if (taskData.customerAddressDetail) custUpdates.detailedAddress = applyIfValid(taskData.customerAddressDetail, custData.detailedAddress);
            if (taskData.visaType) custUpdates.visaType = applyIfValid(taskData.visaType, custData.visaType);
            if (taskData.stayEndDate) custUpdates.visaExpiryDate = applyIfValid(taskData.stayEndDate, custData.visaExpiryDate);
            if (taskData.nationality) custUpdates.nationality = applyIfValid(taskData.nationality, custData.nationality);
            if (taskData.workplace) custUpdates.workplace = applyIfValid(taskData.workplace, custData.workplace);
            if (taskData.job) custUpdates.job = applyIfValid(taskData.job, custData.job);
            const jExp = taskData.jobSeekExpiryDate || taskData.jobSearchInfo?.jobSeekExpiryDate;
            if (jExp) custUpdates.jobSeekExpiryDate = applyIfValid(jExp, custData.jobSeekExpiryDate);
            if (taskData.photoUrl || taskData.customerPhotoUrl) custUpdates.photoUrl = applyIfValid(taskData.photoUrl || taskData.customerPhotoUrl, custData.photoUrl);

            await updateDoc(custRef, custUpdates);
          }
        } catch (cErr) {
          console.warn('Failed to update customer from task sync:', cErr);
        }
      }

      return { seekerUpdated: true, otherTasksUpdatedCount };
    } finally {
      activeSyncLocks.delete(seekerLockKey);
    }
  } finally {
    activeSyncLocks.delete(taskLockKey);
  }
}
