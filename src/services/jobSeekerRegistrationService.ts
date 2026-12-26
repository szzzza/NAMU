import { db, auth } from '../firebase';
import { 
  collection, 
  addDoc, 
  getDoc, 
  getDocs, 
  doc, 
  setDoc,
  updateDoc, 
  serverTimestamp, 
  query, 
  where, 
  limit,
  runTransaction 
} from 'firebase/firestore';
import { mergeCustomerPayload } from '../utils/customerMatcher';
import { lookupExistingCustomerInFirestore } from './customerLookupService';
import { syncFromJobSeeker } from '../utils/entitySync';
import { 
  applyIfValid,
  getSharedJobSeekerTaskFields, 
  syncJobSeekerToTasks 
} from './jobSeekerTaskSyncService';
import {
  SharedPersonSyncMeta,
  buildSharedPersonSyncPatch,
  diffDocumentUpdates,
} from '../utils/sharedPersonFields';
import { getFullStatusConfig, getMatchedTaskStatus } from './jobSeekerStatusMappingService';
import { normalizeName, removeUndefinedDeep } from '../lib/utils';
import { 
  ensureJobSeekerFolder, 
  ensureCustomerFolder, 
  ensureTaskFolderInDrive, 
  uploadFileToDrive 
} from './googleApiService';
import { 
  addUnifiedFile, 
  removeUnifiedFile, 
  getUploadFileScopeAndKey 
} from './unifiedFileService';
import { format } from 'date-fns';
import { isFileDirty } from '../utils/fileDirtyUtils';
import { normalizeVisaType } from '../utils/visaNormalizer';
import { callEntitySyncApi } from './entitySyncApiClient';
import {
  fetchOwnTasksForCurrentUser,
  getCurrentStaffUid,
  isOwnTaskScope,
} from '../utils/scopedFirestoreQuery';
import {
  ByteProgressTracker,
  FOLDER_REQUEST_TIMEOUT_MS,
  withTimeout,
} from '../utils/uploadQueueUtils';

/**
 * Calculates the next sequence for a management number.
 * e.g., "260813-101" -> "260813-102"
 * e.g., "260813-109" -> "260813-110"
 * e.g., "260813_101" -> "260813_102"
 * e.g., "260813-1"   -> "260813-2"
 * e.g., "260813"     -> "260813-101"
 */
export const getNextManagementNo = (mgmtNo: string): string => {
  const trimmed = (mgmtNo || '').trim();
  if (!trimmed) {
    const todayStr = format(new Date(), 'yyMMdd');
    return `${todayStr}-101`;
  }

  // If pure 6-digit date string (e.g., "260813")
  if (/^\d{6}$/.test(trimmed)) {
    return `${trimmed}-101`;
  }

  // Match prefix and trailing digits
  const match = trimmed.match(/^(.*?)(\d+)$/);
  if (match) {
    const prefix = match[1];
    const numStr = match[2];
    const num = parseInt(numStr, 10);
    const nextNum = num + 1;
    const nextNumStr = String(nextNum).padStart(numStr.length, '0');
    return `${prefix}${nextNumStr}`;
  }

  if (trimmed.endsWith('-') || trimmed.endsWith('_')) {
    return `${trimmed}101`;
  }

  return `${trimmed}-101`;
};

/**
 * Checks whether a management number is already registered in foreign_job_seekers.
 */
export const isManagementNoTaken = async (
  managementNo: string,
  excludeSeekerId?: string
): Promise<boolean> => {
  const trimmed = (managementNo || '').trim();
  if (!trimmed) return false;

  try {
    const q = query(
      collection(db, 'foreign_job_seekers'),
      where('managementNo', '==', trimmed),
      limit(1)
    );
    const snap = await getDocs(q);
    if (snap.empty) return false;
    return snap.docs.some(d => !excludeSeekerId || d.id !== excludeSeekerId);
  } catch (err: any) {
    if (err?.message?.includes('Quota limit exceeded') || err?.message?.includes('Quota exceeded')) {
      console.warn('[isManagementNoTaken] Firestore daily read quota exceeded:', err.message);
    } else {
      console.error('[isManagementNoTaken] Error checking managementNo:', err);
    }
    return false;
  }
};

/**
 * Resolves a unique management number for job seekers.
 * If the desired management number is already taken, increments to the next available sequence.
 * (e.g. 260813-101 exists -> 260813-102)
 */
export const resolveUniqueManagementNo = async (
  requestedNo: string | undefined | null,
  excludeSeekerId?: string
): Promise<{ managementNo: string; isChanged: boolean; originalNo: string }> => {
  let candidate = (requestedNo || '').trim();
  if (!candidate) {
    const todayStr = format(new Date(), 'yyMMdd');
    candidate = `${todayStr}-101`;
  } else if (/^\d{6}$/.test(candidate)) {
    candidate = `${candidate}-101`;
  }

  const originalNo = candidate;
  let isChanged = false;

  // 1. Quick check: is the candidate already free?
  const initialTaken = await isManagementNoTaken(candidate, excludeSeekerId);
  if (!initialTaken) {
    return {
      managementNo: candidate,
      isChanged: false,
      originalNo
    };
  }

  // The number is taken! Must find the next sequence
  isChanged = true;

  // Range query to pre-fetch any existing numbers sharing the prefix (1 time only)
  const prefixMatch = candidate.match(/^(.*?)(\d+)$/);
  const prefix = prefixMatch ? prefixMatch[1] : '';

  const takenSet = new Set<string>();
  takenSet.add(candidate);

  if (prefix) {
    try {
      const qRange = query(
        collection(db, 'foreign_job_seekers'),
        where('managementNo', '>=', prefix),
        where('managementNo', '<', prefix + '\uf8ff')
      );
      const snap = await getDocs(qRange);
      snap.docs.forEach(d => {
        if (excludeSeekerId && d.id === excludeSeekerId) return;
        const no = d.data().managementNo;
        if (no) takenSet.add(String(no).trim());
      });
    } catch (rangeErr) {
      console.warn('[resolveUniqueManagementNo] Range query failed, falling back to sequential checks:', rangeErr);
    }
  }

  // Advance in memory past all known taken numbers
  candidate = getNextManagementNo(candidate);
  while (takenSet.has(candidate)) {
    candidate = getNextManagementNo(candidate);
  }

  // Single authoritative limit(1) verification check against Firestore
  const isTaken = await isManagementNoTaken(candidate, excludeSeekerId);
  if (isTaken) {
    // In rare concurrent cases where someone just took this candidate, advance with a tight safety cap
    let safetyAttempts = 0;
    while (safetyAttempts < 3) {
      candidate = getNextManagementNo(candidate);
      const reCheck = await isManagementNoTaken(candidate, excludeSeekerId);
      if (!reCheck) break;
      safetyAttempts++;
    }
  }

  // If candidate follows standard pattern {yyMMdd}-1{seq}, sync counter
  try {
    const matchToday = candidate.match(/^(\d{6})-1(\d{2,})$/);
    if (matchToday) {
      const dateStr = matchToday[1];
      const seqNum = parseInt(matchToday[2], 10);
      if (!isNaN(seqNum)) {
        const counterRef = doc(db, 'counters', `job_seekers_${dateStr}`);
        const cSnap = await getDoc(counterRef);
        if (cSnap.exists()) {
          const currentCount = cSnap.data().count || 0;
          if (seqNum > currentCount) {
            await updateDoc(counterRef, { count: seqNum });
          }
        } else {
          await setDoc(counterRef, { count: seqNum });
        }
      }
    }
  } catch (cErr) {
    console.warn('[resolveUniqueManagementNo] Counter sync warning:', cErr);
  }

  return {
    managementNo: candidate,
    isChanged: true,
    originalNo
  };
};

