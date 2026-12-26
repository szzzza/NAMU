import { db, handleFirestoreError, OperationType } from '../firebase';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  updateDoc,
  addDoc,
  query,
  where,
  writeBatch,
  serverTimestamp,
} from 'firebase/firestore';
import { Task, JobSearchInfo, TaskStatus, TaskSchedule } from '../types';
import { normalizeName, removeUndefinedDeep } from '../lib/utils';
import { generateSerialNumber } from './jobSeekerRegistrationService';
import {
  getFullStatusConfig,
  getMatchedTaskStatus,
  getMatchedSeekerStatus,
  normalizeTaskStatus,
  DEFAULT_TASK_STATUSES,
  DEFAULT_STATUS_MAPPINGS,
} from './jobSeekerStatusMappingService';
import {
  SHARED_PERSON_FIELDS,
  SharedPersonEntity,
  SharedPersonFieldKey,
  SharedPersonSyncMeta,
  buildSharedPersonSyncPatch,
  diffDocumentUpdates,
  pickShared,
} from '../utils/sharedPersonFields';
import { callEntitySyncApi } from './entitySyncApiClient';
import {
  fetchOwnTasksForCurrentUser,
  getCurrentStaffUid,
  isOwnTaskScope,
} from '../utils/scopedFirestoreQuery';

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
 * Converts JobSearchInfo.desiredJobConditions.holidays object to the
 * comma-separated string format used by ForeignJobSeekerFormFields.
 */
export function formatHolidaysObjToString(holidaysObj?: any): string {
  if (!holidaysObj) return '';
  if (typeof holidaysObj === 'string') return holidaysObj.trim();
  if (typeof holidaysObj !== 'object') return '';

  const parts: string[] = [];
  if (holidaysObj.sunday) parts.push('일요일');
  if (holidaysObj.weeklySaturday) parts.push('매주 토요일');
  if (holidaysObj.biweeklySaturday) parts.push('격주 토요일');
  if (holidaysObj.holiday) {
    parts.push(holidaysObj.holidayType === 'unpaid' ? '공휴일(무급)' : '공휴일(유급)');
  }
  if (typeof holidaysObj.other === 'string' && holidaysObj.other.trim()) {
    parts.push(holidaysObj.other.trim());
  }
  return parts.join(', ');
}

/**
 * Parses ForeignJobSeekerFormFields holidays string into the structured
 * JobSearchInfo.desiredJobConditions.holidays object.
 */