// 1. Sequence generators
export const generateJobSeekerManagementNo = async (peek: boolean = false): Promise<string> => {
  const now = new Date();
  const year = now.getFullYear();
  const yy = String(year).slice(2);
  const mm = String(now.getMonth() + 1).padStart(2, "0");
  const dd = String(now.getDate()).padStart(2, "0");
  const dateStr = `${yy}${mm}${dd}`;

  const counterRef = doc(db, "counters", `job_seekers_${dateStr}`);
  let sequence = 1;

  try {
    if (peek) {
      const snap = await getDoc(counterRef);
      if (snap.exists()) {
        sequence = (snap.data().count || 0) + 1;
      }
    } else {
      await runTransaction(db, async (transaction) => {
        const counterDoc = await transaction.get(counterRef);
        if (counterDoc.exists()) {
          sequence = (counterDoc.data().count || 0) + 1;
          transaction.update(counterRef, { count: sequence });
        } else {
          transaction.set(counterRef, { count: 1 });
        }
      });
    }
  } catch (error) {
    console.error('Failed to generate management no, using fallback:', error);
    try {
      const snap = await getDoc(counterRef);
      if (snap.exists()) {
        sequence = (snap.data().count || 0) + 1;
      }
    } catch (innerErr) {
      sequence = (now.getHours() * 60 + now.getMinutes()) % 90 + 10;
    }
  }

  const seqStr = String(sequence).padStart(2, "0");
  const baseNo = `${dateStr}-1${seqStr}`;

  // Ensure even the peeked/generated number is not already in use in foreign_job_seekers
  const resolved = await resolveUniqueManagementNo(baseNo);
  return resolved.managementNo;
};

export const generateSerialNumber = async (type: string = "출입국(VISA)"): Promise<string> => {
  const typeChar = "0"; // 출입국(VISA)
  const now = new Date();
  const year = now.getFullYear();
  const yy = String(year).slice(2);
  const mm = String(now.getMonth() + 1).padStart(2, "0");
  const dd = String(now.getDate()).padStart(2, "0");
  const dateStr = `${yy}${mm}${dd}`;

  const counterRef = doc(db, "counters", `tasks_${year}_${typeChar}`);
  let sequence = 1;

  try {
    await runTransaction(db, async (transaction) => {
      const counterDoc = await transaction.get(counterRef);
      if (counterDoc.exists()) {
        sequence = counterDoc.data().count + 1;
        transaction.update(counterRef, { count: sequence });
      } else {
        transaction.set(counterRef, { count: 1 });
      }
    });
  } catch (error) {
    console.error('Failed to generate serial number, using fallback:', error);
    try {
      const snap = await getDoc(counterRef);
      if (snap.exists()) {
        sequence = snap.data().count + 1;
      }
    } catch (innerErr) {
      sequence = Math.floor(Math.random() * 800) + 100;
    }
  }

  const seqStr = String(sequence).padStart(3, "0");
  return `${dateStr}${typeChar}${seqStr}`;
};

// Check if a task of a certain keyword exists for customer & job seeker
export const isTaskDuplicate = async (
  customerId: string, 
  jobSeekerId: string, 
  taskContentKeyword: string
): Promise<boolean> => {
  if (!customerId || !jobSeekerId) return false;
  if (isOwnTaskScope()) {
    try {
      const apiRes = await callEntitySyncApi<{ ok: boolean; duplicate: boolean }>(
        'CHECK_TASK_DUPLICATE',
        { customerId, jobSeekerId, taskContentKeyword }
      );
      return Boolean(apiRes.duplicate);
    } catch {
      const ownTasks = await fetchOwnTasksForCurrentUser();
      return ownTasks.some(({ data }) => {
        if (data.isDeleted) return false;
        if (data.customerId !== customerId || (data as any).jobSeekerId !== jobSeekerId) return false;
        const content = data.taskContent || '';
        return content.includes(taskContentKeyword) || (content.length > 0 && taskContentKeyword.includes(content));
      });
    }
  }
  const q = query(
    collection(db, 'tasks'),
    where('customerId', '==', customerId),
    where('jobSeekerId', '==', jobSeekerId),
    where('isDeleted', '==', false)
  );
  const snap = await getDocs(q);
  return snap.docs.some(doc => {
    const content = doc.data().taskContent || '';
    return content.includes(taskContentKeyword) || taskContentKeyword.includes(content);
  });
};

export interface SaveFolderCache {
  customerFolders: Map<string, Promise<any>>;
  jobSeekerFolders: Map<string, Promise<any>>;
  taskFolders: Map<string, Promise<any>>;
}

export const createSaveFolderCache = (): SaveFolderCache => ({
  customerFolders: new Map(),
  jobSeekerFolders: new Map(),
  taskFolders: new Map(),
});

export const ensureCustomerFolderCached = async (
  cache: SaveFolderCache | undefined,
  customerId: string,
  customerData?: string | Record<string, any>
) => {
  const trimmedId = (customerId || '').trim();
  const callEnsure = () =>
    withTimeout(
      ensureCustomerFolder(trimmedId || customerId, customerData),
      FOLDER_REQUEST_TIMEOUT_MS,
      '고객 폴더 준비 요청 시간이 초과되었습니다.'
    );
  if (!trimmedId || !cache) {
    return callEnsure();
  }
  const existingPromise = cache.customerFolders.get(trimmedId);
  if (existingPromise) {
    return existingPromise;
  }
  const pending = callEnsure().catch((err) => {
    cache.customerFolders.delete(trimmedId);
    throw err;
  });
  cache.customerFolders.set(trimmedId, pending);
  return pending;
};

export const ensureJobSeekerFolderCached = async (
  cache: SaveFolderCache | undefined,
  customerId: string,
  managementNo: string,
  customerData?: string | Record<string, any>
) => {
  const trimmedCustId = (customerId || '').trim();
  const trimmedMgmtNo = (managementNo || '').trim();
  const callEnsure = () =>
    withTimeout(
      ensureJobSeekerFolder(trimmedCustId || customerId, trimmedMgmtNo || managementNo, customerData),
      FOLDER_REQUEST_TIMEOUT_MS,
      '구직자 폴더 준비 요청 시간이 초과되었습니다.'
    );
  if (!trimmedCustId || !trimmedMgmtNo || !cache) {
    return callEnsure();
  }
  const cacheKey = `${trimmedCustId}:${trimmedMgmtNo}`;
  const existingPromise = cache.jobSeekerFolders.get(cacheKey);
  if (existingPromise) {
    return existingPromise;
  }
  const pending = callEnsure().catch((err) => {
    cache.jobSeekerFolders.delete(cacheKey);
    throw err;
  });
  cache.jobSeekerFolders.set(cacheKey, pending);
  return pending;
};

export const ensureTaskFolderCached = async (
  cache: SaveFolderCache | undefined,
  params: Parameters<typeof ensureTaskFolderInDrive>[0]
) => {
  const key = (params.taskId || params.serialNumber || '').trim();
  const callEnsure = () =>
    withTimeout(
      ensureTaskFolderInDrive(params),
      FOLDER_REQUEST_TIMEOUT_MS,
      '업무 폴더 준비 요청 시간이 초과되었습니다.'
    );
  if (!key || !cache) {
    return callEnsure();
  }
  const existingPromise = cache.taskFolders.get(key);
  if (existingPromise) {
    return existingPromise;
  }
  const pending = callEnsure().catch((err) => {
    cache.taskFolders.delete(key);
    throw err;
  });
  cache.taskFolders.set(key, pending);
  return pending;
};

export interface SaveOrUpdateJobSeekerOptions {
  previousManagementNo?: string | null;
  folderCache?: SaveFolderCache;
  /** Monotonic byte-weighted progress (0~99 during upload, 100 after DB save completes). */
  onByteProgress?: (percent: number) => void;
  /** Optional external per-file progress reporter for unified multi-step saves (e.g. TaskList). */
  onFileByteProgress?: (slotKey: string, filePct0to100: number) => void;
  /** When true, explicitly writes nameKor (including empty string) to customer doc. */
  preserveExplicitEmptyNameKor?: boolean;
  /** When true, keeps existing customer name/nameKor untouched on customers doc. */
  skipCustomerNameOverwrite?: boolean;
  /** Unified 14-field shared person sync metadata (direct edits / mode). */
  sharedPersonSyncMeta?: SharedPersonSyncMeta;
  /** Optional already-resolved customer doc (skips duplicate lookupExistingCustomerInFirestore). */
  preLookedUpCustomer?: any | null;
  /** When true, skips writing to customers collection (caller already persisted customer doc). */
  skipCustomerWrite?: boolean;
  /** When true, skips Drive folder creation & file uploads during core save (caller uploads in background). */
  deferFileUploads?: boolean;
  /** When true, skips heavy cross-entity sync (syncJobSeekerToTasks / syncFromJobSeeker) during core save. */
  skipCrossEntitySync?: boolean;
  /** When true, defers auto-task notification creation instead of blocking core save. */
  skipAutoTaskNotification?: boolean;
}

export interface FailedUploadFile {
  name: string;
  category: string;
  message: string;
  slot?:
    | 'profilePhotoFile'
    | 'passportFile'
    | 'arcFrontFile'
    | 'arcBackFile'
    | 'arcFile'
    | 'checklistFile'
    | 'commonFile'
    | 'additionalFile';
  itemIndex?: number;
}