export function parseHolidaysStringToObj(holidaysStr?: any): {
  sunday: boolean;
  weeklySaturday: boolean;
  biweeklySaturday: boolean;
  holiday: boolean;
  holidayType?: 'paid' | 'unpaid';
  other: string;
} {
  if (holidaysStr && typeof holidaysStr === 'object') {
    const hasHoliday = Boolean(holidaysStr.holiday);
    return {
      sunday: Boolean(holidaysStr.sunday),
      weeklySaturday: Boolean(holidaysStr.weeklySaturday),
      biweeklySaturday: Boolean(holidaysStr.biweeklySaturday),
      holiday: hasHoliday,
      ...(hasHoliday ? { holidayType: holidaysStr.holidayType === 'unpaid' ? 'unpaid' : 'paid' } : {}),
      other: typeof holidaysStr.other === 'string' ? holidaysStr.other.trim() : '',
    };
  }

  const raw = typeof holidaysStr === 'string' ? holidaysStr.trim() : '';
  if (!raw) {
    return {
      sunday: false,
      weeklySaturday: false,
      biweeklySaturday: false,
      holiday: false,
      other: '',
    };
  }

  const tokens = raw
    .split(/[,/·\n]+/)
    .map((t) => t.trim())
    .filter(Boolean);

  const sunday = tokens.some((t) => t.includes('일요일'));
  const weeklySaturday = tokens.some((t) => t === '매주 토요일' || t === '매주토요일');
  const biweeklySaturday = tokens.some((t) => t === '격주 토요일' || t === '격주토요일');
  const hasPaidHoliday = tokens.some((t) => t === '공휴일(유급)' || (t.includes('공휴일') && t.includes('유급')));
  const hasUnpaidHoliday = tokens.some((t) => t === '공휴일(무급)' || (t.includes('공휴일') && t.includes('무급')));
  const hasGenericHoliday = tokens.some((t) => t === '공휴일');
  const holiday = hasPaidHoliday || hasUnpaidHoliday || hasGenericHoliday;
  const holidayType: 'paid' | 'unpaid' | undefined = holiday
    ? (hasUnpaidHoliday && !hasPaidHoliday ? 'unpaid' : 'paid')
    : undefined;

  const customTokens = tokens.filter(
    (t) => !t.includes('일요일') && !t.includes('토요일') && !t.includes('공휴일')
  );

  return {
    sunday,
    weeklySaturday,
    biweeklySaturday,
    holiday,
    ...(holidayType ? { holidayType } : {}),
    other: customTokens.join(', '),
  };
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
  const isDirectFormCompile = !existingTaskData;
  const resolvedDesiredJobType = isDirectFormCompile && seekerData.desiredJobType !== undefined
    ? seekerData.desiredJobType
    : (applyIfValid(
        seekerData.desiredJobType ?? seekerJobSearchInfo.desiredJobConditions?.desiredJobType ?? seekerData.desiredJob1,
        existingJobSearchInfo.desiredJobConditions?.desiredJobType
      ) || '');

  const resolvedWorkingHoursStart = isDirectFormCompile && seekerData.workingHoursStart !== undefined
    ? seekerData.workingHoursStart
    : (applyIfValid(
        seekerData.workingHoursStart ?? seekerJobSearchInfo.desiredJobConditions?.workingHoursStart,
        existingJobSearchInfo.desiredJobConditions?.workingHoursStart
      ) || '');

  const resolvedWorkingHoursEnd = isDirectFormCompile && seekerData.workingHoursEnd !== undefined
    ? seekerData.workingHoursEnd
    : (applyIfValid(
        seekerData.workingHoursEnd ?? seekerJobSearchInfo.desiredJobConditions?.workingHoursEnd,
        existingJobSearchInfo.desiredJobConditions?.workingHoursEnd
      ) || '');

  const resolvedHolidays = (() => {
    if (isDirectFormCompile && seekerData.holidays !== undefined) {
      return parseHolidaysStringToObj(seekerData.holidays);
    }
    if (typeof seekerData.holidays === 'string' && seekerData.holidays.trim() !== '') {
      return parseHolidaysStringToObj(seekerData.holidays);
    }
    if (seekerJobSearchInfo.desiredJobConditions?.holidays) {
      return parseHolidaysStringToObj(seekerJobSearchInfo.desiredJobConditions.holidays);
    }
    if (existingJobSearchInfo.desiredJobConditions?.holidays) {
      return parseHolidaysStringToObj(existingJobSearchInfo.desiredJobConditions.holidays);
    }
    return undefined;
  })();

  const desiredJobConditions: Record<string, any> = {
    ...(existingJobSearchInfo.desiredJobConditions || {}),
    ...(seekerJobSearchInfo.desiredJobConditions || {}),
    desiredJobType: resolvedDesiredJobType,
    workingHoursStart: resolvedWorkingHoursStart,
    workingHoursEnd: resolvedWorkingHoursEnd,
    ...(resolvedHolidays !== undefined ? { holidays: resolvedHolidays } : {}),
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
  const klGeneral = isDirectFormCompile && seekerData.koreanEvaluation !== undefined
    ? seekerData.koreanEvaluation
    : applyIfValid(
        seekerData.koreanEvaluation ?? seekerJobSearchInfo.koreanLevel?.general,
        existingJobSearchInfo.koreanLevel?.general
      );
  if (klGeneral) {
    koreanLevel.general = klGeneral;
  }

  const resolvedDelegationDate = isDirectFormCompile && seekerData.delegationDate !== undefined
    ? seekerData.delegationDate
    : (applyIfValid(
        seekerData.delegationDate ?? seekerJobSearchInfo.delegationDate,
        existingJobSearchInfo.delegationDate
      ) || '');

  const resolvedDelegatorName = isDirectFormCompile && seekerData.delegatorName !== undefined
    ? seekerData.delegatorName
    : (applyIfValid(
        seekerData.delegatorName ?? seekerJobSearchInfo.delegatorName,
        existingJobSearchInfo.delegatorName
      ) || '');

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
    prevWorkplaces: (seekerData.prevWorkplaces || existingJobSearchInfo.prevWorkplaces || []).map((pw: any, i: number) => ({
      id: pw.id || `prev-${i + 1}`,
      companyName: pw.companyName || '',
      representative: pw.representative || pw.ceo || '',
      ceo: pw.ceo || pw.representative || '',
      jobRole: pw.jobRole || pw.job || '',
      job: pw.job || pw.jobRole || '',
      contact: pw.contact || pw.phone || '',
      phone: pw.phone || pw.contact || '',
      period: pw.period || (pw.startDate && pw.endDate ? `${pw.startDate} ~ ${pw.endDate}` : '') || '',
      startDate: pw.startDate || '',
      endDate: pw.endDate || '',
      salary: pw.salary || '',
      location: pw.location || pw.address || '',
      address: pw.address || pw.location || '',
      detailedAddress: pw.detailedAddress || pw.detailAddress || '',
      detailAddress: pw.detailAddress || pw.detailedAddress || '',
      reasonForLeaving: pw.reasonForLeaving || ''
    })),
    koreanLevel,
    desiredJobConditions,
    accounts: seekerData.accounts || seekerJobSearchInfo.accounts || existingJobSearchInfo.accounts || [],
    consent: (seekerData.consent !== undefined) ? seekerData.consent : (seekerJobSearchInfo.consent !== undefined ? seekerJobSearchInfo.consent : existingJobSearchInfo.consent),
    delegationDate: resolvedDelegationDate,
    delegatorName: resolvedDelegatorName,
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

  const sharedPersonTaskFields = pickShared('seeker', 'task', seekerData, existingTaskData);
  const sharedTaskUpdates: Partial<Task> = {
    ...sharedPersonTaskFields,
    customerType: 'foreigner',
    targetVisaType: applyIfValid(seekerData.desiredVisaType, existingTaskData?.targetVisaType) || '',
    jobSeekExpiryDate: applyIfValid(seekerData.jobSeekExpiryDate, existingTaskData?.jobSeekExpiryDate) || '',
    workplace: applyIfValid(seekerData.currentWorkplace, existingTaskData?.workplace) || '',
    job: applyIfValid(seekerData.desiredJob1 || seekerData.currentJobDescription, existingTaskData?.job) || '',
    schoolName: applyIfValid(seekerData.schoolName, existingTaskData?.schoolName) || '',
    isJobSeeker: true,
    jobSearchInfo: removeUndefinedDeep(compiledJobSearchInfo) as JobSearchInfo,
  };

  const resolvedAnnualIncome = applyIfValid(seekerData.annualIncome, existingTaskData?.annualIncome);
  if (resolvedAnnualIncome !== undefined) {
    sharedTaskUpdates.annualIncome = resolvedAnnualIncome;
  }
  const resolvedAnnualIncomePrevYear2 = applyIfValid(
    seekerData.annualIncomePrevYear2,
    existingTaskData?.annualIncomePrevYear2
  );
  if (resolvedAnnualIncomePrevYear2 !== undefined) {
    sharedTaskUpdates.annualIncomePrevYear2 = resolvedAnnualIncomePrevYear2;
  }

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

  // Contact schedule fields (연락 관리)
  if (seekerData.lastContactAt !== undefined) {
    sharedTaskUpdates.lastContactAt = seekerData.lastContactAt;
  }
  if (seekerData.nextContactDate !== undefined) {
    sharedTaskUpdates.nextContactDate = seekerData.nextContactDate;
  }
  if (seekerData.isContactRequired !== undefined) {
    sharedTaskUpdates.isContactRequired = seekerData.isContactRequired;
  }
  if (seekerData.isContactCompleted !== undefined) {
    sharedTaskUpdates.isContactCompleted = seekerData.isContactCompleted;
  }

  // Fees, contracts, schedules, and taskContent belong strictly to each independent Task.
  // They must NEVER be synced across tasks or overwritten by foreign_job_seekers records.

  return removeUndefinedDeep(sharedTaskUpdates);
}

/**
 * Extracts common fields from a Task record to update ForeignJobSeeker.
 * Excludes all task-exclusive fields (serialNumber, taskContent, status, fee, etc.).
 */
export function extractCommonFieldsFromTask(
  taskData: Partial<Task> & Record<string, any>,
  existingSeekerData?: Record<string, any> | null,
  options?: { sharedPersonSyncMeta?: SharedPersonSyncMeta }
): Record<string, any> {
  const existingJobSearchInfo = existingSeekerData?.jobSearchInfo || {};
  const taskJobSearchInfo = taskData.jobSearchInfo || {};
  const sharedMeta = options?.sharedPersonSyncMeta ?? (taskData as any)?.sharedPersonSyncMeta;

  const sharedFields = existingSeekerData
    ? buildSharedPersonSyncPatch({
        from: 'task',
        to: 'seeker',
        source: taskData,
        targetExisting: existingSeekerData,
        meta: sharedMeta,
      })
    : pickShared('task', 'seeker', taskData, existingSeekerData);

  const commonUpdates: Record<string, any> = {
    updatedAt: serverTimestamp(),
    ...sharedFields,
  };

  if (taskData.targetVisaType !== undefined) {
    commonUpdates.desiredVisaType = applyIfValid(taskData.targetVisaType, existingSeekerData?.desiredVisaType);
  }
  const jobSeekExp = taskData.jobSeekExpiryDate || taskJobSearchInfo.jobSeekExpiryDate;
  if (jobSeekExp !== undefined) {
    commonUpdates.jobSeekExpiryDate = applyIfValid(jobSeekExp, existingSeekerData?.jobSeekExpiryDate);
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

  // 전년도 / 전전년도 소득 (만원)
  if (taskData.annualIncome !== undefined) {
    commonUpdates.annualIncome = applyIfValid(taskData.annualIncome, existingSeekerData?.annualIncome);
  }
  if (taskData.annualIncomePrevYear2 !== undefined) {
    commonUpdates.annualIncomePrevYear2 = applyIfValid(
      taskData.annualIncomePrevYear2,
      existingSeekerData?.annualIncomePrevYear2
    );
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
    commonUpdates.prevWorkplaces = taskJobSearchInfo.prevWorkplaces.map((pw: any, i: number) => ({
      id: pw.id || `prev-${i + 1}`,
      companyName: pw.companyName || '',
      ceo: pw.ceo || pw.representative || '',
      representative: pw.representative || pw.ceo || '',
      job: pw.job || pw.jobRole || '',
      jobRole: pw.jobRole || pw.job || '',
      contact: pw.contact || pw.phone || '',
      phone: pw.phone || pw.contact || '',
      period: pw.period || (pw.startDate && pw.endDate ? `${pw.startDate} ~ ${pw.endDate}` : '') || '',
      startDate: pw.startDate || '',
      endDate: pw.endDate || '',
      salary: pw.salary || '',
      address: pw.address || pw.location || '',
      location: pw.location || pw.address || '',
      detailAddress: pw.detailAddress || pw.detailedAddress || '',
      detailedAddress: pw.detailedAddress || pw.detailAddress || '',
      reasonForLeaving: pw.reasonForLeaving || ''
    }));
  }

  // 15. 학력
  if (taskJobSearchInfo.educationLevel !== undefined) {
    commonUpdates.educationLevel = applyIfValid(taskJobSearchInfo.educationLevel, existingSeekerData?.educationLevel);
  }
  if (taskData.schoolName !== undefined || taskJobSearchInfo.finalSchoolName !== undefined) {
    commonUpdates.schoolName = applyIfValid(taskData.schoolName || taskJobSearchInfo.finalSchoolName, existingSeekerData?.schoolName);
  }

  // 16. 희망 구직조건 (희망직종, 근무시간, 휴일, 희망지역, 급여, 교대근무 등)
  if (taskJobSearchInfo.desiredJobConditions) {
    const dc = taskJobSearchInfo.desiredJobConditions;
    if (dc.desiredJobType !== undefined) {
      commonUpdates.desiredJobType = dc.desiredJobType;
      if (dc.desiredJobType && !existingSeekerData?.desiredJob1) {
        commonUpdates.desiredJob1 = dc.desiredJobType;
      }
    }
    if (dc.workingHoursStart !== undefined) commonUpdates.workingHoursStart = dc.workingHoursStart;
    if (dc.workingHoursEnd !== undefined) commonUpdates.workingHoursEnd = dc.workingHoursEnd;
    if (dc.holidays !== undefined) {
      const formattedHolidays = formatHolidaysObjToString(dc.holidays);
      if (formattedHolidays || existingSeekerData?.holidays !== undefined) {
        commonUpdates.holidays = formattedHolidays;
      }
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
  if (taskJobSearchInfo.accounts !== undefined) {
    commonUpdates.accounts = taskJobSearchInfo.accounts;
  }
  if (taskJobSearchInfo.consent !== undefined) {
    commonUpdates.consent = taskJobSearchInfo.consent;
  }
  if (taskJobSearchInfo.delegationDate !== undefined) {
    commonUpdates.delegationDate = taskJobSearchInfo.delegationDate;
  }
  if (taskJobSearchInfo.delegatorName !== undefined) {
    commonUpdates.delegatorName = taskJobSearchInfo.delegatorName;
  }

  // Major schedules (주요 일정)
  if (taskData.schedules !== undefined) {
    commonUpdates.schedules = taskData.schedules;
  }

  // Contact schedule fields (연락 관리)
  if (taskData.lastContactAt !== undefined) {
    commonUpdates.lastContactAt = taskData.lastContactAt;
  }
  if (taskData.nextContactDate !== undefined) {
    commonUpdates.nextContactDate = taskData.nextContactDate;
  }
  if (taskData.isContactRequired !== undefined) {
    commonUpdates.isContactRequired = taskData.isContactRequired;
  }
  if (taskData.isContactCompleted !== undefined) {
    commonUpdates.isContactCompleted = taskData.isContactCompleted;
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

  // Note: Fees, payments, and balances belong strictly to each task and are NOT copied to foreign_job_seekers.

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
 * Finds all tasks linked to a job seeker across all available linkages:
 * 1. seeker.taskId
 * 2. task.jobSeekerId === seeker.id
 * 3. task.foreignJobSeekerId === seeker.id
 * 4. task.managementNo === seeker.managementNo
 * 5. task.serialNumber === seeker.taskSerialNumber
 * 6. task.customerId === seeker.customerId
 * 7. task.registrationNumber === seeker.registrationNumber
 */
export async function findLinkedTasksForSeeker(seekerData: {
  id?: string;
  taskId?: string;
  taskSerialNumber?: string;
  managementNo?: string;
  customerId?: string;
  registrationNumber?: string;
  name?: string;
  nameKor?: string;
  [key: string]: any;
}): Promise<Array<{ id: string; data: Task }>> {
  const tasksMap = new Map<string, Task>();
  const seekerId = seekerData.id;

  if (isOwnTaskScope()) {
    const ownTasks = await fetchOwnTasksForCurrentUser();
    const tId = (seekerData.taskId || '').trim();
    const mgmt = (seekerData.managementNo || '').trim();
    const serial = (seekerData.taskSerialNumber || '').trim();
    const custId = (seekerData.customerId || '').trim();
    const regNo = (seekerData.registrationNumber || '').trim();
    const name = (seekerData.name || '').trim();
    const nameKor = (seekerData.nameKor || '').trim();
    const contact = (seekerData.contact || '').trim();

    for (const { id, data } of ownTasks) {
      if (
        (tId && id === tId) ||
        (seekerId && ((data as any).jobSeekerId === seekerId || (data as any).foreignJobSeekerId === seekerId)) ||
        (mgmt && String((data as any).managementNo || '').trim() === mgmt) ||
        (serial && String(data.serialNumber || '').trim() === serial) ||
        (custId && String(data.customerId || '').trim() === custId) ||
        (regNo && String(data.registrationNumber || '').trim() === regNo)
      ) {
        tasksMap.set(id, data);
      }
    }

    if (tasksMap.size === 0) {
      for (const { id, data } of ownTasks) {
        if (
          (name && String(data.customerName || '').trim() === name) ||
          (nameKor && String((data as any).customerNameKor || '').trim() === nameKor) ||
          (contact && String(data.customerContact || '').trim() === contact)
        ) {
          tasksMap.set(id, data);
        }
      }
    }

    return Array.from(tasksMap.entries()).map(([id, data]) => ({ id, data }));
  }

  // 1. Direct taskId if present
  if (seekerData.taskId) {
    try {
      const tDoc = await getDoc(doc(db, 'tasks', seekerData.taskId));
      if (tDoc.exists()) {
        tasksMap.set(tDoc.id, { id: tDoc.id, ...tDoc.data() } as Task);
      }
    } catch (e) {
      console.warn('Error fetching task by seeker.taskId:', e);
    }
  }

  // 2. Query by jobSeekerId
  if (seekerId) {
    try {
      const q1 = query(collection(db, 'tasks'), where('jobSeekerId', '==', seekerId));
      const snap1 = await getDocs(q1);
      snap1.forEach((d) => tasksMap.set(d.id, { id: d.id, ...d.data() } as Task));
    } catch (e) {
      console.warn('Error fetching task by jobSeekerId:', e);
    }

    // 3. Query by legacy foreignJobSeekerId
    try {
      const q2 = query(collection(db, 'tasks'), where('foreignJobSeekerId', '==', seekerId));
      const snap2 = await getDocs(q2);
      snap2.forEach((d) => tasksMap.set(d.id, { id: d.id, ...d.data() } as Task));
    } catch (e) {
      console.warn('Error fetching task by foreignJobSeekerId:', e);
    }
  }

  // 4. Query by managementNo (crucial! e.g., 260719-101)
  if (seekerData.managementNo && seekerData.managementNo.trim()) {
    try {
      const qM = query(collection(db, 'tasks'), where('managementNo', '==', seekerData.managementNo.trim()));
      const snapM = await getDocs(qM);
      snapM.forEach((d) => tasksMap.set(d.id, { id: d.id, ...d.data() } as Task));
    } catch (e) {
      console.warn('Error fetching task by managementNo:', e);
    }
  }

  // 5. Query by taskSerialNumber if present
  if (seekerData.taskSerialNumber && seekerData.taskSerialNumber.trim()) {
    try {
      const qS = query(collection(db, 'tasks'), where('serialNumber', '==', seekerData.taskSerialNumber.trim()));
      const snapS = await getDocs(qS);
      snapS.forEach((d) => tasksMap.set(d.id, { id: d.id, ...d.data() } as Task));
    } catch (e) {
      console.warn('Error fetching task by serialNumber:', e);
    }
  }

  // 6. Query by customerId if present
  if (seekerData.customerId && seekerData.customerId.trim()) {
    try {
      const qC = query(collection(db, 'tasks'), where('customerId', '==', seekerData.customerId.trim()));
      const snapC = await getDocs(qC);
      snapC.forEach((d) => tasksMap.set(d.id, { id: d.id, ...d.data() } as Task));
    } catch (e) {
      console.warn('Error fetching task by customerId:', e);
    }
  }

  // 7. Query by registrationNumber if present
  if (seekerData.registrationNumber && seekerData.registrationNumber.trim()) {
    try {
      const qR = query(collection(db, 'tasks'), where('registrationNumber', '==', seekerData.registrationNumber.trim()));
      const snapR = await getDocs(qR);
      snapR.forEach((d) => tasksMap.set(d.id, { id: d.id, ...d.data() } as Task));
    } catch (e) {
      console.warn('Error fetching task by registrationNumber:', e);
    }
  }

  // 8. Fallback query by customerName / customerNameKor if still empty
  if (tasksMap.size === 0) {
    if (seekerData.name && seekerData.name.trim()) {
      try {
        const qN = query(collection(db, 'tasks'), where('customerName', '==', seekerData.name.trim()));
        const snapN = await getDocs(qN);
        snapN.forEach((d) => tasksMap.set(d.id, { id: d.id, ...d.data() } as Task));
      } catch (e) {
        console.warn('Error fetching task by customerName:', e);
      }
    }
    if (seekerData.nameKor && seekerData.nameKor.trim()) {
      try {
        const qNK = query(collection(db, 'tasks'), where('customerNameKor', '==', seekerData.nameKor.trim()));
        const snapNK = await getDocs(qNK);
        snapNK.forEach((d) => tasksMap.set(d.id, { id: d.id, ...d.data() } as Task));
      } catch (e) {
        console.warn('Error fetching task by customerNameKor:', e);
      }
    }
    if (seekerData.contact && seekerData.contact.trim()) {
      try {
        const qCt = query(collection(db, 'tasks'), where('customerContact', '==', seekerData.contact.trim()));
        const snapCt = await getDocs(qCt);
        snapCt.forEach((d) => tasksMap.set(d.id, { id: d.id, ...d.data() } as Task));
      } catch (e) {
        console.warn('Error fetching task by customerContact:', e);
      }
    }
  }

  return Array.from(tasksMap.entries()).map(([id, data]) => ({ id, data }));
}

/**
 * Synchronizes a job seeker's status to all linked tasks according to the configured mapping rules.
 * For example:
 * Seeker status '진행' or '면접' -> Task status 'contract' ('계약')
 * Seeker status '등록' or '보류' -> Task status 'consultation' ('상담')
 * Seeker status '서류' -> Task status 'preparation' ('서류준비')
 * Seeker status '완료(자사)' or '완료(타사)' -> Task status 'completion' ('완료')
 */
export async function syncJobSeekerStatusToTasks(
  seekerData: {
    id: string;
    status?: string;
    managementNo?: string;
    customerId?: string;
    taskId?: string;
    taskSerialNumber?: string;
    name?: string;
    nameKor?: string;
    registrationNumber?: string;
    [key: string]: any;
  },
  newStatus?: string
): Promise<{
  updatedCount: number;
  targetTaskStatus: TaskStatus | null;
  targetTaskLabel: string | null;
  linkedTasksCount: number;
}> {
  const targetSeekerStatus = newStatus || seekerData.status;
  if (!targetSeekerStatus) {
    return { updatedCount: 0, targetTaskStatus: null, targetTaskLabel: null, linkedTasksCount: 0 };
  }

  if (isOwnTaskScope()) {
    try {
      const apiRes = await callEntitySyncApi<{
        ok: boolean;
        updatedCount: number;
        targetTaskStatus: TaskStatus | null;
        targetTaskLabel: string | null;
        linkedTasksCount: number;
      }>('SYNC_JOB_SEEKER_STATUS', {
        seekerData,
        newStatus: targetSeekerStatus,
      });
      if ((Number(apiRes.linkedTasksCount) || 0) > 0) {
        return {
          updatedCount: Number(apiRes.updatedCount) || 0,
          targetTaskStatus: apiRes.targetTaskStatus || null,
          targetTaskLabel: apiRes.targetTaskLabel || null,
          linkedTasksCount: Number(apiRes.linkedTasksCount) || 0,
        };
      }
    } catch (apiErr) {
      console.warn('syncJobSeekerStatusToTasks: server sync failed, falling back to own tasks:', apiErr);
    }
  }

  const config = await getFullStatusConfig();
  const linkedTasks = await findLinkedTasksForSeeker(seekerData);

  if (linkedTasks.length === 0) {
    // If no linked tasks found, but we have a valid seeker record, auto-create a linked task
    const matchedTaskStatus = getMatchedTaskStatus(
      targetSeekerStatus,
      config.mappings,
      config.taskStatuses
    ) || 'consultation';

    const matchedStatusItem = config.taskStatuses.find(
      (s) => normalizeTaskStatus(s.key || s.id || s.label) === matchedTaskStatus
    );
    const resolvedTaskLabel = matchedStatusItem?.label || matchedTaskStatus;

    if (seekerData.id) {
      try {
        const serialNumber = await generateSerialNumber('출입국(VISA)');
        const todayStr = new Date().toISOString().split('T')[0];
        const newTask = {
          serialNumber,
          customerId: seekerData.customerId || '',
          customerName: (seekerData.name || '').trim(),
          customerNameKor: (seekerData.nameKor || '').trim(),
          customerContact: seekerData.contact || '',
          customerBirthDate: seekerData.birthDate || '',
          customerGender: seekerData.gender === 'female' ? 'female' : 'male',
          customerAddress: seekerData.residence || '',
          customerAddressDetail: seekerData.detailedResidence || '',
          customerType: 'foreigner',
          registrationNumber: seekerData.registrationNumber || '',
          visaType: seekerData.visaType || '',
          targetVisaType: seekerData.desiredVisaType || '',
          nationality: seekerData.nationality || '',
          job: seekerData.desiredJob1 || '',
          workplace: seekerData.currentWorkplace || '',
          ...(seekerData.annualIncome ? { annualIncome: String(seekerData.annualIncome).trim() } : {}),
          ...(seekerData.annualIncomePrevYear2
            ? { annualIncomePrevYear2: String(seekerData.annualIncomePrevYear2).trim() }
            : {}),
          isJobSeeker: true,
          jobSeekerId: seekerData.id,
          foreignJobSeekerId: seekerData.id,
          managementNo: seekerData.managementNo || '',
          type: '출입국(VISA)',
          taskContent: '근무처 추가·변경',
          status: matchedTaskStatus,
          contractDate: todayStr,
          receptionDate: todayStr,
          totalFee: seekerData.totalFee || 0,
          downPayment: seekerData.downPayment || 0,
          downPaymentDate: seekerData.downPaymentDate || '',
          isDownPaymentPaid: !!seekerData.downPaymentDate,
          balance: seekerData.balance || 0,
          balanceDate: seekerData.balanceDate || '',
          isBalancePaid: !!seekerData.balanceDate,
          assignedStaffId: isOwnTaskScope()
            ? (getCurrentStaffUid() || seekerData.assignedStaffId || '')
            : (seekerData.assignedStaffId || getCurrentStaffUid() || ''),
          assignedStaffName: seekerData.assignedStaffName || '',
          description: [`- 구직 연계 업무 자동 생성 (${todayStr})`, `- 성명: ${seekerData.name || ''}`],
          schedules: seekerData.schedules || [],
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
          isDeleted: false,
        };

        const docRef = await addDoc(collection(db, 'tasks'), removeUndefinedDeep(newTask));
        await updateDoc(doc(db, 'foreign_job_seekers', seekerData.id), {
          taskId: docRef.id,
          taskSerialNumber: serialNumber,
          status: targetSeekerStatus,
          updatedAt: new Date().toISOString(),
        });

        return {
          updatedCount: 1,
          targetTaskStatus: matchedTaskStatus,
          targetTaskLabel: resolvedTaskLabel,
          linkedTasksCount: 1,
        };
      } catch (err) {
        console.error('Failed to auto-create linked task for seeker:', err);
      }
    }

    return { updatedCount: 0, targetTaskStatus: null, targetTaskLabel: null, linkedTasksCount: 0 };
  }

  let updatedCount = 0;
  let resolvedTaskStatus: TaskStatus | null = null;
  let resolvedTaskLabel: string | null = null;

  for (const { id: taskId, data: taskData } of linkedTasks) {
    if (taskData.isDeleted) continue;

    const matchedTaskStatus = getMatchedTaskStatus(
      targetSeekerStatus,
      config.mappings,
      config.taskStatuses,
      taskData.status
    );

    const currentNormalized = normalizeTaskStatus(taskData.status);

    // 관리자 매핑 설정에 해당 구직자 유형의 매칭 규칙이 없으면 업무 상태를 임의로 변경하지 않음
    if (!matchedTaskStatus) {
      continue;
    }
    const targetStatus = matchedTaskStatus;
    resolvedTaskStatus = targetStatus;

    // Find human-readable label
    const matchedStatusItem = config.taskStatuses.find(
      (s) => normalizeTaskStatus(s.key || s.id || s.label) === targetStatus
    );
    resolvedTaskLabel = matchedStatusItem?.label || targetStatus;

    const statusNeedsUpdate = currentNormalized !== targetStatus;

    const updates: Record<string, any> = {
      updatedAt: new Date().toISOString(),
    };

    // Ensure connection keys are synced on the task
    if (seekerData.id && (!taskData.jobSeekerId || !taskData.foreignJobSeekerId)) {
      updates.jobSeekerId = seekerData.id;
      updates.foreignJobSeekerId = seekerData.id;
    }
    if (seekerData.managementNo && !taskData.managementNo) {
      updates.managementNo = seekerData.managementNo;
    }
    if (seekerData.customerId && !taskData.customerId) {
      updates.customerId = seekerData.customerId;
    }
    if (!taskData.isJobSeeker) {
      updates.isJobSeeker = true;
    }

    if (statusNeedsUpdate) {
      updates.status = targetStatus;

      // When moving to 'contract' (Active), ensure contractDate is set so it counts properly in revenue and stats
      if (targetStatus === 'contract' && !taskData.contractDate) {
        updates.contractDate = new Date().toISOString().split('T')[0];
      }
      // When moving to 'completion', set completedAt
      if (targetStatus === 'completion' && !taskData.completedAt) {
        updates.completedAt = new Date().toISOString().split('T')[0];
      }
      // When moving away from 'completion', reset completedAt
      if (targetStatus !== 'completion' && taskData.completedAt) {
        updates.completedAt = '';
      }
    }

    // Only update if there are meaningful field changes (more than just updatedAt)
    const hasMeaningfulChanges = Object.keys(updates).some((k) => k !== 'updatedAt');
    if (hasMeaningfulChanges) {
      try {
        await updateDoc(doc(db, 'tasks', taskId), updates);
        updatedCount++;
      } catch (err) {
        console.error(`Failed to update linked task ${taskId} status:`, err);
      }
    }
  }

  // Also ensure seeker document has taskId linked if missing
  if (seekerData.id && linkedTasks.length > 0) {
    const primaryTask = linkedTasks[0];
    const seekerDocUpdates: Record<string, any> = {};
    if (!seekerData.taskId && primaryTask.id) {
      seekerDocUpdates.taskId = primaryTask.id;
    }
    if (!seekerData.taskSerialNumber && primaryTask.data.serialNumber) {
      seekerDocUpdates.taskSerialNumber = primaryTask.data.serialNumber;
    }
    if (targetSeekerStatus && seekerData.status !== targetSeekerStatus) {
      seekerDocUpdates.status = targetSeekerStatus;
      seekerDocUpdates.updatedAt = new Date().toISOString();
    }
    if (Object.keys(seekerDocUpdates).length > 0) {
      try {
        await updateDoc(doc(db, 'foreign_job_seekers', seekerData.id), seekerDocUpdates);
      } catch (e) {
        console.warn('Failed to backlink task to seeker doc:', e);
      }
    }
  }

  return {
    updatedCount,
    targetTaskStatus: resolvedTaskStatus,
    targetTaskLabel: resolvedTaskLabel,
    linkedTasksCount: linkedTasks.length,
  };
}

/**
 * Updates all active (non-completed) tasks linked to a given jobSeekerId or seekerData.
 */
export async function updateLinkedActiveTasks(
  jobSeekerId: string,
  updates: Partial<Task>,
  excludeTaskId?: string,
  seekerData?: Record<string, any>,
  options?: {
    sharedPersonSyncMeta?: SharedPersonSyncMeta;
    excludeSharedKeys?: SharedPersonFieldKey[];
    sharedSource?: { from: SharedPersonEntity; source: any };
  }
): Promise<number> {
  if (!jobSeekerId) return 0;

  if (isOwnTaskScope()) {
    try {
      const apiRes = await callEntitySyncApi<{ ok: boolean; updatedCount: number }>(
        'SYNC_JOB_SEEKER_TO_TASKS',
        {
          mode: 'linkedActiveOnly',
          seekerId: jobSeekerId,
          updates,
          excludeTaskId,
          seekerData,
          sharedPersonSyncMeta: options?.sharedPersonSyncMeta,
          excludeSharedKeys: options?.excludeSharedKeys,
          sharedSource: options?.sharedSource,
        }
      );
      return Number(apiRes.updatedCount) || 0;
    } catch (apiErr) {
      console.warn('updateLinkedActiveTasks: server sync failed:', apiErr);
      return 0;
    }
  }

  try {
    const tasksToUpdate = new Map<string, any>();

    const managementNo = (updates.managementNo || seekerData?.managementNo || '').trim();
    const customerId = (updates.customerId || seekerData?.customerId || '').trim();
    const directTaskId = seekerData?.taskId || (updates as any)?.taskId || '';
    const taskSerial = (seekerData?.taskSerialNumber || (updates as any)?.taskSerialNumber || '').trim();

    // Run primary task lookups in parallel instead of 6 sequential round-trips
    const lookupTasks: Promise<void>[] = [
      getDocs(query(collection(db, 'tasks'), where('jobSeekerId', '==', jobSeekerId))).then((snap) => {
        snap.forEach((d) => {
          if (d.id !== excludeTaskId) tasksToUpdate.set(d.id, d.data());
        });
      }),
      getDocs(query(collection(db, 'tasks'), where('foreignJobSeekerId', '==', jobSeekerId))).then((snap) => {
        snap.forEach((d) => {
          if (d.id !== excludeTaskId) tasksToUpdate.set(d.id, d.data());
        });
      }),
    ];

    if (managementNo) {
      lookupTasks.push(
        getDocs(query(collection(db, 'tasks'), where('managementNo', '==', managementNo)))
          .then((snap) => {
            snap.forEach((d) => {
              if (d.id !== excludeTaskId) tasksToUpdate.set(d.id, d.data());
            });
          })
          .catch((e) => console.warn('Error fetching tasks by managementNo in updateLinkedActiveTasks:', e))
      );
    }
    if (customerId) {
      lookupTasks.push(
        getDocs(query(collection(db, 'tasks'), where('customerId', '==', customerId)))
          .then((snap) => {
            snap.forEach((d) => {
              if (d.id !== excludeTaskId) tasksToUpdate.set(d.id, d.data());
            });
          })
          .catch((e) => console.warn('Error fetching tasks by customerId in updateLinkedActiveTasks:', e))
      );
    }
    if (directTaskId && directTaskId !== excludeTaskId) {
      lookupTasks.push(
        getDoc(doc(db, 'tasks', directTaskId))
          .then((tDoc) => {
            if (tDoc.exists()) tasksToUpdate.set(tDoc.id, tDoc.data());
          })
          .catch((e) => console.warn('Error fetching direct taskId in updateLinkedActiveTasks:', e))
      );
    }
    if (taskSerial) {
      lookupTasks.push(
        getDocs(query(collection(db, 'tasks'), where('serialNumber', '==', taskSerial)))
          .then((snap) => {
            snap.forEach((d) => {
              if (d.id !== excludeTaskId) tasksToUpdate.set(d.id, d.data());
            });
          })
          .catch((e) => console.warn('Error fetching tasks by serialNumber in updateLinkedActiveTasks:', e))
      );
    }

    await Promise.all(lookupTasks);

    // 7. Fallback lookup by customerName if still not found
    if (tasksToUpdate.size === 0 && seekerData?.name) {
      try {
        const qN = query(collection(db, 'tasks'), where('customerName', '==', seekerData.name.trim()));
        const snapN = await getDocs(qN);
        snapN.forEach((d) => {
          if (d.id !== excludeTaskId) {
            tasksToUpdate.set(d.id, d.data());
          }
        });
      } catch (e) {
        console.warn('Error fetching tasks by name in updateLinkedActiveTasks:', e);
      }
    }

    if (tasksToUpdate.size === 0) return 0;

    const sharedTaskKeySet = new Set<string>(SHARED_PERSON_FIELDS.map((f) => f.task));
    const nonSharedUpdates: Record<string, any> = {};
    for (const [k, v] of Object.entries(updates || {})) {
      if (!sharedTaskKeySet.has(k) && k !== 'sharedPersonSyncMeta') {
        nonSharedUpdates[k] = v;
      }
    }

    const effectiveSharedMeta: SharedPersonSyncMeta = options?.sharedPersonSyncMeta
      ? { ...options.sharedPersonSyncMeta, mode: 'propagate-changed-only' }
      : { mode: 'fill-empty-only', changedKeys: [] };
    const sharedFrom: SharedPersonEntity = options?.sharedSource?.from ?? (seekerData ? 'seeker' : 'task');
    const sharedSourceObj = options?.sharedSource?.source ?? (seekerData || updates);

    let updatedCount = 0;
    const batch = writeBatch(db);
    const nowIso = new Date().toISOString();

    for (const [taskId, taskData] of tasksToUpdate.entries()) {
      // Safety rule 2: Skip deleted or completed tasks to preserve history!
      if (taskData?.isDeleted || isTaskCompleted(taskData?.status)) {
        continue;
      }

      const taskRef = doc(db, 'tasks', taskId);
      const sharedPatch = buildSharedPersonSyncPatch({
        from: sharedFrom,
        to: 'task',
        source: sharedSourceObj,
        targetExisting: taskData,
        meta: effectiveSharedMeta,
        excludeKeys: options?.excludeSharedKeys,
      });

      const candidateUpdates: Record<string, any> = {
        ...nonSharedUpdates,
        ...sharedPatch,
      };

      // Ensure connection keys are intact
      candidateUpdates.jobSeekerId = jobSeekerId;
      candidateUpdates.foreignJobSeekerId = jobSeekerId;
      if (updates.managementNo || taskData.managementNo || managementNo) {
        candidateUpdates.managementNo = updates.managementNo || taskData.managementNo || managementNo;
      }
      if (updates.customerId || taskData.customerId || customerId) {
        candidateUpdates.customerId = updates.customerId || taskData.customerId || customerId;
      }

      // Merge nested jobSearchInfo safely
      if (updates.jobSearchInfo || taskData.jobSearchInfo) {
        candidateUpdates.jobSearchInfo = {
          ...(taskData.jobSearchInfo || {}),
          ...(updates.jobSearchInfo || {}),
        };
      }

      const cleanCandidate = removeUndefinedDeep(candidateUpdates);
      const diff = diffDocumentUpdates(taskData, cleanCandidate);
      if (Object.keys(diff).length === 0) {
        continue;
      }

      batch.update(taskRef, { ...diff, updatedAt: nowIso });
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

    const sharedMeta = fullSeekerData.sharedPersonSyncMeta as SharedPersonSyncMeta | undefined;
    const taskUpdates = getSharedJobSeekerTaskFields(fullSeekerData);
    const updatedCount = await updateLinkedActiveTasks(
      jobSeekerId,
      taskUpdates,
      undefined,
      fullSeekerData,
      {
        sharedPersonSyncMeta: sharedMeta,
        sharedSource: { from: 'seeker', source: fullSeekerData },
      }
    );

    // Synchronize status to linked tasks according to mapping rules
    if (fullSeekerData.status) {
      try {
        await syncJobSeekerStatusToTasks({ ...fullSeekerData, id: fullSeekerData.id || jobSeekerId }, fullSeekerData.status);
      } catch (stErr) {
        console.warn('Failed to sync job seeker status to tasks:', stErr);
      }
    }

    // Also sync to customer document if customerId is present
    const customerId = fullSeekerData.customerId;
    if (customerId) {
      try {
        const custRef = doc(db, 'customers', customerId);
        const custSnap = await getDoc(custRef);
        if (custSnap.exists()) {
          const custData = custSnap.data();
          const custUpdates: Record<string, any> = {
            ...buildSharedPersonSyncPatch({
              from: 'seeker',
              to: 'customer',
              source: fullSeekerData,
              targetExisting: custData,
              meta: sharedMeta,
            }),
            isJobSeeker: true,
          };
          if (fullSeekerData.currentWorkplace) custUpdates.workplace = applyIfValid(fullSeekerData.currentWorkplace, custData.workplace);
          if (fullSeekerData.desiredJob1) custUpdates.job = applyIfValid(fullSeekerData.desiredJob1, custData.job);
          if (fullSeekerData.jobSeekExpiryDate) custUpdates.jobSeekExpiryDate = applyIfValid(fullSeekerData.jobSeekExpiryDate, custData.jobSeekExpiryDate);
          if (fullSeekerData.photoUrl) custUpdates.photoUrl = applyIfValid(fullSeekerData.photoUrl, custData.photoUrl);

          const custDiff = diffDocumentUpdates(custData, removeUndefinedDeep(custUpdates));
          if (Object.keys(custDiff).length > 0) {
            await updateDoc(custRef, {
              ...custDiff,
              updatedAt: new Date().toISOString(),
            });
          }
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
export async function syncTaskToJobSeeker(
  taskData: {
    id: string;
    jobSeekerId?: string;
    foreignJobSeekerId?: string;
    managementNo?: string;
    customerId?: string;
    [key: string]: any;
  },
  options?: {
    skipCustomerSync?: boolean;
    skipOtherTasksSync?: boolean;
  }
): Promise<{ seekerUpdated: boolean; otherTasksUpdatedCount: number }> {
  const taskId = taskData.id;
  if (!taskId) return { seekerUpdated: false, otherTasksUpdatedCount: 0 };

  const taskLockKey = `task:${taskId}`;
  if (activeSyncLocks.has(taskLockKey)) {
    return { seekerUpdated: false, otherTasksUpdatedCount: 0 };
  }

  activeSyncLocks.add(taskLockKey);

  try {
    let seekerId = taskData.jobSeekerId || taskData.foreignJobSeekerId;
    let prefetchedSeekerData: Record<string, any> | null = null;

    // If jobSeekerId is not on taskData, run lookup queries in parallel preserving priority order
    if (!seekerId) {
      const lookupChecks: Array<Promise<{ id: string; data: Record<string, any> } | null>> = [
        taskData.managementNo
          ? getDocs(query(collection(db, 'foreign_job_seekers'), where('managementNo', '==', taskData.managementNo)))
              .then((s) => (!s.empty ? { id: s.docs[0].id, data: s.docs[0].data() } : null))
              .catch(() => null)
          : Promise.resolve(null),
        taskData.customerId
          ? getDocs(query(collection(db, 'foreign_job_seekers'), where('customerId', '==', taskData.customerId)))
              .then((s) => (!s.empty ? { id: s.docs[0].id, data: s.docs[0].data() } : null))
              .catch(() => null)
          : Promise.resolve(null),
        taskData.registrationNumber
          ? getDocs(query(collection(db, 'foreign_job_seekers'), where('registrationNumber', '==', taskData.registrationNumber.trim())))
              .then((s) => (!s.empty ? { id: s.docs[0].id, data: s.docs[0].data() } : null))
              .catch(() => null)
          : Promise.resolve(null),
        taskData.serialNumber
          ? getDocs(query(collection(db, 'foreign_job_seekers'), where('taskSerialNumber', '==', taskData.serialNumber.trim())))
              .then((s) => (!s.empty ? { id: s.docs[0].id, data: s.docs[0].data() } : null))
              .catch(() => null)
          : Promise.resolve(null),
        getDocs(query(collection(db, 'foreign_job_seekers'), where('taskId', '==', taskId)))
          .then((s) => (!s.empty ? { id: s.docs[0].id, data: s.docs[0].data() } : null))
          .catch(() => null),
      ];
      const lookupResults = await Promise.all(lookupChecks);
      const firstHit = lookupResults.find((hit) => hit !== null);
      if (firstHit) {
        seekerId = firstHit.id;
        prefetchedSeekerData = firstHit.data;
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
      // 1. Reuse prefetched seeker doc or fetch once
      const seekerDocRef = doc(db, 'foreign_job_seekers', seekerId);
      let seekerDocExists = prefetchedSeekerData !== null;
      let existingSeekerData: Record<string, any> = prefetchedSeekerData || {};
      if (!seekerDocExists) {
        const seekerDocSnap = await getDoc(seekerDocRef);
        if (seekerDocSnap.exists()) {
          seekerDocExists = true;
          existingSeekerData = seekerDocSnap.data();
        }
      }

      const sharedMeta = taskData.sharedPersonSyncMeta as SharedPersonSyncMeta | undefined;

      // 2. Extract shared fields from taskData
      const seekerUpdates = extractCommonFieldsFromTask(taskData, existingSeekerData, {
        sharedPersonSyncMeta: sharedMeta,
      });
      if (taskData.explicitNameSync) {
        const explicitName = typeof taskData.customerName === 'string' ? taskData.customerName.trim() : '';
        const explicitNameKor = typeof taskData.customerNameKor === 'string' ? taskData.customerNameKor.trim() : '';
        const canClearNameKor = Boolean(
          taskData.explicitClearNameKor ||
            (sharedMeta?.allowClearing && sharedMeta?.changedKeys?.includes('nameKor'))
        );
        if (explicitName) seekerUpdates.name = explicitName;
        if (explicitNameKor || canClearNameKor) {
          seekerUpdates.nameKor = explicitNameKor;
        }
      }

      // Map task status to job seeker status if task status or explicitSeekerStatus is provided
      if (taskData.skipSeekerStatusSync) {
        // User explicitly chose to keep seeker status unchanged (e.g. deposit date clear -> '아니오')
      } else if (taskData.explicitSeekerStatus && typeof taskData.explicitSeekerStatus === 'string') {
        if (taskData.explicitSeekerStatus !== existingSeekerData?.status) {
          seekerUpdates.status = taskData.explicitSeekerStatus;
        }
      } else if (taskData.status !== undefined) {
        try {
          const config = await getFullStatusConfig();
          const matchedSeekerStatus = getMatchedSeekerStatus(
            taskData.status,
            config.mappings,
            existingSeekerData?.status
          );
          if (matchedSeekerStatus && matchedSeekerStatus !== existingSeekerData?.status) {
            seekerUpdates.status = matchedSeekerStatus;
          }
        } catch (mErr) {
          console.warn('Failed to map task status to seeker status:', mErr);
        }
      }

      // Strict check: make sure connection keys are preserved
      if (!seekerUpdates.customerId && taskData.customerId) seekerUpdates.customerId = taskData.customerId;
      if (!seekerUpdates.managementNo && taskData.managementNo) seekerUpdates.managementNo = taskData.managementNo;

      const isCurrentLinkedTask = 
        (existingSeekerData?.taskId && existingSeekerData.taskId === taskId) ||
        (existingSeekerData?.taskSerialNumber && taskData.serialNumber && existingSeekerData.taskSerialNumber === taskData.serialNumber) ||
        (taskData.jobSeekerId && taskData.jobSeekerId === seekerId) ||
        (taskData.foreignJobSeekerId && taskData.foreignJobSeekerId === seekerId);
      const hasNoLinkedTask = !existingSeekerData?.taskId && !existingSeekerData?.taskSerialNumber;

      if (isCurrentLinkedTask || hasNoLinkedTask) {
        if (!seekerUpdates.taskId) seekerUpdates.taskId = taskId;
        if (!seekerUpdates.taskSerialNumber && taskData.serialNumber) seekerUpdates.taskSerialNumber = taskData.serialNumber;
      } else {
        // Keep existing link intact
        if (existingSeekerData?.taskId) seekerUpdates.taskId = existingSeekerData.taskId;
        if (existingSeekerData?.taskSerialNumber) seekerUpdates.taskSerialNumber = existingSeekerData.taskSerialNumber;
      }

      // 3-5. Run seeker update, task backlink, other active tasks sync, and customer sync in parallel
      let seekerUpdated = false;
      let otherTasksUpdatedCount = 0;
      const cleanSeekerUpdates = removeUndefinedDeep(seekerUpdates);
      const seekerDiff = diffDocumentUpdates(existingSeekerData, cleanSeekerUpdates);
      const parallelWrites: Promise<void>[] = [];

      if (seekerDocExists && Object.keys(seekerDiff).length > 0) {
        parallelWrites.push(
          updateDoc(seekerDocRef, {
            ...seekerDiff,
            updatedAt: serverTimestamp(),
          }).then(() => {
            seekerUpdated = true;
          })
        );
      }

      const taskBackLinks: Record<string, any> = {};
      if (!taskData.jobSeekerId) taskBackLinks.jobSeekerId = seekerId;
      if (!taskData.foreignJobSeekerId) taskBackLinks.foreignJobSeekerId = seekerId;
      if (!taskData.managementNo && (existingSeekerData.managementNo || seekerUpdates.managementNo)) {
        taskBackLinks.managementNo = existingSeekerData.managementNo || seekerUpdates.managementNo;
      }
      if (Object.keys(taskBackLinks).length > 0) {
        parallelWrites.push(
          updateDoc(doc(db, 'tasks', taskId), taskBackLinks).catch((linkErr) => {
            console.warn('Failed to update task with backlink connection keys:', linkErr);
          })
        );
      }

      if (!options?.skipOtherTasksSync) {
        const mergedSeeker = { ...existingSeekerData, ...seekerDiff, id: seekerId };
        const sharedTaskUpdates = getSharedJobSeekerTaskFields(mergedSeeker);
        parallelWrites.push(
          updateLinkedActiveTasks(
            seekerId,
            sharedTaskUpdates,
            taskId,
            mergedSeeker,
            {
              sharedPersonSyncMeta: sharedMeta,
              excludeSharedKeys: taskData.explicitNameSync ? ['name', 'nameKor'] : undefined,
              sharedSource: { from: 'task', source: taskData },
            }
          ).then((cnt) => {
            otherTasksUpdatedCount = cnt;
          })
        );
      }

      const customerId = taskData.customerId || existingSeekerData.customerId;
      if (customerId && !options?.skipCustomerSync) {
        parallelWrites.push(
          (async () => {
            try {
              const custRef = doc(db, 'customers', customerId);
              const custSnap = await getDoc(custRef);
              if (custSnap.exists()) {
                const custData = custSnap.data();
                const custUpdates: Record<string, any> = {
                  ...buildSharedPersonSyncPatch({
                    from: 'task',
                    to: 'customer',
                    source: taskData,
                    targetExisting: custData,
                    meta: sharedMeta,
                  }),
                };
                if (taskData.skipCustomerNameOverwrite) {
                  delete custUpdates.name;
                  delete custUpdates.normalizedName;
                  const existingCustNameKor = typeof custData?.nameKor === 'string' ? custData.nameKor.trim() : '';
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
                if (taskData.workplace) custUpdates.workplace = applyIfValid(taskData.workplace, custData.workplace);
                if (taskData.job) custUpdates.job = applyIfValid(taskData.job, custData.job);
                const jExp = taskData.jobSeekExpiryDate || taskData.jobSearchInfo?.jobSeekExpiryDate;
                if (jExp) custUpdates.jobSeekExpiryDate = applyIfValid(jExp, custData.jobSeekExpiryDate);
                if (taskData.photoUrl || taskData.customerPhotoUrl) custUpdates.photoUrl = applyIfValid(taskData.photoUrl || taskData.customerPhotoUrl, custData.photoUrl);

                const custDiff = diffDocumentUpdates(custData, removeUndefinedDeep(custUpdates));
                if (Object.keys(custDiff).length > 0) {
                  await updateDoc(custRef, {
                    ...custDiff,
                    updatedAt: new Date().toISOString(),
                  });
                }
              }
            } catch (cErr) {
              console.warn('Failed to update customer from task sync:', cErr);
            }
          })()
        );
      }

      await Promise.all(parallelWrites);

      return { seekerUpdated, otherTasksUpdatedCount };
    } finally {
      activeSyncLocks.delete(seekerLockKey);
    }
  } finally {
    activeSyncLocks.delete(taskLockKey);
  }
}

/**
 * 구직자(seeker)와 업무(task)가 직접 연결되어 있는지 확인합니다.
 * 오직 taskId, taskSerialNumber, jobSeekerId, foreignJobSeekerId 4가지 직접 연결 키만 검사합니다.
 * (customerId·관리번호·등록번호만 같은 다른 업무는 절대 매칭하지 않음)
 */
export function isDirectSeekerTaskLink(
  seeker: { id?: string; taskId?: string; taskSerialNumber?: string },
  task: { id?: string; serialNumber?: string; jobSeekerId?: string; foreignJobSeekerId?: string; isDeleted?: boolean }
): boolean {
  if (!seeker || !task || task.isDeleted) return false;
  if (seeker.taskId && task.id && task.id === seeker.taskId) return true;
  if (seeker.taskSerialNumber && task.serialNumber && task.serialNumber === seeker.taskSerialNumber) return true;
  if (seeker.id && task.jobSeekerId && task.jobSeekerId === seeker.id) return true;
  if (seeker.id && task.foreignJobSeekerId && task.foreignJobSeekerId === seeker.id) return true;
  return false;
}

export interface ReconcilePreviewItem {
  taskId: string;
  taskSerialNumber: string;
  taskContent: string;
  seekerId: string;
  seekerName: string;
  seekerStatus: string;
  fromStatus: TaskStatus;
  fromLabel: string;
  toStatus: TaskStatus;
  toLabel: string;
}

export interface ReconcilePreviewResult {
  items: ReconcilePreviewItem[];
  scannedSeekersCount: number;
}

async function computeDirectReconcilePlan(): Promise<ReconcilePreviewResult> {
  const config = await getFullStatusConfig();
  if (!config.mappings || config.mappings.length === 0) {
    return { items: [], scannedSeekersCount: 0 };
  }

  const seekersSnap = await getDocs(collection(db, 'foreign_job_seekers'));
  if (seekersSnap.empty) {
    return { items: [], scannedSeekersCount: 0 };
  }

  const allTasks = isOwnTaskScope()
    ? (await fetchOwnTasksForCurrentUser()).map((r) => r.data)
    : (await getDocs(collection(db, 'tasks'))).docs.map((d) => ({ id: d.id, ...d.data() } as Task));

  const getTaskLabel = (statusKey: TaskStatus): string => {
    const found = config.taskStatuses.find(
      (s) => normalizeTaskStatus(s.key || s.id || s.label) === statusKey
    );
    return found?.label || statusKey;
  };

  const items: ReconcilePreviewItem[] = [];
  const plannedTaskIds = new Set<string>();

  for (const sDoc of seekersSnap.docs) {
    const s = { id: sDoc.id, ...sDoc.data() } as any;
    const sStatus = (s.status || '').trim();
    if (!sStatus) continue;

    // 직접 연결된 업무(taskId, taskSerialNumber, jobSeekerId, foreignJobSeekerId)만 대상
    const directTasks = allTasks.filter((t) => isDirectSeekerTaskLink(s, t));
    for (const linkedTask of directTasks) {
      if (plannedTaskIds.has(linkedTask.id)) continue;

      const expectedTaskStatus = getMatchedTaskStatus(
        sStatus,
        config.mappings,
        config.taskStatuses,
        linkedTask.status
      );
      if (!expectedTaskStatus) continue;

      const currentNorm = normalizeTaskStatus(linkedTask.status);
      if (currentNorm !== expectedTaskStatus) {
        plannedTaskIds.add(linkedTask.id);
        items.push({
          taskId: linkedTask.id,
          taskSerialNumber: linkedTask.serialNumber || '',
          taskContent: linkedTask.taskContent || '',
          seekerId: s.id,
          seekerName: s.name || s.nameKor || linkedTask.customerName || '이름 없음',
          seekerStatus: sStatus,
          fromStatus: currentNorm,
          fromLabel: getTaskLabel(currentNorm),
          toStatus: expectedTaskStatus,
          toLabel: getTaskLabel(expectedTaskStatus),
        });
      }
    }
  }

  return {
    items,
    scannedSeekersCount: seekersSnap.size,
  };
}

/**
 * 일괄 동기화 실행 전 변경될 직접 연결 업무 목록과 건수를 미리 계산합니다 (Firestore 쓰기 없음).
 */
export async function previewReconcileAllJobSeekerTaskStatuses(): Promise<ReconcilePreviewResult> {
  try {
    return await computeDirectReconcilePlan();
  } catch (err) {
    console.warn('[previewReconcileAllJobSeekerTaskStatuses] error:', err);
    throw err;
  }
}

/**
 * 구직자와 직접 연결된 업무(taskId, taskSerialNumber, jobSeekerId, foreignJobSeekerId)만 대상으로
 * 관리자 상태 매칭 설정에 따라 업무 상태를 일괄 동기화합니다.
 * (customerId·관리번호·등록번호만 같은 다른 업무는 절대 건드리지 않습니다.)
 */
export async function reconcileAllJobSeekerTaskStatuses(): Promise<{ reconciledCount: number; createdCount: number }> {
  let reconciledCount = 0;
  try {
    const plan = await computeDirectReconcilePlan();
    if (plan.items.length === 0) {
      return { reconciledCount: 0, createdCount: 0 };
    }

    const nowIso = new Date().toISOString();
    const todayStr = nowIso.split('T')[0];

    for (const item of plan.items) {
      try {
        const taskRef = doc(db, 'tasks', item.taskId);
        const taskSnap = await getDoc(taskRef);
        if (!taskSnap.exists()) continue;
        const taskData = taskSnap.data() as any;
        if (taskData.isDeleted) continue;

        const updates: Record<string, any> = {
          status: item.toStatus,
          updatedAt: nowIso,
        };
        if (item.toStatus === 'contract' && !taskData.contractDate) {
          updates.contractDate = todayStr;
        }
        if (item.toStatus === 'completion' && !taskData.completedAt) {
          updates.completedAt = todayStr;
        }
        if (item.toStatus !== 'completion' && taskData.completedAt) {
          updates.completedAt = '';
        }

        await updateDoc(taskRef, updates);
        reconciledCount++;
      } catch (itemErr) {
        console.warn(`[reconcileAllJobSeekerTaskStatuses] Failed updating task ${item.taskId}:`, itemErr);
      }
    }
  } catch (err) {
    console.warn('[reconcileAllJobSeekerTaskStatuses] error:', err);
  }
  return { reconciledCount, createdCount: 0 };
}

/**
 * Deletes a schedule from the target task AND all linked entities
 * (foreign_job_seekers, other tasks sharing the same job seeker, customer, or managementNo,
 * and any document that contains this schedule ID).
 */
export async function deleteScheduleAndSyncAcrossEntities(
  scheduleId: string,
  taskId?: string
): Promise<{ tasksUpdated: number; seekersUpdated: number }> {
  if (!scheduleId) return { tasksUpdated: 0, seekersUpdated: 0 };

  let tasksUpdated = 0;
  let seekersUpdated = 0;

  try {
    let jobSeekerId = '';
    let managementNo = '';
    let customerId = '';
    let registrationNumber = '';
    let serialNumber = '';

    // 1. If taskId is provided, update the primary task and collect linkage keys
    if (taskId) {
      try {
        const taskRef = doc(db, 'tasks', taskId);
        const taskSnap = await getDoc(taskRef);
        if (taskSnap.exists()) {
          const taskData = taskSnap.data();
          const currentSchedules: TaskSchedule[] = Array.isArray(taskData.schedules) ? taskData.schedules : [];
          const filteredSchedules = currentSchedules.filter((s: any) => s.id !== scheduleId);
          
          await updateDoc(taskRef, {
            schedules: filteredSchedules,
            updatedAt: new Date().toISOString(),
          });
          tasksUpdated++;

          jobSeekerId = taskData.jobSeekerId || taskData.foreignJobSeekerId || '';
          managementNo = taskData.managementNo || '';
          customerId = taskData.customerId || '';
          registrationNumber = taskData.registrationNumber || '';
          serialNumber = taskData.serialNumber || '';
        }
      } catch (tErr) {
        console.warn(`[deleteScheduleSync] Error updating primary task ${taskId}:`, tErr);
      }
    }

    // 2. Identify all foreign_job_seekers to update
    const seekerIdsToUpdate = new Set<string>();
    if (jobSeekerId) seekerIdsToUpdate.add(jobSeekerId);

    // Collect by query matches
    if (taskId) {
      try {
        const qTask = query(collection(db, 'foreign_job_seekers'), where('taskId', '==', taskId));
        const snapTask = await getDocs(qTask);
        snapTask.forEach(d => seekerIdsToUpdate.add(d.id));
      } catch (e) {}
    }
    if (serialNumber) {
      try {
        const qSerial = query(collection(db, 'foreign_job_seekers'), where('taskSerialNumber', '==', serialNumber));
        const snapSerial = await getDocs(qSerial);
        snapSerial.forEach(d => seekerIdsToUpdate.add(d.id));
      } catch (e) {}
    }
    if (managementNo) {
      try {
        const qMgmt = query(collection(db, 'foreign_job_seekers'), where('managementNo', '==', managementNo));
        const snapMgmt = await getDocs(qMgmt);
        snapMgmt.forEach(d => seekerIdsToUpdate.add(d.id));
      } catch (e) {}
    }
    if (customerId) {
      try {
        const qCust = query(collection(db, 'foreign_job_seekers'), where('customerId', '==', customerId));
        const snapCust = await getDocs(qCust);
        snapCust.forEach(d => seekerIdsToUpdate.add(d.id));
      } catch (e) {}
    }
    if (registrationNumber) {
      try {
        const qReg = query(collection(db, 'foreign_job_seekers'), where('registrationNumber', '==', registrationNumber));
        const snapReg = await getDocs(qReg);
        snapReg.forEach(d => seekerIdsToUpdate.add(d.id));
      } catch (e) {}
    }

    // Also scan all foreign_job_seekers for any document whose schedules array contains scheduleId
    try {
      const allSeekersSnap = await getDocs(collection(db, 'foreign_job_seekers'));
      allSeekersSnap.forEach(d => {
        const sData = d.data();
        if (Array.isArray(sData.schedules) && sData.schedules.some((s: any) => s.id === scheduleId)) {
          seekerIdsToUpdate.add(d.id);
        }
      });
    } catch (scanErr) {
      console.warn('[deleteScheduleSync] Error scanning foreign_job_seekers for schedule:', scanErr);
    }

    // Update each identified foreign_job_seeker
    for (const sId of seekerIdsToUpdate) {
      try {
        const sRef = doc(db, 'foreign_job_seekers', sId);
        const sSnap = await getDoc(sRef);
        if (sSnap.exists()) {
          const sData = sSnap.data();
          const curSchedules = Array.isArray(sData.schedules) ? sData.schedules : [];
          const filtered = curSchedules.filter((s: any) => s.id !== scheduleId);
          await updateDoc(sRef, {
            schedules: filtered,
            updatedAt: new Date().toISOString(),
          });
          seekersUpdated++;

          if (!jobSeekerId) jobSeekerId = sId;
          if (!managementNo && sData.managementNo) managementNo = sData.managementNo;
          if (!customerId && sData.customerId) customerId = sData.customerId;
          if (!registrationNumber && sData.registrationNumber) registrationNumber = sData.registrationNumber;
        }
      } catch (sErr) {
        console.warn(`[deleteScheduleSync] Error updating foreign_job_seeker ${sId}:`, sErr);
      }
    }

    // 3. Update all OTHER tasks that have this scheduleId OR are linked
    if (isOwnTaskScope()) {
      try {
        const apiRes = await callEntitySyncApi<{
          ok: boolean;
          tasksUpdated: number;
          seekersUpdated: number;
        }>('SYNC_SCHEDULE_DELETE', { scheduleId, taskId });
        return {
          tasksUpdated: Math.max(tasksUpdated, Number(apiRes.tasksUpdated) || 0),
          seekersUpdated: Math.max(seekersUpdated, Number(apiRes.seekersUpdated) || 0),
        };
      } catch (apiErr) {
        console.warn('[deleteScheduleSync] server sync failed, updating own tasks only:', apiErr);
      }
      const ownTasks = await fetchOwnTasksForCurrentUser();
      for (const { id: otherTId, data: oData } of ownTasks) {
        if (otherTId === taskId) continue;
        const curSchedules = Array.isArray(oData.schedules) ? oData.schedules : [];
        if (!curSchedules.some((s: any) => s.id === scheduleId)) continue;
        await updateDoc(doc(db, 'tasks', otherTId), {
          schedules: curSchedules.filter((s: any) => s.id !== scheduleId),
          updatedAt: new Date().toISOString(),
        });
        tasksUpdated++;
      }
      return { tasksUpdated, seekersUpdated };
    }

    const otherTaskIdsToUpdate = new Set<string>();
    if (jobSeekerId) {
      try {
        const qT1 = query(collection(db, 'tasks'), where('jobSeekerId', '==', jobSeekerId));
        const snapT1 = await getDocs(qT1);
        snapT1.forEach(d => { if (d.id !== taskId) otherTaskIdsToUpdate.add(d.id); });
        
        const qT2 = query(collection(db, 'tasks'), where('foreignJobSeekerId', '==', jobSeekerId));
        const snapT2 = await getDocs(qT2);
        snapT2.forEach(d => { if (d.id !== taskId) otherTaskIdsToUpdate.add(d.id); });
      } catch (e) {}
    }
    if (managementNo) {
      try {
        const qTM = query(collection(db, 'tasks'), where('managementNo', '==', managementNo));
        const snapTM = await getDocs(qTM);
        snapTM.forEach(d => { if (d.id !== taskId) otherTaskIdsToUpdate.add(d.id); });
      } catch (e) {}
    }

    // Also scan all tasks for any task containing scheduleId
    try {
      const allTasksSnap = await getDocs(collection(db, 'tasks'));
      allTasksSnap.forEach(d => {
        if (d.id !== taskId) {
          const tData = d.data();
          if (Array.isArray(tData.schedules) && tData.schedules.some((s: any) => s.id === scheduleId)) {
            otherTaskIdsToUpdate.add(d.id);
          }
        }
      });
    } catch (taskScanErr) {
      console.warn('[deleteScheduleSync] Error scanning tasks for schedule:', taskScanErr);
    }

    for (const otherTId of otherTaskIdsToUpdate) {
      try {
        const oRef = doc(db, 'tasks', otherTId);
        const oSnap = await getDoc(oRef);
        if (oSnap.exists()) {
          const oData = oSnap.data();
          const curSchedules = Array.isArray(oData.schedules) ? oData.schedules : [];
          const filtered = curSchedules.filter((s: any) => s.id !== scheduleId);
          await updateDoc(oRef, {
            schedules: filtered,
            updatedAt: new Date().toISOString(),
          });
          tasksUpdated++;
        }
      } catch (oErr) {
        console.warn(`[deleteScheduleSync] Error updating other task ${otherTId}:`, oErr);
      }
    }

  } catch (err) {
    console.error('[deleteScheduleAndSyncAcrossEntities] Unexpected error:', err);
    throw err;
  }

  return { tasksUpdated, seekersUpdated };
}

/**
 * Updates a schedule across the primary task and all synchronized entities (foreign_job_seekers, linked tasks).
 */
export async function updateScheduleAndSyncAcrossEntities(
  updatedSchedule: TaskSchedule,
  taskId?: string
): Promise<{ tasksUpdated: number; seekersUpdated: number }> {
  if (!updatedSchedule?.id) return { tasksUpdated: 0, seekersUpdated: 0 };
  const scheduleId = updatedSchedule.id;

  let tasksUpdated = 0;
  let seekersUpdated = 0;

  try {
    let jobSeekerId = '';
    let managementNo = '';
    let customerId = '';
    let registrationNumber = '';
    let serialNumber = '';

    // 1. Primary task
    if (taskId) {
      try {
        const taskRef = doc(db, 'tasks', taskId);
        const taskSnap = await getDoc(taskRef);
        if (taskSnap.exists()) {
          const taskData = taskSnap.data();
          const curSchedules: TaskSchedule[] = Array.isArray(taskData.schedules) ? taskData.schedules : [];
          const updatedList = curSchedules.some((s: any) => s.id === scheduleId)
            ? curSchedules.map((s: any) => s.id === scheduleId ? { ...s, ...updatedSchedule } : s)
            : [...curSchedules, updatedSchedule];

          await updateDoc(taskRef, {
            schedules: updatedList,
            updatedAt: new Date().toISOString(),
          });
          tasksUpdated++;

          jobSeekerId = taskData.jobSeekerId || taskData.foreignJobSeekerId || '';
          managementNo = taskData.managementNo || '';
          customerId = taskData.customerId || '';
          registrationNumber = taskData.registrationNumber || '';
          serialNumber = taskData.serialNumber || '';
        }
      } catch (tErr) {
        console.warn(`[updateScheduleSync] Error updating primary task ${taskId}:`, tErr);
      }
    }

    // 2. Foreign job seekers
    const seekerIdsToUpdate = new Set<string>();
    if (jobSeekerId) seekerIdsToUpdate.add(jobSeekerId);
    if (taskId) {
      try {
        const qTask = query(collection(db, 'foreign_job_seekers'), where('taskId', '==', taskId));
        const snapTask = await getDocs(qTask);
        snapTask.forEach(d => seekerIdsToUpdate.add(d.id));
      } catch (e) {}
    }
    // Also scan seekers that already have this scheduleId
    try {
      const allSeekersSnap = await getDocs(collection(db, 'foreign_job_seekers'));
      allSeekersSnap.forEach(d => {
        const sData = d.data();
        if (Array.isArray(sData.schedules) && sData.schedules.some((s: any) => s.id === scheduleId)) {
          seekerIdsToUpdate.add(d.id);
        }
      });
    } catch (e) {}

    for (const sId of seekerIdsToUpdate) {
      try {
        const sRef = doc(db, 'foreign_job_seekers', sId);
        const sSnap = await getDoc(sRef);
        if (sSnap.exists()) {
          const sData = sSnap.data();
          const curSchedules = Array.isArray(sData.schedules) ? sData.schedules : [];
          const updatedList = curSchedules.some((s: any) => s.id === scheduleId)
            ? curSchedules.map((s: any) => s.id === scheduleId ? { ...s, ...updatedSchedule } : s)
            : [...curSchedules, updatedSchedule];

          await updateDoc(sRef, {
            schedules: updatedList,
            updatedAt: new Date().toISOString(),
          });
          seekersUpdated++;

          if (!jobSeekerId) jobSeekerId = sId;
        }
      } catch (sErr) {
        console.warn(`[updateScheduleSync] Error updating seeker ${sId}:`, sErr);
      }
    }

    // 3. Other linked tasks
    if (isOwnTaskScope()) {
      try {
        const apiRes = await callEntitySyncApi<{
          ok: boolean;
          tasksUpdated: number;
          seekersUpdated: number;
        }>('SYNC_SCHEDULE_UPDATE', { scheduleId, updatedSchedule, taskId });
        return {
          tasksUpdated: Math.max(tasksUpdated, Number(apiRes.tasksUpdated) || 0),
          seekersUpdated: Math.max(seekersUpdated, Number(apiRes.seekersUpdated) || 0),
        };
      } catch (apiErr) {
        console.warn('[updateScheduleSync] server sync failed, updating own tasks only:', apiErr);
      }
      const ownTasks = await fetchOwnTasksForCurrentUser();
      for (const { id: oId, data: oData } of ownTasks) {
        if (oId === taskId) continue;
        const curSchedules = Array.isArray(oData.schedules) ? oData.schedules : [];
        if (!curSchedules.some((s: any) => s.id === scheduleId)) continue;
        await updateDoc(doc(db, 'tasks', oId), {
          schedules: curSchedules.map((s: any) => s.id === scheduleId ? { ...s, ...updatedSchedule } : s),
          updatedAt: new Date().toISOString(),
        });
        tasksUpdated++;
      }
      return { tasksUpdated, seekersUpdated };
    }

    const otherTaskIds = new Set<string>();
    if (jobSeekerId) {
      try {
        const qT1 = query(collection(db, 'tasks'), where('jobSeekerId', '==', jobSeekerId));
        const snapT1 = await getDocs(qT1);
        snapT1.forEach(d => { if (d.id !== taskId) otherTaskIds.add(d.id); });
      } catch (e) {}
    }
    try {
      const allTasksSnap = await getDocs(collection(db, 'tasks'));
      allTasksSnap.forEach(d => {
        if (d.id !== taskId) {
          const tData = d.data();
          if (Array.isArray(tData.schedules) && tData.schedules.some((s: any) => s.id === scheduleId)) {
            otherTaskIds.add(d.id);
          }
        }
      });
    } catch (e) {}

    for (const oId of otherTaskIds) {
      try {
        const oRef = doc(db, 'tasks', oId);
        const oSnap = await getDoc(oRef);
        if (oSnap.exists()) {
          const oData = oSnap.data();
          const curSchedules = Array.isArray(oData.schedules) ? oData.schedules : [];
          const updatedList = curSchedules.map((s: any) => s.id === scheduleId ? { ...s, ...updatedSchedule } : s);
          await updateDoc(oRef, {
            schedules: updatedList,
            updatedAt: new Date().toISOString(),
          });
          tasksUpdated++;
        }
      } catch (oErr) {
        console.warn(`[updateScheduleSync] Error updating other task ${oId}:`, oErr);
      }
    }

  } catch (err) {
    console.error('[updateScheduleAndSyncAcrossEntities] Unexpected error:', err);
    throw err;
  }

  return { tasksUpdated, seekersUpdated };
}

/**
 * Toggles a schedule completed state across the primary task and all synchronized entities.
 */
export async function toggleScheduleCompleteAndSyncAcrossEntities(
  scheduleId: string,
  taskId: string,
  completed: boolean
): Promise<{ tasksUpdated: number; seekersUpdated: number }> {
  return updateScheduleAndSyncAcrossEntities(
    { id: scheduleId, completed } as TaskSchedule,
    taskId
  );
}