export const extractUploadErrorMessage = (err: any): string => {
  if (!err) return '알 수 없는 오류';
  if (typeof err === 'string') return err;
  return err.message || String(err);
};

export const formatUploadFailureToast = (failedFiles: FailedUploadFile[]): string => {
  const details = failedFiles
    .map((f) => `${f.name} (${f.message || '업로드 실패'})`)
    .join(', ');
  return `저장됐지만 업로드 실패: ${details}`;
};

// Core Save/Update helper containing complete flow logic
export const saveOrUpdateJobSeeker = async (
  formData: any,
  files: {
    profilePhotoFile?: File | null;
    passportFile?: File | null;
    arcFrontFile?: File | null;
    arcBackFile?: File | null;
    arcFile?: File | null;
    checklistFile?: File | null;
    commonFiles?: File[];
    additionalFiles?: { file: File; name: string }[];
  },
  existingFiles: any[],
  currentUserId: string,
  currentUserName: string,
  allCustomers: any[],
  staffId: string,
  staffName: string,
  onProgress?: (message: string) => void,
  options?: SaveOrUpdateJobSeekerOptions
) => {
  const isEditMode = !!formData.id;
  const seekerId = formData.id;
  const folderCache = options?.folderCache || createSaveFolderCache();

  // 체류자격 및 희망체류자격 표준화 (설정값 기준, 예: E9 -> E-9, E74R -> E-7-4R)
  if (formData.visaType) {
    formData.visaType = normalizeVisaType(formData.visaType);
  }
  if (formData.desiredVisaType) {
    formData.desiredVisaType = normalizeVisaType(formData.desiredVisaType);
  }

  // Determine if any file modifications exist before triggering Drive operations
  const hasFileChanges = isFileDirty({
    profilePhotoFile: files.profilePhotoFile,
    passportFile: files.passportFile,
    arcFrontFile: files.arcFrontFile,
    arcBackFile: files.arcBackFile,
    arcFile: files.arcFile,
    checklistFile: files.checklistFile,
    commonFiles: files.commonFiles,
    additionalFiles: files.additionalFiles,
    profilePhotoChanged: !!files.profilePhotoFile,
  });

  // 1. Resolve unique management number (skip duplicate check on edit if unchanged)
  const requestedManagementNo = (formData.managementNo || '').trim();
  let savedManagementNo =
    options?.previousManagementNo !== undefined && options?.previousManagementNo !== null
      ? String(options.previousManagementNo).trim()
      : '';

  if (isEditMode && options?.previousManagementNo === undefined) {
    try {
      const existingSeekerSnap = await getDoc(doc(db, 'foreign_job_seekers', seekerId));
      if (existingSeekerSnap.exists()) {
        savedManagementNo = String(existingSeekerSnap.data()?.managementNo || '').trim();
      }
    } catch (readErr) {
      console.warn('[saveOrUpdateJobSeeker] Failed to read existing managementNo:', readErr);
    }
  }

  const isUnchangedEditManagementNo =
    isEditMode &&
    !!requestedManagementNo &&
    !!savedManagementNo &&
    requestedManagementNo === savedManagementNo;

  let mgmtResolution: { managementNo: string; isChanged: boolean; originalNo: string };
  if (isUnchangedEditManagementNo) {
    mgmtResolution = {
      managementNo: requestedManagementNo,
      isChanged: false,
      originalNo: requestedManagementNo,
    };
  } else {
    if (onProgress) onProgress('관리번호 중복 검증 중');
    mgmtResolution = await resolveUniqueManagementNo(
      formData.managementNo,
      isEditMode ? seekerId : undefined
    );
  }
  const finalManagementNo = mgmtResolution.managementNo;

  // 2. Save Customer & Seeker docs
  if (onProgress) onProgress('구직자 정보 저장 중');

  let finalCustomerId = formData.customerId;
  const customerCandidate = {
    customerId: finalCustomerId,
    name: formData.name,
    nameKor: formData.nameKor,
    registrationNumber: formData.registrationNumber,
    passportNumber: formData.passportNumber,
    birthDate: formData.birthDate,
    contact: formData.contact,
    email: formData.email,
  };

  // Direct Firestore duplicate check (skip if caller already looked up customer)
  const matchedCustomer =
    options?.preLookedUpCustomer !== undefined
      ? options.preLookedUpCustomer
      : await lookupExistingCustomerInFirestore(customerCandidate);
  if (matchedCustomer) {
    finalCustomerId = matchedCustomer.id;
  }

  let existingCustomerData: any = matchedCustomer || null;
  if (finalCustomerId && !existingCustomerData && !options?.skipCustomerWrite) {
    try {
      const custDoc = await getDoc(doc(db, 'customers', finalCustomerId));
      if (custDoc.exists()) {
        existingCustomerData = { id: custDoc.id, ...custDoc.data() };
      }
    } catch (e) {
      console.error("Failed to get customer doc:", e);
    }
  }

  const initialPhotoUrl = formData.photoUrl || existingCustomerData?.photoUrl || '';

  const rawName = (formData.name || '').trim();
  const rawNameKor = (formData.nameKor || '').trim();
  const validName = rawName || rawNameKor;

  if (options?.skipCustomerWrite) {
    // Caller already persisted the customer doc in this save cycle
  } else if (finalCustomerId && existingCustomerData) {
    const effectiveMeta: SharedPersonSyncMeta | undefined = options?.sharedPersonSyncMeta
      ? {
          ...options.sharedPersonSyncMeta,
          skipNameOverwrite:
            options.sharedPersonSyncMeta.skipNameOverwrite ?? options.skipCustomerNameOverwrite,
        }
      : options?.skipCustomerNameOverwrite
      ? { mode: 'fill-empty-only', changedKeys: [], skipNameOverwrite: true }
      : undefined;

    const candidateCustomerUpdates: Record<string, any> = {
      ...buildSharedPersonSyncPatch({
        from: 'seeker',
        to: 'customer',
        source: formData,
        targetExisting: existingCustomerData,
        meta: effectiveMeta,
      }),
      type: existingCustomerData.type || 'foreigner',
      isJobSeeker: true,
    };

    const nextJobSeekExpiry = applyIfValid(formData.jobSeekExpiryDate, existingCustomerData.jobSeekExpiryDate);
    if (nextJobSeekExpiry !== undefined) candidateCustomerUpdates.jobSeekExpiryDate = nextJobSeekExpiry;
    const nextJob = applyIfValid(formData.desiredJob1, existingCustomerData.job);
    if (nextJob !== undefined) candidateCustomerUpdates.job = nextJob;
    const nextWorkplace = applyIfValid(formData.currentWorkplace, existingCustomerData.workplace);
    if (nextWorkplace !== undefined) candidateCustomerUpdates.workplace = nextWorkplace;
    const nextPhotoUrl = applyIfValid(initialPhotoUrl, existingCustomerData.photoUrl);
    if (nextPhotoUrl !== undefined) candidateCustomerUpdates.photoUrl = nextPhotoUrl;

    if (options?.skipCustomerNameOverwrite) {
      delete candidateCustomerUpdates.name;
      delete candidateCustomerUpdates.normalizedName;
      const existingCustNameKor =
        typeof existingCustomerData?.nameKor === 'string' ? existingCustomerData.nameKor.trim() : '';
      if (!existingCustNameKor && rawNameKor) {
        candidateCustomerUpdates.nameKor = rawNameKor;
      } else {
        delete candidateCustomerUpdates.nameKor;
      }
    } else if (options?.preserveExplicitEmptyNameKor) {
      if (validName || rawName) {
        candidateCustomerUpdates.name = validName || rawName;
        candidateCustomerUpdates.normalizedName = normalizeName(validName || rawName);
      }
      candidateCustomerUpdates.nameKor = rawNameKor;
    }

    const custDiff = diffDocumentUpdates(
      existingCustomerData,
      removeUndefinedDeep(candidateCustomerUpdates)
    );
    if (Object.keys(custDiff).length > 0) {
      const customerRef = doc(db, 'customers', finalCustomerId);
      await updateDoc(customerRef, {
        ...custDiff,
        updatedAt: new Date().toISOString(),
      });
    }
  } else if (finalCustomerId) {
    const customerPayload = mergeCustomerPayload(null, {
      name: validName || rawName,
      nameKor: rawNameKor,
      type: 'foreigner' as const,
      registrationNumber: formData.registrationNumber || '',
      passportNumber: formData.passportNumber || '',
      visaType: formData.visaType || '',
      visaExpiryDate: formData.visaExpiryDate || '',
      jobSeekExpiryDate: formData.jobSeekExpiryDate || '',
      contact: formData.contact || '',
      email: formData.email || '',
      birthDate: formData.birthDate || '',
      gender: formData.gender === 'female' ? ('female' as const) : ('male' as const),
      zipCode: formData.postalCode || '',
      address: formData.residence || '',
      detailedAddress: formData.detailedResidence || '',
      nationality: formData.nationality || '',
      job: formData.desiredJob1 || '',
      workplace: formData.currentWorkplace || '',
      isJobSeeker: true,
      photoUrl: initialPhotoUrl,
    });
    const customerRef = doc(db, 'customers', finalCustomerId);
    await updateDoc(customerRef, removeUndefinedDeep(customerPayload));
  } else if (validName) {
    const customerPayload = mergeCustomerPayload(null, {
      name: validName || rawName,
      nameKor: rawNameKor,
      type: 'foreigner' as const,
      registrationNumber: formData.registrationNumber || '',
      passportNumber: formData.passportNumber || '',
      visaType: formData.visaType || '',
      visaExpiryDate: formData.visaExpiryDate || '',
      jobSeekExpiryDate: formData.jobSeekExpiryDate || '',
      contact: formData.contact || '',
      email: formData.email || '',
      birthDate: formData.birthDate || '',
      gender: formData.gender === 'female' ? ('female' as const) : ('male' as const),
      zipCode: formData.postalCode || '',
      address: formData.residence || '',
      detailedAddress: formData.detailedResidence || '',
      nationality: formData.nationality || '',
      job: formData.desiredJob1 || '',
      workplace: formData.currentWorkplace || '',
      isJobSeeker: true,
      photoUrl: initialPhotoUrl,
    });
    const newCustRef = await addDoc(collection(db, 'customers'), removeUndefinedDeep({
      ...customerPayload,
      createdAt: new Date().toISOString()
    }));
    finalCustomerId = newCustRef.id;
  } else {
    console.warn('[jobSeekerRegistrationService] 구직자 성명이 비어 있어 customers 신규 생성을 차단했습니다.');
  }

  const cleanedAccounts = (formData.accounts || []).filter(
    (a: any) => (a?.title && a.title.trim()) || (a?.username && a.username.trim()) || (a?.password && a.password.trim())
  );

  const dataToSave = {
    ...formData,
    managementNo: finalManagementNo,
    customerId: finalCustomerId,
    photoUrl: initialPhotoUrl,
    experience: formData.experience || [],
    prevWorkplaces: formData.prevWorkplaces || [],
    manualExperience: formData.manualExperience || [],
    accounts: cleanedAccounts,
  };
  delete dataToSave.id;
  delete (dataToSave as any).downPaymentDateChanged;
  delete (dataToSave as any).downPaymentClearAction;
  delete (dataToSave as any).clearedDownPaymentDate;
  delete (dataToSave as any).sharedPersonSyncMeta;

  let savedSeekerId = seekerId || '';
  if (isEditMode) {
    const docRef = doc(db, 'foreign_job_seekers', seekerId);
    const isExplicitNameKorClear = Boolean(
      options?.preserveExplicitEmptyNameKor ||
        (options?.sharedPersonSyncMeta?.allowClearing &&
          options?.sharedPersonSyncMeta?.changedKeys?.includes('nameKor'))
    );
    if (!rawNameKor && !isExplicitNameKorClear) {
      delete (dataToSave as any).nameKor;
    } else if (options?.skipCustomerNameOverwrite) {
      try {
        const existingSeekerSnap = await getDoc(docRef);
        const existingSeekerNameKor =
          existingSeekerSnap.exists() && typeof existingSeekerSnap.data()?.nameKor === 'string'
            ? existingSeekerSnap.data().nameKor.trim()
            : '';
        if (existingSeekerNameKor) {
          (dataToSave as any).nameKor = existingSeekerNameKor;
        } else if (rawNameKor) {
          (dataToSave as any).nameKor = rawNameKor;
        } else {
          delete (dataToSave as any).nameKor;
        }
      } catch {
        if (!rawNameKor) {
          delete (dataToSave as any).nameKor;
        }
      }
    }
    await updateDoc(docRef, removeUndefinedDeep({
      ...dataToSave,
      updatedAt: serverTimestamp()
    }));
  } else {
    const newSeekerRef = await addDoc(collection(db, 'foreign_job_seekers'), removeUndefinedDeep({
      ...dataToSave,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp()
    }));
    savedSeekerId = newSeekerRef.id;
  }

  // 3. Prepare Drive Folders (deduplicated per save) & Upload All Files in Parallel via Promise.allSettled
  let driveFolderInfo: {
    driveFolderId?: string;
    driveFolderName?: string;
    driveFolderWebViewLink?: string;
  } = {
    driveFolderId: formData.driveFolderId || '',
    driveFolderName: formData.driveFolderName || '',
    driveFolderWebViewLink: formData.driveFolderWebViewLink || '',
  };

  interface UploadedFileDescriptor {
    category: string;
    name: string;
    originalName: string;
    scopeFileName: string;
    size: number;
    type: string;
    driveResult: any;
    targetFolderId: string;
    oldFilesToTrash: any[];
    isProfilePhoto?: boolean;
    slot: FailedUploadFile['slot'];
    itemIndex?: number;
  }

  interface UploadJobEntry {
    name: string;
    category: string;
    slot: FailedUploadFile['slot'];
    itemIndex?: number;
    fileSize: number;
    progressKey: string;
    run: (onFilePct: (pct: number) => void) => Promise<UploadedFileDescriptor>;
  }

  const failedFiles: FailedUploadFile[] = [];
  const uploadedFileDescriptors: UploadedFileDescriptor[] = [];
  let uploadedPhotoUrl = '';
  let uploadedPhotoFileId = '';

  if (hasFileChanges && !options?.deferFileUploads) {
    if (onProgress) onProgress('드라이브 폴더 준비 중');

    const hasCommonFiles = !!(
      files.profilePhotoFile ||
      files.passportFile ||
      files.arcFrontFile ||
      files.arcBackFile ||
      files.arcFile ||
      (files.commonFiles && files.commonFiles.length > 0)
    );
    const hasSeekerFiles = !!(
      files.checklistFile ||
      (files.additionalFiles && files.additionalFiles.length > 0)
    );
    const customerMeta = {
      name: formData.name,
      nameKor: formData.nameKor,
      contact: formData.contact,
    };

    let commonFolderId = '';
    let customerFolderError = '';
    let seekerFolderError = '';

    const needsCustomerFolder = !!(finalCustomerId && hasCommonFiles);
    const needsSeekerFolder = !!(
      finalCustomerId &&
      finalManagementNo &&
      (hasSeekerFiles || !driveFolderInfo.driveFolderId)
    );

    const resolveCustomerCommonFolder = async () => {
      if (!needsCustomerFolder) return;
      try {
        const custFolderRes = await ensureCustomerFolderCached(
          folderCache,
          finalCustomerId,
          customerMeta
        );
        commonFolderId = custFolderRes?.subfolders?.common || custFolderRes?.folderId || '';
        if (!commonFolderId) {
          customerFolderError = '고객 Google Drive 공통 폴더를 준비하지 못했습니다.';
        }
      } catch (commonErr) {
        console.error('Failed to resolve common folder ID:', commonErr);
        customerFolderError = extractUploadErrorMessage(commonErr);
      }
    };

    const resolveSeekerFolder = async () => {
      if (!needsSeekerFolder) return;
      try {
        const folderRes = await ensureJobSeekerFolderCached(
          folderCache,
          finalCustomerId,
          finalManagementNo,
          customerMeta
        );
        if (folderRes && folderRes.driveFolderId) {
          driveFolderInfo = {
            driveFolderId: folderRes.driveFolderId,
            driveFolderName: folderRes.driveFolderName,
            driveFolderWebViewLink: folderRes.driveFolderWebViewLink,
          };
          await updateDoc(doc(db, 'foreign_job_seekers', savedSeekerId), {
            driveFolderId: folderRes.driveFolderId,
            driveFolderName: folderRes.driveFolderName,
            driveFolderWebViewLink: folderRes.driveFolderWebViewLink,
          });
        } else {
          seekerFolderError = '구직자 Google Drive 폴더를 준비하지 못했습니다.';
        }
      } catch (driveErr) {
        console.error('Google Drive jobseeker folder creation failed:', driveErr);
        seekerFolderError = extractUploadErrorMessage(driveErr);
      }
    };

    if (needsCustomerFolder && needsSeekerFolder && existingCustomerData?.driveFolderId) {
      await Promise.allSettled([resolveCustomerCommonFolder(), resolveSeekerFolder()]);
    } else {
      await resolveCustomerCommonFolder();
      await resolveSeekerFolder();
    }

    // Fallback: if common folder failed to resolve and seeker folder wasn't ensured yet, try seeker folder once
    if (hasCommonFiles && !commonFolderId && !driveFolderInfo.driveFolderId && finalCustomerId && finalManagementNo) {
      try {
        const folderRes = await ensureJobSeekerFolderCached(
          folderCache,
          finalCustomerId,
          finalManagementNo,
          customerMeta
        );
        if (folderRes && folderRes.driveFolderId) {
          driveFolderInfo = {
            driveFolderId: folderRes.driveFolderId,
            driveFolderName: folderRes.driveFolderName,
            driveFolderWebViewLink: folderRes.driveFolderWebViewLink,
          };
          await updateDoc(doc(db, 'foreign_job_seekers', savedSeekerId), {
            driveFolderId: folderRes.driveFolderId,
            driveFolderName: folderRes.driveFolderName,
            driveFolderWebViewLink: folderRes.driveFolderWebViewLink,
          });
        }
      } catch (fallbackErr) {
        console.error('Fallback Google Drive jobseeker folder creation failed:', fallbackErr);
        if (!seekerFolderError) {
          seekerFolderError = extractUploadErrorMessage(fallbackErr);
        }
      }
    }

    const commonOrDriveFolder = commonFolderId || driveFolderInfo.driveFolderId || '';
    const seekerDriveFolderId = driveFolderInfo.driveFolderId || '';
    const commonFolderFallbackMsg =
      customerFolderError || seekerFolderError || '고객 Google Drive 폴더를 준비하지 못했습니다.';
    const seekerFolderFallbackMsg =
      seekerFolderError || '구직자 Google Drive 폴더를 준비하지 못했습니다.';

    const buildStandardUploadJob = (
      file: File,
      category: '프로필사진' | '여권' | '외국인등록증_앞면' | '외국인등록증_뒷면' | '외국인등록증' | '체크리스트',
      targetFolderId: string,
      nameSuffix: string,
      slot: FailedUploadFile['slot'],
      isProfilePhoto = false
    ): UploadJobEntry => ({
      name: file.name || category,
      category,
      slot,
      fileSize: file.size || 1,
      progressKey: String(slot || category),
      run: async (onFilePct) => {
        const oldFilesToTrash = existingFiles.filter(f => {
          if (category === '외국인등록증') {
            return f.category === '외국인등록증' || f.category === '외국인등록증_앞면' || f.category === '외국인등록증_뒷면';
          }
          return f.category === category;
        });

        const ext = file.name.includes('.') ? file.name.split('.').pop() : '';
        const getPersonNameWithKor = (name?: string, nameKor?: string) => {
          const eng = (name || '').trim();
          const kor = (nameKor || '').trim();
          if (eng && kor) return `${eng}(${kor})`;
          if (eng) return eng;
          if (kor) return kor;
          return '외국인';
        };

        let docLabel = nameSuffix;
        if (nameSuffix === '프로필사진' || nameSuffix === '프로필 사진') docLabel = '프로필 사진';
        else if (nameSuffix === '구직자_체크리스트' || nameSuffix === '체크리스트') docLabel = '체크리스트';
        else if (nameSuffix === '외국인등록증') docLabel = '외국인등록증';
        else if (nameSuffix === '여권') docLabel = '여권';
        else if (nameSuffix === '외국인등록증_앞면') docLabel = '외국인등록증_앞면';
        else if (nameSuffix === '외국인등록증_뒷면') docLabel = '외국인등록증_뒷면';

        const personName = getPersonNameWithKor(formData.name, (formData as any).nameKor);
        const customFileName = ext ? `${personName}_${docLabel}.${ext}` : `${personName}_${docLabel}`;
        const renamedFile = new File([file], customFileName, { type: file.type });

        const driveResult = await uploadFileToDrive(
          renamedFile,
          category === '외국인등록증' || category === '프로필사진' || category === '여권' ? '공통서류' : category,
          (formData.name || '').trim(),
          onFilePct,
          undefined,
          undefined,
          targetFolderId
        );

        if (!driveResult?.id) {
          throw new Error('Google Drive 업로드 결과를 받지 못했습니다.');
        }

        return {
          category,
          name: renamedFile.name,
          originalName: file.name || renamedFile.name,
          scopeFileName: renamedFile.name,
          size: renamedFile.size,
          type: renamedFile.type,
          driveResult,
          targetFolderId,
          oldFilesToTrash,
          isProfilePhoto,
          slot,
        };
      },
    });

    const uploadJobs: UploadJobEntry[] = [];

    if (files.profilePhotoFile) {
      if (commonOrDriveFolder) {
        uploadJobs.push(
          buildStandardUploadJob(files.profilePhotoFile, '프로필사진', commonOrDriveFolder, '프로필사진', 'profilePhotoFile', true)
        );
      } else {
        failedFiles.push({
          name: files.profilePhotoFile.name || '프로필사진',
          category: '프로필사진',
          message: commonFolderFallbackMsg,
          slot: 'profilePhotoFile',
        });
      }
    }

    if (files.passportFile) {
      if (commonOrDriveFolder) {
        uploadJobs.push(
          buildStandardUploadJob(files.passportFile, '여권', commonOrDriveFolder, '여권', 'passportFile')
        );
      } else {
        failedFiles.push({
          name: files.passportFile.name || '여권',
          category: '여권',
          message: commonFolderFallbackMsg,
          slot: 'passportFile',
        });
      }
    }

    if (files.arcFrontFile) {
      if (commonOrDriveFolder) {
        uploadJobs.push(
          buildStandardUploadJob(files.arcFrontFile, '외국인등록증_앞면', commonOrDriveFolder, '외국인등록증_앞면', 'arcFrontFile')
        );
      } else {
        failedFiles.push({
          name: files.arcFrontFile.name || '외국인등록증_앞면',
          category: '외국인등록증_앞면',
          message: commonFolderFallbackMsg,
          slot: 'arcFrontFile',
        });
      }
    }

    if (files.arcBackFile) {
      if (commonOrDriveFolder) {
        uploadJobs.push(
          buildStandardUploadJob(files.arcBackFile, '외국인등록증_뒷면', commonOrDriveFolder, '외국인등록증_뒷면', 'arcBackFile')
        );
      } else {
        failedFiles.push({
          name: files.arcBackFile.name || '외국인등록증_뒷면',
          category: '외국인등록증_뒷면',
          message: commonFolderFallbackMsg,
          slot: 'arcBackFile',
        });
      }
    }

    if (files.arcFile) {
      if (commonOrDriveFolder) {
        uploadJobs.push(
          buildStandardUploadJob(files.arcFile, '외국인등록증', commonOrDriveFolder, '외국인등록증', 'arcFile')
        );
      } else {
        failedFiles.push({
          name: files.arcFile.name || '외국인등록증',
          category: '외국인등록증',
          message: commonFolderFallbackMsg,
          slot: 'arcFile',
        });
      }
    }

    if (files.checklistFile) {
      if (seekerDriveFolderId) {
        uploadJobs.push(
          buildStandardUploadJob(files.checklistFile, '체크리스트', seekerDriveFolderId, '구직자_체크리스트', 'checklistFile')
        );
      } else {
        failedFiles.push({
          name: files.checklistFile.name || '체크리스트',
          category: '체크리스트',
          message: seekerFolderFallbackMsg,
          slot: 'checklistFile',
        });
      }
    }

    if (files.commonFiles && files.commonFiles.length > 0) {
      files.commonFiles.forEach((f, idx) => {
        if (commonOrDriveFolder) {
          uploadJobs.push({
            name: f.name,
            category: '공통서류',
            slot: 'commonFile',
            itemIndex: idx,
            fileSize: f.size || 1,
            progressKey: `commonFile:${idx}`,
            run: async (onFilePct) => {
              const driveResult = await uploadFileToDrive(
                f,
                '공통서류',
                (formData.name || '').trim(),
                onFilePct,
                undefined,
                undefined,
                commonOrDriveFolder
              );
              if (!driveResult?.id) {
                throw new Error('Google Drive 업로드 결과를 받지 못했습니다.');
              }
              return {
                category: '공통서류',
                name: f.name,
                originalName: f.name,
                scopeFileName: f.name,
                size: f.size,
                type: f.type,
                driveResult,
                targetFolderId: commonOrDriveFolder,
                oldFilesToTrash: [],
                slot: 'commonFile',
                itemIndex: idx,
              };
            },
          });
        } else {
          failedFiles.push({
            name: f.name,
            category: '공통서류',
            message: commonFolderFallbackMsg,
            slot: 'commonFile',
            itemIndex: idx,
          });
        }
      });
    }

    if (files.additionalFiles && files.additionalFiles.length > 0) {
      files.additionalFiles.forEach((item, idx) => {
        const displayName = item.name || item.file.name;
        if (seekerDriveFolderId) {
          uploadJobs.push({
            name: displayName,
            category: '추가첨부파일',
            slot: 'additionalFile',
            itemIndex: idx,
            fileSize: item.file.size || 1,
            progressKey: `additionalFile:${idx}`,
            run: async (onFilePct) => {
              const finalFileName = item.name || item.file.name;
              const renamedFile = new File([item.file], finalFileName, { type: item.file.type });
              const driveResult = await uploadFileToDrive(
                renamedFile,
                '기타',
                (formData.name || '').trim(),
                onFilePct,
                undefined,
                undefined,
                seekerDriveFolderId
              );
              if (!driveResult?.id) {
                throw new Error('Google Drive 업로드 결과를 받지 못했습니다.');
              }
              return {
                category: '추가첨부파일',
                name: item.name,
                originalName: displayName,
                scopeFileName: item.name,
                size: item.file.size,
                type: item.file.type,
                driveResult,
                targetFolderId: seekerDriveFolderId,
                oldFilesToTrash: [],
                slot: 'additionalFile',
                itemIndex: idx,
              };
            },
          });
        } else {
          failedFiles.push({
            name: displayName,
            category: '추가첨부파일',
            message: seekerFolderFallbackMsg,
            slot: 'additionalFile',
            itemIndex: idx,
          });
        }
      });
    }

    const totalUploads = uploadJobs.length;
    const byteTracker =
      totalUploads > 0
        ? new ByteProgressTracker(
            uploadJobs.map((j) => j.fileSize),
            options?.onByteProgress
          )
        : null;

    if (totalUploads > 0) {
      let completedUploads = 0;
      if (onProgress) onProgress(`파일 업로드 중 (0/${totalUploads})`);
      const settledResults = await Promise.allSettled(
        uploadJobs.map(async (job, jobIdx) => {
          try {
            return await job.run((pct) => {
              byteTracker?.updateFilePercent(jobIdx, pct);
              options?.onFileByteProgress?.(job.progressKey, pct);
            });
          } finally {
            byteTracker?.markFileUploaded(jobIdx);
            options?.onFileByteProgress?.(job.progressKey, 100);
            completedUploads += 1;
            if (onProgress) onProgress(`파일 업로드 중 (${completedUploads}/${totalUploads})`);
          }
        })
      );

      settledResults.forEach((settled, idx) => {
        const job = uploadJobs[idx];
        if (settled.status === 'fulfilled' && settled.value) {
          uploadedFileDescriptors.push(settled.value);
        } else {
          const reason =
            settled.status === 'rejected'
              ? settled.reason
              : new Error('Google Drive 업로드 결과를 받지 못했습니다.');
          console.error(
            `[saveOrUpdateJobSeeker] Drive upload failed (${job.category} - ${job.name}):`,
            reason
          );
          failedFiles.push({
            name: job.name,
            category: job.category,
            message: extractUploadErrorMessage(reason),
            slot: job.slot,
            itemIndex: job.itemIndex,
          });
        }
      });

      const profileDescriptor = uploadedFileDescriptors.find((d) => d.isProfilePhoto);
      if (profileDescriptor?.driveResult?.id) {
        uploadedPhotoFileId = profileDescriptor.driveResult.id;
        uploadedPhotoUrl = `/api/drive-action?action=GET_IMAGE&fileId=${uploadedPhotoFileId}`;
      } else if (profileDescriptor?.driveResult?.webViewLink) {
        uploadedPhotoUrl = profileDescriptor.driveResult.webViewLink;
      }
    }
  }

  const finalPhotoUrl = uploadedPhotoUrl || initialPhotoUrl;

  // 4. Auto Task Creation, Unified File Linking & Cross-Entity Sync (ALWAYS runs even if some uploads failed)
  if (onProgress) onProgress('업무 연결 중');

  const normCurrentVisa = normalizeVisaType(formData.visaType || '');
  const normDesiredVisa = normalizeVisaType(formData.desiredVisaType || '');

  const hasCurrentVisa = !!normCurrentVisa;
  const hasDesiredVisa = !!normDesiredVisa;

  // Rule:
  // - If current visa and desired visa are the SAME (or if only current visa exists):
  //   Main Task: 근무처 추가·변경
  //   Additional Tasks: []
  // - If current visa and desired visa are DIFFERENT (or if only desired visa exists):
  //   Main Task: 체류자격 변경허가
  //   Additional Tasks: 등록증 재발급, 체류지 변경신고

  const isSameVisa = (hasCurrentVisa && hasDesiredVisa && normCurrentVisa === normDesiredVisa) || (hasCurrentVisa && !hasDesiredVisa);

  const createdTasks: { id: string; content: string; serialNumber: string }[] = [];

  if (hasCurrentVisa || hasDesiredVisa) {
    let mainContent = '';
    let additionalTasks: any[] = [];
    let dupCheckKeyword = '';
    let notifSubText = '';

    if (isSameVisa) {
      // 현재 체류자격과 희망 체류자격이 같거나 현재 체류자격만 입력된 경우 -> 근무처 추가·변경
      mainContent = '근무처 추가·변경';
      additionalTasks = [];
      dupCheckKeyword = '근무처';
      notifSubText = `주업무 '${mainContent}'`;
    } else {
      // 현재 체류자격과 희망 체류자격이 다르거나 희망 체류자격만 입력된 경우 -> 주업무: 체류자격 변경허가, 부업무: 등록증 재발급, 체류지 변경신고
      mainContent = '체류자격 변경허가';
      const nowTs = Date.now();
      additionalTasks = [
        {
          id: `add_1_${nowTs}`,
          type: '출입국(VISA)',
          taskContent: '등록증 재발급',
          targetVisaType: formData.desiredVisaType || '',
          requirements: [],
          requiredDocuments: [],
          checklistProgress: { requirements: [], requiredDocuments: [] },
          description: '구직 등록 연동 추가 업무 (등록증 재발급)'
        },
        {
          id: `add_2_${nowTs}`,
          type: '출입국(VISA)',
          taskContent: '체류지 변경신고',
          targetVisaType: formData.desiredVisaType || '',
          requirements: [],
          requiredDocuments: [],
          checklistProgress: { requirements: [], requiredDocuments: [] },
          description: '구직 등록 연동 추가 업무 (체류지 변경신고)'
        }
      ];
      dupCheckKeyword = '체류자격 변경';
      notifSubText = `주업무 '${mainContent}' (부업무: 등록증 재발급, 체류지 변경신고)`;
    }

    const isDup = await isTaskDuplicate(finalCustomerId, savedSeekerId, dupCheckKeyword);

    if (!isDup) {
      const createdTaskSerial = await generateSerialNumber('출입국(VISA)');
      
      const todayStr = format(new Date(), 'yyyy-MM-dd');
      const descLines = [
        `- 구직 등록 연동 신규 등록 (${todayStr})`,
        `- 성명: ${formData.name}`,
        `- 연락처: ${formData.contact || '없음'}`,
        `- 현재 체류자격: ${formData.visaType || '미입력'}`,
        `- 희망 체류자격: ${formData.desiredVisaType || '미입력'}`,
        `- 주업무: ${mainContent}`,
        additionalTasks.length > 0 ? `- 부업무: ${additionalTasks.map(t => t.taskContent).join(', ')}` : '',
        `- 담당 직원: ${staffName}`
      ].filter(Boolean);

      const sharedFields = getSharedJobSeekerTaskFields({
        ...dataToSave,
        id: savedSeekerId,
        jobSeekerId: savedSeekerId,
        managementNo: finalManagementNo,
        customerId: finalCustomerId,
        passportNumber: formData.passportNumber || '',
        photoUrl: finalPhotoUrl,
      });

      const statusConfig = await getFullStatusConfig();
      const initialTaskStatus = getMatchedTaskStatus(formData.status, statusConfig.mappings, statusConfig.taskStatuses) || 'consultation';

      const newTaskData = {
        ...sharedFields,
        serialNumber: createdTaskSerial,
        customerId: finalCustomerId,
        customerType: 'foreigner' as const,
        isJobSeeker: true,
        jobSeekerId: savedSeekerId,
        foreignJobSeekerId: savedSeekerId,
        managementNo: finalManagementNo,
        targetVisaType: formData.desiredVisaType || '',
        ...(formData.annualIncome ? { annualIncome: String(formData.annualIncome).trim() } : {}),
        ...(formData.annualIncomePrevYear2
          ? { annualIncomePrevYear2: String(formData.annualIncomePrevYear2).trim() }
          : {}),

        type: '출입국(VISA)' as const,
        taskContent: mainContent,
        additionalTasks: additionalTasks,
        status: initialTaskStatus as any,
        contractDate: formData.consultationDate || formData.downPaymentDate || todayStr,
        receptionDate: formData.consultationDate || todayStr,
        totalFee: formData.totalFee || 0,
        downPayment: formData.downPayment || 0,
        downPaymentDate: formData.downPaymentDate || '',
        isDownPaymentPaid: !!formData.downPaymentDate,
        itemizedFees: formData.itemizedFees || [],
        balance: formData.balance || 0,
        balanceDate: formData.balanceDate || '',
        isBalancePaid: !!formData.balanceDate,
        assignedStaffId: isOwnTaskScope() ? (getCurrentStaffUid() || currentUserId || staffId) : staffId,
        assignedStaffName: isOwnTaskScope() ? (currentUserName || staffName) : staffName,
        schedules: formData.schedules || [],
        description: descLines,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        isDeleted: false
      };

      const docRef = await addDoc(collection(db, 'tasks'), removeUndefinedDeep(newTaskData));
      const createdTaskId = docRef.id;

      // Auto create folder for task in Google Drive
      let taskDriveFolderId = '';
      let taskDriveFolderWebViewLink = '';
      let taskDriveFolderName = '';

      if (hasFileChanges && !options?.deferFileUploads) {
        try {
          const taskFolderRes = await ensureTaskFolderInDrive({
            customerId: finalCustomerId,
            taskId: createdTaskId,
            serialNumber: createdTaskSerial,
            taskContent: mainContent,
            customerName: formData.name,
          });
          taskDriveFolderId = taskFolderRes.driveFolderId;
          taskDriveFolderWebViewLink = taskFolderRes.driveFolderWebViewLink;
          taskDriveFolderName = taskFolderRes.driveFolderName;

          await updateDoc(doc(db, "tasks", createdTaskId), {
            driveFolderId: taskDriveFolderId,
            driveFolderWebViewLink: taskDriveFolderWebViewLink,
            driveFolderName: taskDriveFolderName,
          });
        } catch (folderErr) {
          console.error(`Failed to create drive folder for auto-task ${mainContent}:`, folderErr);
        }
      }

      createdTasks.push({
        id: createdTaskId,
        content: mainContent,
        serialNumber: createdTaskSerial
      });

      // Add auto notification (unless caller defers it to background)
      if (!options?.skipAutoTaskNotification) {
        try {
          await addDoc(collection(db, "notifications"), {
            userId: staffId,
            taskId: createdTaskId,
            title: '신규 업무 자동 등록 (구직 외국인 연동)',
            message: `[${formData.name}] 외국인 구직 등록에 따라 ${notifSubText} 신규 업무가 생성되었습니다.`,
            type: 'success',
            isRead: false,
            createdAt: new Date().toISOString(),
          });
        } catch (notifErr) {
          console.error('Notification creation error:', notifErr);
        }
      }
    }
  }

  // Cross-entity synchronization & finalize uploaded file records with resolved mainTaskId
  let mainTaskId = createdTasks[0]?.id || formData.taskId || '';
  let mainTaskContent = createdTasks[0]?.content || formData.taskContent || '';
  let mainTaskSerial = createdTasks[0]?.serialNumber || formData.taskSerialNumber || '';

  if (!mainTaskId) {
    try {
      if (isOwnTaskScope()) {
        const ownTasks = await fetchOwnTasksForCurrentUser();
        const bySeeker = ownTasks.find(
          ({ data }) => (data as any).jobSeekerId === savedSeekerId || (data as any).foreignJobSeekerId === savedSeekerId
        );
        const byMgmt = !bySeeker && finalManagementNo
          ? ownTasks.find(({ data }) => (data as any).managementNo === finalManagementNo)
          : undefined;
        const matched = bySeeker || byMgmt;
        if (matched) {
          mainTaskId = matched.id;
          mainTaskContent = (matched.data as any).content || matched.data.taskContent || '';
          mainTaskSerial = matched.data.serialNumber || '';
        }
      } else {
        const qT = query(collection(db, 'tasks'), where('jobSeekerId', '==', savedSeekerId));
        const snapT = await getDocs(qT);
        if (!snapT.empty) {
          mainTaskId = snapT.docs[0].id;
          mainTaskContent = snapT.docs[0].data().content || '';
          mainTaskSerial = snapT.docs[0].data().serialNumber || '';
        } else if (finalManagementNo) {
          const qM = query(collection(db, 'tasks'), where('managementNo', '==', finalManagementNo));
          const snapM = await getDocs(qM);
          if (!snapM.empty) {
            mainTaskId = snapM.docs[0].id;
            mainTaskContent = snapM.docs[0].data().content || '';
            mainTaskSerial = snapM.docs[0].data().serialNumber || '';
          }
        }
      }
    } catch (findErr) {
      console.warn('Error finding linked task in saveOrUpdateJobSeeker:', findErr);
    }
  }

  // Register unified file records per-file (catching each failure independently so remaining files continue)
  let profilePhotoRecorded = false;
  if (uploadedFileDescriptors.length > 0) {
    const nowIso = new Date().toISOString();
    const recordResults = await Promise.allSettled(
      uploadedFileDescriptors.map(async (desc) => {
        const { fileScope, scopeKey } = getUploadFileScopeAndKey(
          desc.category,
          desc.scopeFileName,
          { customerId: finalCustomerId, jobSeekerId: savedSeekerId, taskId: mainTaskId }
        );

        await addUnifiedFile(
          {
            customerId: finalCustomerId,
            taskId: mainTaskId,
            managementNo: finalManagementNo,
            jobSeekerId: savedSeekerId,
            driveFileId: desc.driveResult.id,
            driveFolderId: desc.targetFolderId,
            webViewLink: desc.driveResult.webViewLink || '',
            data: desc.driveResult.webViewLink || '',
            category: desc.category,
            name: desc.name,
            size: desc.size,
            type: desc.type,
            uploadedById: currentUserId,
            uploadedByName: currentUserName,
            uploadedAt: nowIso,
            fileScope,
            scopeKey,
          },
          {
            uid: currentUserId,
            displayName: currentUserName,
          }
        );

        // Trash previous replaced files only after the new record succeeded
        for (const oldFile of desc.oldFilesToTrash) {
          if (oldFile && oldFile.id) {
            try {
              await removeUnifiedFile(oldFile.id);
            } catch (trashErr) {
              console.warn(`Failed to trash previous ${desc.category} file:`, trashErr);
            }
          }
        }

        return desc;
      })
    );

    recordResults.forEach((settled, idx) => {
      const desc = uploadedFileDescriptors[idx];
      if (settled.status === 'fulfilled') {
        if (desc.isProfilePhoto) {
          profilePhotoRecorded = true;
        }
      } else {
        console.error(
          `[saveOrUpdateJobSeeker] addUnifiedFile failed (${desc.category} - ${desc.originalName}):`,
          settled.reason
        );
        failedFiles.push({
          name: desc.originalName,
          category: desc.category,
          message: extractUploadErrorMessage(settled.reason),
          slot: desc.slot,
          itemIndex: desc.itemIndex,
        });
      }
    });

    if (uploadedPhotoUrl && profilePhotoRecorded) {
      const profilePhotoPayload = {
        photoUrl: uploadedPhotoUrl,
        profilePhotoUrl: uploadedPhotoUrl,
        ...(uploadedPhotoFileId ? { profilePhotoFileId: uploadedPhotoFileId } : {}),
        profilePhotoUpdatedAt: Date.now(),
      };
      const photoUpdates: Promise<any>[] = [
        updateDoc(doc(db, 'foreign_job_seekers', savedSeekerId), profilePhotoPayload),
      ];
      if (finalCustomerId) {
        photoUpdates.push(
          updateDoc(doc(db, 'customers', finalCustomerId), profilePhotoPayload)
        );
      }
      if (mainTaskId) {
        const wasCreatedHere = createdTasks.some((t) => t.id === mainTaskId);
        if (isOwnTaskScope() && !wasCreatedHere) {
          photoUpdates.push(
            callEntitySyncApi('SYNC_JOB_SEEKER_TO_TASKS', {
              mode: 'photoOnly',
              seekerId: savedSeekerId,
              photoUrl: uploadedPhotoUrl,
              seekerData: {
                id: savedSeekerId,
                taskId: mainTaskId,
                customerId: finalCustomerId,
                managementNo: finalManagementNo,
                photoUrl: uploadedPhotoUrl,
              },
            })
          );
        } else {
          photoUpdates.push(
            updateDoc(doc(db, 'tasks', mainTaskId), {
              customerPhotoUrl: uploadedPhotoUrl,
              photoUrl: uploadedPhotoUrl,
            })
          );
        }
      }
      await Promise.allSettled(photoUpdates);
    }
  }

  const syncPayload = {
    ...dataToSave,
    photoUrl: profilePhotoRecorded ? uploadedPhotoUrl : initialPhotoUrl,
    id: savedSeekerId,
    customerId: finalCustomerId,
    managementNo: finalManagementNo,
    taskId: mainTaskId,
    taskSerialNumber: mainTaskSerial,
    taskContent: mainTaskContent,
    name: formData.name,
    totalFee: formData.totalFee || 0,
    downPayment: formData.downPayment || 0,
    downPaymentDate: formData.downPaymentDate || '',
    downPaymentDateChanged: Boolean(formData.downPaymentDateChanged),
    downPaymentClearAction: formData.downPaymentClearAction,
    clearedDownPaymentDate: formData.clearedDownPaymentDate || '',
    isDownPaymentPaid: !!formData.downPaymentDate,
    balance: formData.balance || 0,
    balanceDate: formData.balanceDate || '',
    isBalancePaid: !!formData.balanceDate,
    itemizedFees: formData.itemizedFees || [],
    schedules: formData.schedules || [],
    ...(options?.sharedPersonSyncMeta ? { sharedPersonSyncMeta: options.sharedPersonSyncMeta } : {}),
  };

  if (options?.skipCrossEntitySync) {
    if (mainTaskId && !formData.taskId) {
      try {
        await updateDoc(doc(db, 'foreign_job_seekers', savedSeekerId), {
          taskId: mainTaskId,
          taskSerialNumber: mainTaskSerial,
          taskContent: mainTaskContent,
        });
      } catch (linkErr) {
        console.warn('Failed to backlink mainTaskId on seeker:', linkErr);
      }
    }
  } else {
    try {
      await syncJobSeekerToTasks(savedSeekerId, syncPayload);
      await syncFromJobSeeker(syncPayload, { skipCustomerSync: true });

      // Update the record with linked main task info if newly created or newly discovered
      if (mainTaskId && !formData.taskId) {
        await updateDoc(doc(db, 'foreign_job_seekers', savedSeekerId), {
          taskId: mainTaskId,
          taskSerialNumber: mainTaskSerial,
          taskContent: mainTaskContent
        });
      }
    } catch (syncErr) {
      console.error('Cross-entity synchronization failed:', syncErr);
    }
  }

  if (options?.onByteProgress && !options?.deferFileUploads) {
    options.onByteProgress(100);
  }

  return {
    savedSeekerId,
    customerId: finalCustomerId,
    managementNo: finalManagementNo,
    isManagementNoChanged: mgmtResolution.isChanged,
    originalManagementNo: mgmtResolution.originalNo,
    createdTasks,
    mainTaskId,
    mainTaskSerial,
    mainTaskContent,
    driveFolderInfo,
    failedFiles,
  };
};

export interface UploadCustomerStandardFileParams {
  file: File;
  category: '여권' | '외국인등록증';
  customerId: string;
  customerName: string;
  customerNameKor?: string;
  customerContact?: string;
  taskId?: string;
  jobSeekerId?: string;
  managementNo?: string;
  currentUserId: string;
  currentUserName: string;
  folderCache?: SaveFolderCache;
  onProgress?: (percent: number) => void;
}

/**
 * Uploads or replaces a customer-scoped standard document ('여권' | '외국인등록증')
 * into the customer's Google Drive common folder using the same filename and replacement
 * convention as uploadOrReplaceStandardFile.
 */
export const uploadOrReplaceCustomerStandardFile = async (
  params: UploadCustomerStandardFileParams
) => {
  const {
    file,
    category,
    customerId,
    customerName,
    customerNameKor,
    customerContact,
    taskId = '',
    jobSeekerId = '',
    managementNo = '',
    currentUserId,
    currentUserName,
    folderCache,
    onProgress,
  } = params;

  const trimmedCustomerId = (customerId || '').trim();
  if (!trimmedCustomerId) {
    throw new Error('고객 정보가 확정되지 않아 파일을 업로드할 수 없습니다.');
  }

  // 1. Resolve customer's Google Drive common folder (cached per save)
  const custFolderRes = await ensureCustomerFolderCached(folderCache, trimmedCustomerId, {
    name: customerName,
    nameKor: customerNameKor,
    contact: customerContact,
  });
  const targetFolderId = custFolderRes?.subfolders?.common || custFolderRes?.folderId || '';
  if (!targetFolderId) {
    throw new Error('고객 Google Drive 공통 폴더를 준비하지 못했습니다.');
  }

  // 2. Apply the exact same filename rule as uploadOrReplaceStandardFile
  const ext = file.name.includes('.') ? file.name.split('.').pop() : '';
  const eng = (customerName || '').trim();
  const kor = (customerNameKor || '').trim();
  const personName = eng && kor ? `${eng}(${kor})` : (eng || kor || '외국인');
  const docLabel = category === '여권' ? '여권' : '외국인등록증';
  const customFileName = ext ? `${personName}_${docLabel}.${ext}` : `${personName}_${docLabel}`;
  const renamedFile = new File([file], customFileName, { type: file.type });

  // 3. Upload to Google Drive first so any upload failure preserves existing files
  const driveResult = await uploadFileToDrive(
    renamedFile,
    '공통서류',
    (customerName || customerNameKor || '고객').trim(),
    onProgress,
    undefined,
    undefined,
    targetFolderId
  );
  if (!driveResult?.id) {
    throw new Error('Google Drive 업로드 결과를 받지 못했습니다.');
  }

  // 4. Replace existing same-category files in CUSTOMER scope (keeping existing history behavior)
  try {
    const existingSnap = await getDocs(
      query(collection(db, 'task_files'), where('scopeKey', '==', `CUSTOMER:${trimmedCustomerId}`))
    );
    const oldFiles = existingSnap.docs
      .map((d) => ({ id: d.id, ...(d.data() as any) }))
      .filter((f) => {
        if (f.id === driveResult.id || f.driveFileId === driveResult.id) return false;
        if (category === '외국인등록증') {
          return (
            f.category === '외국인등록증' ||
            f.category === '외국인등록증_앞면' ||
            f.category === '외국인등록증_뒷면'
          );
        }
        return f.category === category || f.category === '여권 사본' || f.category === '여권사본';
      });

    for (const oldFile of oldFiles) {
      if (oldFile && oldFile.id) {
        try {
          await removeUnifiedFile(oldFile.id);
        } catch (trashErr) {
          console.warn(`Failed to trash previous ${category} file:`, trashErr);
        }
      }
    }
  } catch (findOldErr) {
    console.warn(`Failed to query existing ${category} files for replacement:`, findOldErr);
  }

  // 5. Register unified file metadata (CUSTOMER scope -> automatically syncs customer_documents)
  const { fileScope, scopeKey } = getUploadFileScopeAndKey(
    category,
    renamedFile.name,
    { customerId: trimmedCustomerId, jobSeekerId, taskId }
  );

  const nowIso = new Date().toISOString();
  const createdRecord = await addUnifiedFile(
    {
      customerId: trimmedCustomerId,
      taskId,
      managementNo,
      jobSeekerId,
      driveFileId: driveResult.id,
      driveFolderId: targetFolderId,
      webViewLink: driveResult.webViewLink || '',
      data: driveResult.webViewLink || '',
      category,
      name: renamedFile.name,
      size: renamedFile.size,
      type: renamedFile.type,
      uploadedById: currentUserId,
      uploadedByName: currentUserName,
      uploadedAt: nowIso,
      fileScope,
      scopeKey,
    },
    {
      uid: currentUserId,
      displayName: currentUserName,
    }
  );

  return { driveResult, createdRecord };
};

