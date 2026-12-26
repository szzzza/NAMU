import { db } from '../firebase';
import { collection, query, where, getDocs, doc, getDoc, addDoc, deleteDoc, onSnapshot, updateDoc, writeBatch, setDoc } from 'firebase/firestore';
import { trashDriveFile, listDriveFolder, uploadFileToDrive, DriveFileInfo } from './googleApiService';
import { firestoreReadManager } from './firestoreReadManager';
import { callEntitySyncApi } from './entitySyncApiClient';
import { fetchOwnTasksForCurrentUser, isOwnTaskScope } from '../utils/scopedFirestoreQuery';

export interface UnifiedFileRecord {
  id: string;
  customerId?: string;
  jobSeekerId?: string;
  foreignJobSeekerId?: string;
  taskId?: string;
  managementNo?: string;
  category?: string;
  name: string;
  size?: number;
  type?: string;
  data?: string;
  driveFileId?: string;
  driveFolderId?: string;
  webViewLink?: string;
  uploadedById?: string;
  uploadedByName?: string;
  uploadedAt?: string;
  fileScope?: 'CUSTOMER' | 'JOB_SEEKER' | 'TASK';
  scopeKey?: string;
  syncStatus?: 'SYNCED' | 'PENDING_DELETE' | 'ERROR' | 'MISSING' | 'NEEDS_REVIEW';
  isDriveMissing?: boolean;
  lastSyncError?: string;
  lastSyncAttemptAt?: string;
  templateId?: string;
  versionId?: string;
  templateTitle?: string;
  activeVersionNumber?: number;
  metadata?: Record<string, any>;
  [key: string]: any;
}

export interface FileEntityLinks {
  customerId?: string;
  jobSeekerId?: string;
  taskId?: string;
  managementNo?: string;
}

export interface UnifiedFilePayload {
  name: string;
  size: number;
  type: string;
  data?: string;
  driveFileId?: string;
  driveFolderId?: string;
  webViewLink?: string;
  category?: string;
  uploadedById?: string;
  uploadedByName?: string;
  uploadedAt?: string;
  fileScope?: 'CUSTOMER' | 'JOB_SEEKER' | 'TASK';
  scopeKey?: string;
  syncStatus?: 'SYNCED' | 'PENDING_DELETE' | 'ERROR' | 'MISSING' | 'NEEDS_REVIEW';
  isDriveMissing?: boolean;
  lastSyncError?: string;
  lastSyncAttemptAt?: string;
  templateId?: string;
  versionId?: string;
  templateTitle?: string;
  activeVersionNumber?: number;
  metadata?: Record<string, any>;
  // Link hints
  customerId?: string;
  jobSeekerId?: string;
  foreignJobSeekerId?: string;
  taskId?: string;
  managementNo?: string;
  customerName?: string;
  registrationNumber?: string;
  // When true, addUnifiedFile will NOT call syncCustomerDocumentReference (caller already created the version)
  skipCustomerDocSync?: boolean;
}

export type CommonDocumentType = 'passport' | 'alien_registration_card' | 'profile_image';

export interface LinkedDocRef {
  customerDocumentId: string;
  version: number;
  linkedAt: string;
  documentSide?: 'front' | 'back';
}

export interface ResolvedCommonDocInfo {
  documentType: CommonDocumentType;
  documentSide?: 'front' | 'back';
}

const COMMON_DOC_EXCLUDED_KEYWORDS = [
  '신청서',
  '신고서',
  '사유서',
  '위임장',
  '확인서',
  '증명서',
  '번역',
];

const ARC_STANDALONE_REGEX = /(?:^|[^a-z])arc(?:$|[^a-z])/i;
const PASSPORT_STANDALONE_REGEX = /(?:^|[^a-z])passport(?:$|[^a-z])/i;
const FRONT_STANDALONE_REGEX = /(?:^|[^a-z])front(?:$|[^a-z])/i;
const BACK_STANDALONE_REGEX = /(?:^|[^a-z])back(?:$|[^a-z])/i;

function hasCommonDocExcludedKeyword(text: string): boolean {
  return COMMON_DOC_EXCLUDED_KEYWORDS.some((kw) => text.includes(kw));
}

function detectArcDocumentSide(text: string): 'front' | 'back' | undefined {
  const lower = text.toLowerCase();
  const isMergedBothSides =
    lower.includes('앞뒤') ||
    lower.includes('합본') ||
    lower.includes('통합') ||
    lower.includes('front_back') ||
    lower.includes('frontback') ||
    lower.includes('front-back');

  if (isMergedBothSides) return undefined;

  if (
    text.includes('앞면') ||
    text.includes('_앞') ||
    FRONT_STANDALONE_REGEX.test(lower)
  ) {
    return 'front';
  }
  if (
    text.includes('뒷면') ||
    text.includes('_뒤') ||
    BACK_STANDALONE_REGEX.test(lower)
  ) {
    return 'back';
  }
  return undefined;
}

/**
 * Resolves whether a category/fileName represents a common customer document.
 * Treats 거소증 / 국내거소신고증 / 영주증 / 영주권 identically to 외국인등록증 (alien_registration_card).
 *
 * Strict rules:
 * - When `category` is specified (and not '기타'), judge strictly by `category` without inspecting `fileName`.
 * - Inspect `fileName` ONLY when `category` is empty or '기타'.
 * - Never classify files/categories containing 신청서/신고서/사유서/위임장/확인서/증명서/번역 as common docs.
 * - Match `arc` only as a standalone word (non-letter boundaries).
 * - Detect front/back side ONLY after confirmed as `alien_registration_card`.
 */
export function resolveCommonDocumentType(
  category?: string,
  fileName?: string
): ResolvedCommonDocInfo | null {
  const cat = (category || '').trim();
  const name = (fileName || '').trim();

  // Case 1: Category is explicitly specified (and not '기타') -> judge ONLY by category
  if (cat && cat !== '기타') {
    if (hasCommonDocExcludedKeyword(cat)) {
      return null;
    }

    const lowerCat = cat.toLowerCase();

    // 1. Profile photo (check before 여권 so 여권사진 is treated as profile_image)
    if (
      cat === '프로필사진' ||
      cat === '프로필 사진' ||
      cat === '표준규격사진' ||
      cat === '여권사진' ||
      cat === '여권 사진' ||
      cat === '사진' ||
      cat.includes('프로필사진') ||
      cat.includes('프로필 사진') ||
      cat.includes('여권사진') ||
      cat.includes('여권 사진') ||
      lowerCat.includes('profile_photo') ||
      lowerCat.includes('profile_image')
    ) {
      return { documentType: 'profile_image' };
    }

    // 2. Passport
    if (
      cat === '여권' ||
      cat === '여권 사본' ||
      cat === '여권사본' ||
      cat.includes('여권') ||
      PASSPORT_STANDALONE_REGEX.test(lowerCat)
    ) {
      return { documentType: 'passport' };
    }

    // 3. Alien registration card (외국인등록증 / 거소증 / 국내거소신고증 / 영주증 / 영주권)
    const isArcCategory =
      cat.includes('외국인등록증') ||
      cat.includes('거소증') ||
      cat.includes('거소신고증') ||
      cat.includes('영주증') ||
      cat.includes('영주권') ||
      lowerCat.includes('alien_registration') ||
      ARC_STANDALONE_REGEX.test(lowerCat);

    if (isArcCategory) {
      return {
        documentType: 'alien_registration_card',
        documentSide: detectArcDocumentSide(cat),
      };
    }

    return null;
  }

  // Case 2: Category is empty or '기타' -> inspect fileName
  if (!name || hasCommonDocExcludedKeyword(name)) {
    return null;
  }

  const lowerName = name.toLowerCase();

  // 1. Profile photo
  if (
    name.includes('프로필사진') ||
    name.includes('프로필 사진') ||
    name.includes('여권사진') ||
    name.includes('여권 사진') ||
    name.includes('표준규격사진') ||
    lowerName.includes('profile_photo') ||
    lowerName.includes('profile_image')
  ) {
    return { documentType: 'profile_image' };
  }

  // 2. Passport
  if (name.includes('여권') || PASSPORT_STANDALONE_REGEX.test(lowerName)) {
    return { documentType: 'passport' };
  }

  // 3. Alien registration card
  const isArcName =
    name.includes('외국인등록증') ||
    name.includes('거소증') ||
    name.includes('거소신고증') ||
    name.includes('영주증') ||
    name.includes('영주권') ||
    lowerName.includes('alien_registration') ||
    ARC_STANDALONE_REGEX.test(lowerName);

  if (isArcName) {
    return {
      documentType: 'alien_registration_card',
      documentSide: detectArcDocumentSide(name),
    };
  }

  return null;
}

/**
 * Centrally determines the standard fileScope and scopeKey based on file properties and entity links.
 */
export function getUploadFileScopeAndKey(
  category: string,
  fileName: string,
  links: { customerId?: string; jobSeekerId?: string; taskId?: string }
): { fileScope: 'CUSTOMER' | 'JOB_SEEKER' | 'TASK'; scopeKey: string } {
  const cat = (category || '').trim();
  const customerId = (links.customerId || '').trim();
  const jobSeekerId = (links.jobSeekerId || '').trim();
  const taskId = (links.taskId || '').trim();

  // 1. CUSTOMER Scope: 프로필사진, 여권, 외국인등록증/거소증/영주증(앞/뒷면 포함), 공통서류 등
  const isCustomerCategory =
    resolveCommonDocumentType(cat, fileName) !== null ||
    cat === '공통서류' ||
    cat.includes('공통서류');

  if (isCustomerCategory && customerId) {
    return {
      fileScope: 'CUSTOMER',
      scopeKey: `CUSTOMER:${customerId}`
    };
  }

  // 2. TASK Scope: 특정 업무에 종속되는 모든 첨부파일 (체크리스트, 신청서, 접수증, 계약서, 영수증 등)
  // 업무 등록 및 관리 모달에서 업로드되는 파일은 taskId에 종속되어야 다른 업무에 누출되지 않음
  if (taskId) {
    return {
      fileScope: 'TASK',
      scopeKey: `TASK:${taskId}`
    };
  }

  // 3. JOB_SEEKER Scope: 구직 외국인 등록 화면에서 직접 업로드된 체크리스트, 이력서, 자기소개서, 자격증 등 (taskId가 없는 경우)
  const name = (fileName || '').trim();
  const isJobSeekerCategory = [
    '체크리스트',
    '구직체크리스트',
    '구직자_체크리스트',
    '구직체크',
    '이력서',
    '자기소개서',
    '자격증',
    '추가첨부파일',
    '구직서류'
  ].includes(cat) || 
  cat.includes('체크리스트') || 
  cat.includes('이력서') || 
  cat.includes('자기소개서') || 
  cat.includes('자격증') || 
  cat.includes('구직') ||
  name.includes('체크리스트') || 
  name.includes('이력서') || 
  name.includes('자기소개서') || 
  name.includes('자격증');

  if (isJobSeekerCategory && jobSeekerId) {
    return {
      fileScope: 'JOB_SEEKER',
      scopeKey: `JOB_SEEKER:${jobSeekerId}`
    };
  }

  // Fallbacks if preferred entity references are absent
  if (jobSeekerId) {
    return {
      fileScope: 'JOB_SEEKER',
      scopeKey: `JOB_SEEKER:${jobSeekerId}`
    };
  }

  if (customerId) {
    return {
      fileScope: 'CUSTOMER',
      scopeKey: `CUSTOMER:${customerId}`
    };
  }

  return {
    fileScope: 'TASK',
    scopeKey: `TASK:${taskId || 'unknown'}`
  };
}

/**
 * Resolves missing links among (customerId, jobSeekerId, taskId, managementNo)
 * using existing Firestore records (tasks, foreign_job_seekers, customers).
 */
export async function resolveFileEntityLinks(hints: FileEntityLinks & {
  foreignJobSeekerId?: string;
  customerName?: string;
  registrationNumber?: string;
}): Promise<Required<FileEntityLinks>> {
  let customerId = hints.customerId || '';
  let jobSeekerId = hints.jobSeekerId || hints.foreignJobSeekerId || '';
  let taskId = hints.taskId || '';
  let managementNo = hints.managementNo || '';

  // 1. Resolve from taskId if available
  if (taskId && (!customerId || !jobSeekerId || !managementNo)) {
    try {
      const taskDoc = await getDoc(doc(db, 'tasks', taskId));
      if (taskDoc.exists()) {
        const tData = taskDoc.data();
        if (!customerId && tData.customerId) customerId = tData.customerId;
        if (!jobSeekerId && (tData.jobSeekerId || tData.foreignJobSeekerId)) {
          jobSeekerId = tData.jobSeekerId || tData.foreignJobSeekerId;
        }
        if (!managementNo && tData.managementNo) managementNo = tData.managementNo;
      }
    } catch (e: any) {
      if (e?.code !== 'permission-denied') {
        console.warn('resolveFileEntityLinks: Failed to fetch task', e);
      }
    }
  }

  // 2. Resolve from jobSeekerId if available
  if (jobSeekerId && (!customerId || !managementNo || !taskId)) {
    try {
      const seekerDoc = await getDoc(doc(db, 'foreign_job_seekers', jobSeekerId));
      if (seekerDoc.exists()) {
        const sData = seekerDoc.data();
        if (!customerId && sData.customerId) customerId = sData.customerId;
        if (!managementNo && sData.managementNo) managementNo = sData.managementNo;
        if (!taskId && sData.taskId) taskId = sData.taskId;
      }
    } catch (e) {
      console.warn('resolveFileEntityLinks: Failed to fetch seeker', e);
    }
  }

  // 3. Resolve from managementNo if available
  if (managementNo && (!jobSeekerId || !customerId || !taskId)) {
    try {
      if (!jobSeekerId || !customerId) {
        const qSeeker = query(collection(db, 'foreign_job_seekers'), where('managementNo', '==', managementNo));
        const snapSeeker = await getDocs(qSeeker);
        if (!snapSeeker.empty) {
          const sDoc = snapSeeker.docs[0];
          const sData = sDoc.data();
          if (!jobSeekerId) jobSeekerId = sDoc.id;
          if (!customerId && sData.customerId) customerId = sData.customerId;
        }
      }
    } catch (e) {
      console.warn('resolveFileEntityLinks: Failed to fetch by managementNo', e);
    }
  }

  // 4. Resolve from customerId if jobSeekerId/managementNo missing
  if (customerId && (!jobSeekerId || !managementNo)) {
    try {
      const qSeeker = query(collection(db, 'foreign_job_seekers'), where('customerId', '==', customerId));
      const snapSeeker = await getDocs(qSeeker);
      if (snapSeeker.docs.length === 1) { // Only if unambiguous single seeker
        const sDoc = snapSeeker.docs[0];
        const sData = sDoc.data();
        if (!jobSeekerId) jobSeekerId = sDoc.id;
        if (!managementNo && sData.managementNo) managementNo = sData.managementNo;
      }
    } catch (e) {
      console.warn('resolveFileEntityLinks: Failed to fetch by customerId', e);
    }
  }

  // 5. Fallback resolve by registrationNumber if provided
  if (hints.registrationNumber && (!jobSeekerId || !customerId || !taskId || !managementNo)) {
    const regNum = hints.registrationNumber.trim();
    if (regNum) {
      try {
        if (!jobSeekerId || !customerId || !managementNo) {
          const qSeeker = query(collection(db, 'foreign_job_seekers'), where('registrationNumber', '==', regNum));
          const snapSeeker = await getDocs(qSeeker);
          if (!snapSeeker.empty) {
            const sDoc = snapSeeker.docs[0];
            const sData = sDoc.data();
            if (!jobSeekerId) jobSeekerId = sDoc.id;
            if (!customerId && sData.customerId) customerId = sData.customerId;
            if (!managementNo && sData.managementNo) managementNo = sData.managementNo;
            if (!taskId && sData.taskId) taskId = sData.taskId;
          }
        }
      } catch (e) {
        console.warn('resolveFileEntityLinks: Failed to fetch by registrationNumber', e);
      }
    }
  }

  return {
    customerId,
    jobSeekerId,
    taskId,
    managementNo,
  };
}

/**
 * Creates a master task_files record with normalized and complete entity links.
 */
export async function createUnifiedFileRecord(payload: UnifiedFilePayload) {
  const resolvedLinks = await resolveFileEntityLinks({
    customerId: payload.customerId,
    jobSeekerId: payload.jobSeekerId || payload.foreignJobSeekerId,
    taskId: payload.taskId,
    managementNo: payload.managementNo,
    customerName: payload.customerName,
    registrationNumber: payload.registrationNumber
  });

  const { fileScope, scopeKey } = getUploadFileScopeAndKey(
    payload.category || '기타',
    payload.name || '',
    {
      customerId: resolvedLinks.customerId,
      jobSeekerId: resolvedLinks.jobSeekerId,
      taskId: resolvedLinks.taskId
    }
  );

  const record = {
    customerId: resolvedLinks.customerId,
    jobSeekerId: resolvedLinks.jobSeekerId, // Unified key name
    taskId: resolvedLinks.taskId,
    managementNo: resolvedLinks.managementNo,
    name: payload.name,
    size: payload.size || 0,
    type: payload.type || 'application/octet-stream',
    data: payload.data || payload.webViewLink || '',
    driveFileId: payload.driveFileId || '',
    driveFolderId: payload.driveFolderId || '',
    webViewLink: payload.webViewLink || '',
    category: payload.category || '기타',
    uploadedById: payload.uploadedById || '',
    uploadedByName: payload.uploadedByName || '',
    uploadedAt: payload.uploadedAt || new Date().toISOString(),
    fileScope: payload.fileScope || fileScope,
    scopeKey: payload.scopeKey || scopeKey
  };

  const docRef = await addDoc(collection(db, 'task_files'), record);
  return { id: docRef.id, ...record };
}

/**
 * Safely trashes a file on Google Drive (using trashed=true) and deletes the task_files record.
 */
export async function trashUnifiedFile(fileId: string, driveFileId?: string) {
  let targetDriveFileId = driveFileId;

  if (!targetDriveFileId) {
    try {
      const fileDoc = await getDoc(doc(db, 'task_files', fileId));
      if (fileDoc.exists()) {
        targetDriveFileId = fileDoc.data().driveFileId;
      }
    } catch (e) {
      console.warn('trashUnifiedFile: Could not fetch task_files document', e);
    }
  }

  if (targetDriveFileId) {
    try {
      await trashDriveFile(targetDriveFileId);
    } catch (e) {
      console.error('trashUnifiedFile: Drive trash failed', e);
    }
  }

  await deleteDoc(doc(db, 'task_files', fileId));
  return true;
}

export interface TaskLinkCandidate {
  id: string;
  createdAt?: string;
  status?: string;
  deleted?: boolean;
  isDeleted?: boolean;
  linkedDocuments?: Record<string, any>;
}

export interface PrevCurrentDocSet {
  single?: LinkedDocRef;
  front?: LinkedDocRef;
  back?: LinkedDocRef;
}

export interface ComputedTaskLinkAction {
  taskId: string;
  action: 'update_new' | 'pin_previous' | 'skip_completed' | 'keep_existing';
  nextLinkedDocuments?: Record<string, any>;
}

function parseTaskCreatedAtMs(value?: string): number | null {
  if (!value || typeof value !== 'string') return null;
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function buildPrevLinkedEntry(
  documentType: CommonDocumentType,
  prevCurrentDocs: PrevCurrentDocSet
): Record<string, any> | null {
  if (documentType === 'alien_registration_card') {
    if (prevCurrentDocs.front && prevCurrentDocs.back) {
      const latest =
        prevCurrentDocs.back.linkedAt >= prevCurrentDocs.front.linkedAt
          ? prevCurrentDocs.back
          : prevCurrentDocs.front;
      return {
        customerDocumentId: latest.customerDocumentId,
        version: latest.version,
        linkedAt: latest.linkedAt,
        front: { ...prevCurrentDocs.front, documentSide: 'front' },
        back: { ...prevCurrentDocs.back, documentSide: 'back' },
      };
    }
    if (prevCurrentDocs.front) {
      return {
        ...prevCurrentDocs.front,
        documentSide: 'front',
        front: { ...prevCurrentDocs.front, documentSide: 'front' },
      };
    }
    if (prevCurrentDocs.back) {
      return {
        ...prevCurrentDocs.back,
        documentSide: 'back',
        back: { ...prevCurrentDocs.back, documentSide: 'back' },
      };
    }
    if (prevCurrentDocs.single) {
      return {
        customerDocumentId: prevCurrentDocs.single.customerDocumentId,
        version: prevCurrentDocs.single.version,
        linkedAt: prevCurrentDocs.single.linkedAt,
      };
    }
    return null;
  }

  const ref = prevCurrentDocs.single;
  if (!ref) return null;
  return {
    customerDocumentId: ref.customerDocumentId,
    version: ref.version,
    linkedAt: ref.linkedAt,
  };
}

export function buildNewLinkedDocEntry(
  documentType: CommonDocumentType,
  existingEntry: any,
  newDoc: LinkedDocRef,
  documentSide?: 'front' | 'back'
): Record<string, any> {
  if (documentType === 'alien_registration_card' && documentSide) {
    const oppositeSide: 'front' | 'back' = documentSide === 'front' ? 'back' : 'front';
    const nextEntry: Record<string, any> = {
      customerDocumentId: newDoc.customerDocumentId,
      version: newDoc.version,
      linkedAt: newDoc.linkedAt,
      documentSide,
      [documentSide]: {
        customerDocumentId: newDoc.customerDocumentId,
        version: newDoc.version,
        linkedAt: newDoc.linkedAt,
        documentSide,
      },
    };
    if (existingEntry && existingEntry[oppositeSide]?.customerDocumentId) {
      nextEntry[oppositeSide] = {
        ...existingEntry[oppositeSide],
        documentSide: oppositeSide,
      };
    }
    return nextEntry;
  }

  return {
    customerDocumentId: newDoc.customerDocumentId,
    version: newDoc.version,
    linkedAt: newDoc.linkedAt,
  };
}

export interface CommonDocSourceMap {
  passport?: { id: string; version?: number; uploadedAt?: string } | null;
  profile_image?: { id: string; version?: number; uploadedAt?: string } | null;
  alien_registration_card?: { id: string; version?: number; uploadedAt?: string; documentSide?: 'front' | 'back' } | null;
  alien_registration_card_back?: { id: string; version?: number; uploadedAt?: string; documentSide?: 'front' | 'back' } | null;
}

function buildLinkedDocsFromSource(source?: CommonDocSourceMap): Record<string, any> {
  const result: Record<string, any> = {};
  if (!source) return result;
  const nowIso = new Date().toISOString();

  if (source.passport?.id) {
    result.passport = {
      customerDocumentId: source.passport.id,
      version: source.passport.version ?? 1,
      linkedAt: source.passport.uploadedAt || nowIso,
    };
  }
  if (source.profile_image?.id) {
    result.profile_image = {
      customerDocumentId: source.profile_image.id,
      version: source.profile_image.version ?? 1,
      linkedAt: source.profile_image.uploadedAt || nowIso,
    };
  }

  const arcFront = source.alien_registration_card;
  const arcBack = source.alien_registration_card_back;
  if (arcFront?.id && arcBack?.id) {
    const latest =
      (arcBack.uploadedAt || '') >= (arcFront.uploadedAt || '') ? arcBack : arcFront;
    result.alien_registration_card = {
      customerDocumentId: latest.id,
      version: latest.version ?? 1,
      linkedAt: latest.uploadedAt || nowIso,
      front: {
        customerDocumentId: arcFront.id,
        version: arcFront.version ?? 1,
        linkedAt: arcFront.uploadedAt || nowIso,
        documentSide: 'front',
      },
      back: {
        customerDocumentId: arcBack.id,
        version: arcBack.version ?? 1,
        linkedAt: arcBack.uploadedAt || nowIso,
        documentSide: 'back',
      },
    };
  } else if (arcFront?.id || arcBack?.id) {
    const arcDoc = (arcFront?.id ? arcFront : arcBack)!;
    const side = arcDoc.documentSide;
    result.alien_registration_card = {
      customerDocumentId: arcDoc.id,
      version: arcDoc.version ?? 1,
      linkedAt: arcDoc.uploadedAt || nowIso,
      ...(side
        ? {
            documentSide: side,
            [side]: {
              customerDocumentId: arcDoc.id,
              version: arcDoc.version ?? 1,
              linkedAt: arcDoc.uploadedAt || nowIso,
              documentSide: side,
            },
          }
        : {}),
    };
  }

  return result;
}

/**
 * Builds the `linkedDocuments` payload when saving a task:
 * - For an EXISTING task: preserves `existingLinkedDocuments` as-is and fills ONLY empty doc types from `effectiveCommonDocs`.
 * - For a NEW task: links the customer's latest active documents (`latestCustomerDocs`).
 */
export function buildTaskLinkedDocumentsForSave(params: {
  isExistingTask: boolean;
  existingLinkedDocuments?: Record<string, any> | null;
  effectiveCommonDocs?: CommonDocSourceMap;
  latestCustomerDocs?: CommonDocSourceMap;
}): Record<string, any> {
  const { isExistingTask, existingLinkedDocuments, effectiveCommonDocs, latestCustomerDocs } = params;

  if (!isExistingTask) {
    return buildLinkedDocsFromSource(latestCustomerDocs);
  }

  const result: Record<string, any> = existingLinkedDocuments
    ? JSON.parse(JSON.stringify(existingLinkedDocuments))
    : {};
  const fallback = buildLinkedDocsFromSource(effectiveCommonDocs);

  if (!result.passport?.customerDocumentId && fallback.passport) {
    result.passport = fallback.passport;
  }
  if (!result.profile_image?.customerDocumentId && fallback.profile_image) {
    result.profile_image = fallback.profile_image;
  }
  const hasExistingArc = Boolean(
    result.alien_registration_card?.customerDocumentId ||
      result.alien_registration_card?.front?.customerDocumentId ||
      result.alien_registration_card?.back?.customerDocumentId
  );
  if (!hasExistingArc && fallback.alien_registration_card) {
    result.alien_registration_card = fallback.alien_registration_card;
  }

  return result;
}

/**
 * Pure planner for task-scoped common document versioning.
 * Rules:
 * - If uploadingTaskId is provided:
 *   - Uploading task itself ALWAYS updates to newDoc (even if status === 'completion').
 *   - Later non-completed tasks (createdAt > uploadingTask.createdAt) update to newDoc.
 *   - Earlier tasks keep their previous version; if linkedDocuments[documentType] is empty, pin prevCurrentDocs.
 *   - Completed tasks (other than uploading task) are never switched to newDoc (if empty, pin prevCurrentDocs to preserve pre-upload view).
 * - If uploadingTaskId is omitted (e.g. CustomerList upload):
 *   - NO existing task is switched to newDoc.
 *   - Any existing task whose linkedDocuments[documentType] is empty is pinned to prevCurrentDocs.
 */
export function computeTaskLinkActions(params: {
  tasks: TaskLinkCandidate[];
  uploadingTaskId?: string;
  documentType: CommonDocumentType;
  documentSide?: 'front' | 'back';
  newDoc: LinkedDocRef;
  prevCurrentDocs: PrevCurrentDocSet;
}): ComputedTaskLinkAction[] {
  const { tasks, uploadingTaskId, documentType, documentSide, newDoc, prevCurrentDocs } = params;
  const uploadingTask = uploadingTaskId ? tasks.find((t) => t.id === uploadingTaskId) : undefined;
  const refTime = uploadingTask ? parseTaskCreatedAtMs(uploadingTask.createdAt) : null;
  const prevEntry = buildPrevLinkedEntry(documentType, prevCurrentDocs);

  const actions: ComputedTaskLinkAction[] = [];

  for (const task of tasks) {
    if (task.deleted || task.isDeleted) continue;

    const existingLinked = task.linkedDocuments || {};
    const existingDocEntry = existingLinked[documentType];
    const hasExistingLink = Boolean(
      existingDocEntry &&
        (existingDocEntry.customerDocumentId ||
          existingDocEntry.front?.customerDocumentId ||
          existingDocEntry.back?.customerDocumentId)
    );

    // No uploadingTaskId (CustomerList upload): keep all existing tasks on their previous version
    if (!uploadingTaskId) {
      if (!hasExistingLink && prevEntry) {
        actions.push({
          taskId: task.id,
          action: 'pin_previous',
          nextLinkedDocuments: {
            ...existingLinked,
            [documentType]: prevEntry,
          },
        });
      } else {
        actions.push({ taskId: task.id, action: 'keep_existing' });
      }
      continue;
    }

    // Uploading task itself: ALWAYS update to new version (even if completed)
    if (task.id === uploadingTaskId) {
      const nextEntry = buildNewLinkedDocEntry(documentType, existingDocEntry, newDoc, documentSide);
      actions.push({
        taskId: task.id,
        action: 'update_new',
        nextLinkedDocuments: {
          ...existingLinked,
          [documentType]: nextEntry,
        },
      });
      continue;
    }

    // Other completed tasks: never switch to newDoc; pin prev if empty so UI keeps previous version
    if (task.status === 'completion') {
      if (!hasExistingLink && prevEntry) {
        actions.push({
          taskId: task.id,
          action: 'pin_previous',
          nextLinkedDocuments: {
            ...existingLinked,
            [documentType]: prevEntry,
          },
        });
      } else {
        actions.push({ taskId: task.id, action: 'skip_completed' });
      }
      continue;
    }

    // Other non-completed tasks: compare createdAt
    const taskTime = parseTaskCreatedAtMs(task.createdAt);
    const isStrictlyLater = refTime !== null && taskTime !== null && taskTime > refTime;

    if (isStrictlyLater) {
      const nextEntry = buildNewLinkedDocEntry(documentType, existingDocEntry, newDoc, documentSide);
      actions.push({
        taskId: task.id,
        action: 'update_new',
        nextLinkedDocuments: {
          ...existingLinked,
          [documentType]: nextEntry,
        },
      });
    } else {
      // Earlier task (or unknown date): keep previous version; pin if empty
      if (!hasExistingLink && prevEntry) {
        actions.push({
          taskId: task.id,
          action: 'pin_previous',
          nextLinkedDocuments: {
            ...existingLinked,
            [documentType]: prevEntry,
          },
        });
      } else {
        actions.push({ taskId: task.id, action: 'keep_existing' });
      }
    }
  }

  return actions;
}

/**
 * Counts how many other non-deleted tasks reference a given customerDocumentId in linkedDocuments.
 * Used to warn staff before manually deleting a shared common document.
 */
export async function countOtherTasksUsingDocument(params: {
  customerId?: string;
  customerDocumentId?: string;
  driveFileId?: string;
  excludeTaskId?: string;
}): Promise<{ count: number; taskTitles: string[]; taskIds: string[] }> {
  const { customerId, customerDocumentId, driveFileId, excludeTaskId } = params;
  if (!customerId) return { count: 0, taskTitles: [], taskIds: [] };

  try {
    const targetDocIds = new Set<string>();
    if (customerDocumentId) targetDocIds.add(customerDocumentId);

    if (driveFileId) {
      const qDocs = query(
        collection(db, 'customer_documents'),
        where('customerId', '==', customerId),
        where('driveFileId', '==', driveFileId)
      );
      const snapDocs = await getDocs(qDocs);
      snapDocs.docs.forEach((d) => targetDocIds.add(d.id));
    }

    if (targetDocIds.size === 0) return { count: 0, taskTitles: [], taskIds: [] };

    if (isOwnTaskScope()) {
      try {
        const apiRes = await callEntitySyncApi<{
          ok: boolean;
          count: number;
          taskTitles: string[];
          taskIds: string[];
        }>('COUNT_DOC_LINKED_TASKS', {
          customerId,
          customerDocumentId,
          driveFileId,
          excludeTaskId,
        });
        return {
          count: Number(apiRes.count) || 0,
          taskTitles: Array.isArray(apiRes.taskTitles) ? apiRes.taskTitles : [],
          taskIds: Array.isArray(apiRes.taskIds) ? apiRes.taskIds : [],
        };
      } catch (apiErr) {
        console.warn('countOtherTasksUsingDocument API fallback to own tasks:', apiErr);
      }

      const ownTasks = await fetchOwnTasksForCurrentUser();
      const taskIds: string[] = [];
      const taskTitles: string[] = [];
      for (const { id: tId, data } of ownTasks) {
        if (data.customerId !== customerId) continue;
        if (excludeTaskId && tId === excludeTaskId) continue;
        if ((data as any).deleted || data.isDeleted) continue;

        const linked: any = (data as any).linkedDocuments || {};
        const referencedIds: string[] = [
          linked.passport?.customerDocumentId,
          linked.profile_image?.customerDocumentId,
          linked.alien_registration_card?.customerDocumentId,
          linked.alien_registration_card?.front?.customerDocumentId,
          linked.alien_registration_card?.back?.customerDocumentId,
        ].filter(Boolean);

        if (referencedIds.some((id) => targetDocIds.has(id))) {
          taskIds.push(tId);
          taskTitles.push(
            String(data.serialNumber || (data as any).managementNo || data.taskContent || tId)
          );
        }
      }
      return { count: taskIds.length, taskTitles, taskIds };
    }

    const qTasks = query(collection(db, 'tasks'), where('customerId', '==', customerId));
    const snapTasks = await getDocs(qTasks);

    const taskIds: string[] = [];
    const taskTitles: string[] = [];

    for (const tDoc of snapTasks.docs) {
      if (excludeTaskId && tDoc.id === excludeTaskId) continue;
      const data = tDoc.data();
      if (data.deleted || data.isDeleted) continue;

      const linked = data.linkedDocuments || {};
      const referencedIds: string[] = [
        linked.passport?.customerDocumentId,
        linked.profile_image?.customerDocumentId,
        linked.alien_registration_card?.customerDocumentId,
        linked.alien_registration_card?.front?.customerDocumentId,
        linked.alien_registration_card?.back?.customerDocumentId,
      ].filter(Boolean);

      if (referencedIds.some((id) => targetDocIds.has(id))) {
        taskIds.push(tDoc.id);
        const label =
          data.serialNumber ||
          data.managementNo ||
          data.taskContent ||
          data.title ||
          tDoc.id;
        taskTitles.push(String(label));
      }
    }

    return { count: taskIds.length, taskTitles, taskIds };
  } catch (err) {
    console.warn('countOtherTasksUsingDocument error:', err);
    return { count: 0, taskTitles: [], taskIds: [] };
  }
}

/**
 * Updates the customer document's latest profile photo fields (`photoUrl`, `profilePhotoUrl`,
 * `profilePhotoFileId`, `profilePhotoUpdatedAt`).
 * Strictly for `profile_image` only — never call for passport or alien_registration_card.
 */
export async function syncCustomerProfilePhotoFields(
  customerId: string,
  driveFileId: string
): Promise<void> {
  const cleanCustomerId = (customerId || '').trim();
  const cleanFileId = (driveFileId || '').trim();
  if (!cleanCustomerId || !cleanFileId) return;

  const photoUrl = `/api/drive-action?action=GET_IMAGE&fileId=${cleanFileId}`;
  try {
    await updateDoc(doc(db, 'customers', cleanCustomerId), {
      photoUrl,
      profilePhotoUrl: photoUrl,
      profilePhotoFileId: cleanFileId,
      profilePhotoUpdatedAt: Date.now(),
    });
  } catch (err) {
    console.warn('syncCustomerProfilePhotoFields: Failed to update customer profile photo fields:', err);
  }
}

/**
 * Synchronizes customer_documents reference and manages versions & linkedDocuments in tasks
 * using createdAt-based task versioning and side-aware ARC archiving.
 */
export async function syncCustomerDocumentReference(
  customerId: string,
  category: string,
  fileName: string,
  driveFileId: string,
  webViewLink: string,
  size: number,
  mimeType: string,
  uploadedById: string,
  uploadedByName: string,
  taskId?: string,
  explicitSide?: 'front' | 'back'
): Promise<string | null> {
  const resolved = resolveCommonDocumentType(category, fileName);
  if (!resolved) return null;

  const documentType = resolved.documentType;
  const documentSide = explicitSide || resolved.documentSide;

  try {
    const q = query(
      collection(db, 'customer_documents'),
      where('customerId', '==', customerId),
      where('documentType', '==', documentType)
    );
    const snap = await getDocs(q);

    let maxVersion = 0;
    const prevCurrentDocs: PrevCurrentDocSet = {};
    const batch = writeBatch(db);

    for (const docSnap of snap.docs) {
      const data = docSnap.data();
      if (data.status === 'deleted') continue;
      if (data.version && data.version > maxVersion) {
        maxVersion = data.version;
      }

      if (data.isCurrent) {
        const ref: LinkedDocRef = {
          customerDocumentId: docSnap.id,
          version: data.version || 1,
          linkedAt: data.uploadedAt || new Date().toISOString(),
          ...(data.documentSide ? { documentSide: data.documentSide } : {}),
        };
        if (documentType === 'alien_registration_card') {
          if (data.documentSide === 'front') {
            prevCurrentDocs.front = ref;
          } else if (data.documentSide === 'back') {
            prevCurrentDocs.back = ref;
          } else {
            prevCurrentDocs.single = ref;
          }
        } else {
          prevCurrentDocs.single = ref;
        }

        // Side-aware archiving: if uploading one side (front/back) of ARC, keep the opposite side active!
        const shouldArchive =
          documentType !== 'alien_registration_card' ||
          !documentSide ||
          !data.documentSide ||
          data.documentSide === documentSide;

        if (shouldArchive) {
          batch.update(docSnap.ref, {
            isCurrent: false,
            status: 'archived',
            archivedAt: new Date().toISOString(),
          });
        }
      }
    }

    const nextVersion = maxVersion + 1;
    const now = new Date().toISOString();
    const newDocRef = doc(collection(db, 'customer_documents'));

    const newDocData: any = {
      id: newDocRef.id,
      customerId,
      documentType,
      fileName,
      driveFileId,
      webViewLink,
      size,
      mimeType,
      version: nextVersion,
      isCurrent: true,
      status: 'active',
      uploadedById,
      uploadedByName,
      uploadedAt: now,
      ocrData: null,
      ocrStatus: null,
      ocrConfidence: null,
      documentExpiryDate: null,
      lastUsedTaskId: taskId || null,
      lastUsedAt: now,
    };

    if (documentSide) {
      newDocData.documentSide = documentSide;
    }

    batch.set(newDocRef, newDocData);
    await batch.commit();

    console.log(`syncCustomerDocumentReference: Created new customer_documents version ${nextVersion} (id: ${newDocRef.id}, side: ${documentSide || 'single'})`);

    // Keep customer document's latest profile photo fields synced ONLY for profile_image
    // (never for passport or alien_registration_card; task linkedDocuments rules remain unchanged).
    if (documentType === 'profile_image' && driveFileId) {
      await syncCustomerProfilePhotoFields(customerId, driveFileId);
    }

    // Apply createdAt-based task linking & pin earlier empty tasks to previous current version
    const newLinkedDocRef: LinkedDocRef = {
      customerDocumentId: newDocRef.id,
      version: nextVersion,
      linkedAt: now,
      ...(documentSide ? { documentSide } : {}),
    };

    if (isOwnTaskScope()) {
      let syncedViaServer = false;
      try {
        await callEntitySyncApi('SYNC_CUSTOMER_DOC_LINK', {
          customerId,
          uploadingTaskId: taskId?.trim() || undefined,
          documentType,
          documentSide,
          newDoc: newLinkedDocRef,
          prevCurrentDocs,
        });
        syncedViaServer = true;
      } catch (apiErr) {
        console.warn('syncCustomerDocumentReference: server sync failed, falling back to own tasks:', apiErr);
      }

      if (!syncedViaServer) {
        const ownTasks = await fetchOwnTasksForCurrentUser();
        const taskCandidates: TaskLinkCandidate[] = ownTasks
          .filter((t) => t.data.customerId === customerId)
          .map((t) => ({ id: t.id, ...(t.data as any) }));

        const actions = computeTaskLinkActions({
          tasks: taskCandidates,
          uploadingTaskId: taskId?.trim() || undefined,
          documentType,
          documentSide,
          newDoc: newLinkedDocRef,
          prevCurrentDocs,
        });

        for (const action of actions) {
          if ((action.action === 'update_new' || action.action === 'pin_previous') && action.nextLinkedDocuments) {
            await updateDoc(doc(db, 'tasks', action.taskId), { linkedDocuments: action.nextLinkedDocuments });
          }
        }
      }
    } else {
      const tasksQuery = query(collection(db, 'tasks'), where('customerId', '==', customerId));
      const tasksSnap = await getDocs(tasksQuery);

      const taskCandidates: TaskLinkCandidate[] = tasksSnap.docs.map((d) => ({
        id: d.id,
        ...(d.data() as any),
      }));

      const actions = computeTaskLinkActions({
        tasks: taskCandidates,
        uploadingTaskId: taskId?.trim() || undefined,
        documentType,
        documentSide,
        newDoc: newLinkedDocRef,
        prevCurrentDocs,
      });

      const taskRefMap = new Map(tasksSnap.docs.map((d) => [d.id, d.ref]));
      for (const action of actions) {
        if ((action.action === 'update_new' || action.action === 'pin_previous') && action.nextLinkedDocuments) {
          const ref = taskRefMap.get(action.taskId);
          if (ref) {
            await updateDoc(ref, { linkedDocuments: action.nextLinkedDocuments });
            console.log(`syncCustomerDocumentReference: ${action.action} linkedDocuments.${documentType} in task ${action.taskId}`);
          }
        }
      }
    }

    return newDocRef.id;
  } catch (error) {
    console.error('syncCustomerDocumentReference error:', error);
    return null;
  }
}

/**
 * Standardized CUD: Add a unified file record, preventing duplicate driveFileIds and handling CUSTOMER scope syncing.
 */
export async function addUnifiedFile(
  payload: UnifiedFilePayload,
  updaterProfile: { uid: string; displayName: string }
): Promise<UnifiedFileRecord> {
  const resolvedLinks = await resolveFileEntityLinks({
    customerId: payload.customerId,
    jobSeekerId: payload.jobSeekerId || payload.foreignJobSeekerId,
    taskId: payload.taskId,
    managementNo: payload.managementNo,
    customerName: payload.customerName,
    registrationNumber: payload.registrationNumber
  });

  const { fileScope, scopeKey } = getUploadFileScopeAndKey(
    payload.category || '기타',
    payload.name || '',
    {
      customerId: resolvedLinks.customerId,
      jobSeekerId: resolvedLinks.jobSeekerId,
      taskId: resolvedLinks.taskId
    }
  );

  const targetFileScope = payload.fileScope || fileScope;
  const targetScopeKey = payload.scopeKey || scopeKey;

  let docId = '';
  let isExisting = false;

  if (payload.driveFileId) {
    docId = payload.driveFileId; // Deterministic ID based on driveFileId
    const existingDocRef = doc(db, 'task_files', docId);
    const existingSnap = await getDoc(existingDocRef);

    if (existingSnap.exists()) {
      const existingData = existingSnap.data();
      // Conflict detection for scope and scopeKey
      if (existingData.fileScope !== targetFileScope || existingData.scopeKey !== targetScopeKey) {
        const errMsg = `Conflict: Same driveFileId ${payload.driveFileId} but different fileScope (${existingData.fileScope} vs ${targetFileScope}) or scopeKey (${existingData.scopeKey} vs ${targetScopeKey})`;
        console.error(errMsg);
        throw new Error(errMsg);
      }
      isExisting = true;
    }
  }

  // Save to local storage log to prevent orphan drive files if firestore fails
  if (payload.driveFileId) {
    saveOrphanUploadToLocalStorage(payload, updaterProfile);
  }

  try {
    const recordPayload: any = {
      customerId: resolvedLinks.customerId || '',
      jobSeekerId: resolvedLinks.jobSeekerId || '',
      taskId: resolvedLinks.taskId || '',
      managementNo: resolvedLinks.managementNo || '',
      name: payload.name,
      size: payload.size || 0,
      type: payload.type || 'application/octet-stream',
      data: payload.data || payload.webViewLink || '',
      driveFileId: payload.driveFileId || '',
      driveFolderId: payload.driveFolderId || '',
      webViewLink: payload.webViewLink || '',
      category: payload.category || '기타',
      uploadedById: updaterProfile.uid || payload.uploadedById || '',
      uploadedByName: updaterProfile.displayName || payload.uploadedByName || '',
      uploadedAt: payload.uploadedAt || new Date().toISOString(),
      fileScope: targetFileScope,
      scopeKey: targetScopeKey,
      syncStatus: payload.syncStatus || 'SYNCED',
      lastSyncAttemptAt: payload.lastSyncAttemptAt || new Date().toISOString(),
      templateId: payload.templateId || '',
      versionId: payload.versionId || '',
      templateTitle: payload.templateTitle || '',
      activeVersionNumber: payload.activeVersionNumber !== undefined ? payload.activeVersionNumber : null,
      metadata: payload.metadata || {}
    };

    if (payload.lastSyncError) {
      recordPayload.lastSyncError = payload.lastSyncError;
    }

    if (docId) {
      await setDoc(doc(db, 'task_files', docId), recordPayload, { merge: true });
    } else {
      const docRef = await addDoc(collection(db, 'task_files'), recordPayload);
      docId = docRef.id;
    }

    const createdRecord = { id: docId, ...recordPayload };

    // If fileScope is CUSTOMER and caller did not already sync customer_documents, sync it now
    if (!payload.skipCustomerDocSync && !isExisting && createdRecord.fileScope === 'CUSTOMER' && createdRecord.customerId) {
      await syncCustomerDocumentReference(
        createdRecord.customerId,
        createdRecord.category || '기타',
        createdRecord.name,
        createdRecord.driveFileId,
        createdRecord.webViewLink,
        createdRecord.size,
        createdRecord.type,
        updaterProfile.uid,
        updaterProfile.displayName,
        createdRecord.taskId
      );
    }

    // Success: remove from local storage log
    if (payload.driveFileId) {
      removeOrphanUploadFromLocalStorage(payload.driveFileId);
    }

    return createdRecord;
  } catch (err) {
    console.error('addUnifiedFile: Firestore write failed. Record is logged locally for auto-retry.', err);
    throw err;
  }
}

/**
 * Standardized CUD: Deletes file from Google Drive (trash) and cleans up database references.
 */
export async function removeUnifiedFile(
  fileId: string
): Promise<boolean> {
  try {
    let fileDocRef = doc(db, 'task_files', fileId);
    let fileDocSnap = await getDoc(fileDocRef);
    let driveFileId = '';
    let customerId = '';
    let fileScope = '';
    let isAlreadyMissing = false;

    if (fileDocSnap.exists()) {
      const fileData = fileDocSnap.data();
      driveFileId = fileData?.driveFileId || '';
      customerId = fileData?.customerId || '';
      fileScope = fileData?.fileScope || '';
      isAlreadyMissing = fileData?.isDriveMissing === true || fileData?.syncStatus === 'MISSING';
    } else {
      // Check if fileId is actually a driveFileId in task_files
      const qByDrive = query(collection(db, 'task_files'), where('driveFileId', '==', fileId));
      const snapByDrive = await getDocs(qByDrive);
      if (!snapByDrive.empty) {
        fileDocSnap = snapByDrive.docs[0];
        fileDocRef = fileDocSnap.ref;
        const fileData = fileDocSnap.data();
        driveFileId = fileData?.driveFileId || '';
        customerId = fileData?.customerId || '';
        fileScope = fileData?.fileScope || '';
        isAlreadyMissing = fileData?.isDriveMissing === true || fileData?.syncStatus === 'MISSING';
      } else {
        // Also check if fileId is a customer_documents ID
        try {
          const custDocRef = doc(db, 'customer_documents', fileId);
          const custDocSnap = await getDoc(custDocRef);
          if (custDocSnap.exists()) {
            const cData = custDocSnap.data();
            driveFileId = cData?.driveFileId || '';
            customerId = cData?.customerId || '';
            fileScope = 'CUSTOMER';
          } else {
            // Not found in task_files or customer_documents, treat fileId as raw driveFileId
            driveFileId = fileId;
          }
        } catch {
          driveFileId = fileId;
        }
      }
    }

    // 1. Trash Google Drive file (if exists on Drive and not already marked as MISSING)
    if (driveFileId && !isAlreadyMissing) {
      try {
        const trashResult = await trashDriveFile(driveFileId);
        if (trashResult === 'ERROR') {
          console.warn(`removeUnifiedFile: trashDriveFile returned ERROR for ${driveFileId}`);
        }
      } catch (e: any) {
        console.error(`removeUnifiedFile: Failed to trash file ${driveFileId} on Google Drive`, e);
      }
    }

    // 2. Delete the task_files record (and any task_files sharing this driveFileId)
    if (fileDocSnap && fileDocSnap.exists()) {
      await deleteDoc(fileDocRef);
    }
    if (driveFileId) {
      try {
        const qAllTasks = query(collection(db, 'task_files'), where('driveFileId', '==', driveFileId));
        const allTasksSnap = await getDocs(qAllTasks);
        for (const tDoc of allTasksSnap.docs) {
          await deleteDoc(tDoc.ref);
        }
      } catch (err) {
        console.warn('removeUnifiedFile: error cleaning additional task_files', err);
      }
    }

    // 3. Clean up customer_documents if associated with driveFileId or customerId
    if (driveFileId) {
      try {
        const qDocs = customerId
          ? query(collection(db, 'customer_documents'), where('customerId', '==', customerId), where('driveFileId', '==', driveFileId))
          : query(collection(db, 'customer_documents'), where('driveFileId', '==', driveFileId));
        const docsSnap = await getDocs(qDocs);

        for (const docSnap of docsSnap.docs) {
          const docData = docSnap.data();
          const documentType = docData.documentType;
          const isCurrent = docData.isCurrent;
          const targetCustomerId = customerId || docData.customerId;

          // Soft delete customer_documents
          await updateDoc(docSnap.ref, {
            isCurrent: false,
            status: 'deleted',
            deletedAt: new Date().toISOString(),
            deletedBy: 'system'
          });
          console.log(`removeUnifiedFile: Soft-deleted customer_documents record ${docSnap.id}`);

          // If it was the current document, promote the next available version
          if (isCurrent && documentType && targetCustomerId) {
            const qOthers = query(
              collection(db, 'customer_documents'),
              where('customerId', '==', targetCustomerId),
              where('documentType', '==', documentType),
              where('status', '==', 'archived')
            );
            const othersSnap = await getDocs(qOthers);

            let candidateDoc: any = null;
            let maxVersion = 0;

            for (const otherDoc of othersSnap.docs) {
              const otherData = otherDoc.data();
              if (otherData.version && otherData.version > maxVersion) {
                maxVersion = otherData.version;
                candidateDoc = otherDoc;
              }
            }

            let newCurrentDocId = '';
            let newVersion = 0;

            if (candidateDoc) {
              await updateDoc(candidateDoc.ref, {
                isCurrent: true,
                status: 'active'
              });
              newCurrentDocId = candidateDoc.id;
              newVersion = maxVersion;
              console.log(`removeUnifiedFile: Promoted version ${maxVersion} (id: ${candidateDoc.id}) of type ${documentType} to current.`);
            }

            // Update linkedDocuments on tasks
            if (isOwnTaskScope()) {
              let unlinkedViaServer = false;
              try {
                await callEntitySyncApi('UNLINK_CUSTOMER_DOC', {
                  customerId: targetCustomerId,
                  documentType,
                  deletedDocId: docSnap.id,
                  newCurrentDocId,
                  newVersion,
                });
                unlinkedViaServer = true;
              } catch (apiErr) {
                console.warn('removeUnifiedFile: server unlink failed, falling back to own tasks:', apiErr);
              }
              if (!unlinkedViaServer) {
                const ownTasks = await fetchOwnTasksForCurrentUser();
                for (const { id: tId, data: taskData } of ownTasks) {
                  if (taskData.customerId !== targetCustomerId || taskData.status === 'completion') continue;
                  const linkedDocs: any = (taskData as any).linkedDocuments || {};
                  if (linkedDocs[documentType] && linkedDocs[documentType].customerDocumentId === docSnap.id) {
                    const updatedLinked = { ...linkedDocs };
                    if (newCurrentDocId) {
                      updatedLinked[documentType] = {
                        customerDocumentId: newCurrentDocId,
                        version: newVersion,
                        linkedAt: new Date().toISOString()
                      };
                    } else {
                      delete updatedLinked[documentType];
                    }
                    await updateDoc(doc(db, 'tasks', tId), { linkedDocuments: updatedLinked });
                  }
                }
              }
            } else {
              const tasksQuery = query(collection(db, 'tasks'), where('customerId', '==', targetCustomerId));
              const tasksSnap = await getDocs(tasksQuery);

              for (const taskDoc of tasksSnap.docs) {
                const taskData = taskDoc.data();
                if (taskData.status === 'completion') {
                  continue;
                }
                const linkedDocs = taskData.linkedDocuments || {};

                if (linkedDocs[documentType] && linkedDocs[documentType].customerDocumentId === docSnap.id) {
                  const updatedLinked = { ...linkedDocs };
                  if (newCurrentDocId) {
                    updatedLinked[documentType] = {
                      customerDocumentId: newCurrentDocId,
                      version: newVersion,
                      linkedAt: new Date().toISOString()
                    };
                  } else {
                    delete updatedLinked[documentType];
                  }
                  await updateDoc(taskDoc.ref, { linkedDocuments: updatedLinked });
                }
              }
            }
          }
        }
      } catch (err) {
        console.warn('removeUnifiedFile: error cleaning customer_documents', err);
      }
    }

    return true;
  } catch (err) {
    console.error('removeUnifiedFile error:', err);
    return false;
  }
}

/**
 * Standardized CUD: Replaces an existing file with a new file.
 * For common customer documents (여권, 외국인등록증/거소증/영주증, 프로필사진),
 * the old Drive file and records are ARCHIVED (never trashed/deleted) so previous tasks can keep viewing them.
 */
export async function replaceUnifiedFile(
  oldFileId: string,
  newPayload: UnifiedFilePayload,
  updaterProfile: { uid: string; displayName: string },
  options?: { skipCustomerDocSync?: boolean }
): Promise<UnifiedFileRecord> {
  const oldDocRef = doc(db, 'task_files', oldFileId);
  const oldDocSnap = await getDoc(oldDocRef);
  let fallbackLinks: any = {};
  let category = newPayload.category || '기타';

  if (oldDocSnap.exists()) {
    fallbackLinks = oldDocSnap.data();
    if (!newPayload.category) {
      category = oldDocSnap.data().category || '기타';
    }
  }

  const isCommonDoc =
    fallbackLinks.fileScope === 'CUSTOMER' ||
    newPayload.fileScope === 'CUSTOMER' ||
    resolveCommonDocumentType(category, newPayload.name || fallbackLinks.name) !== null;

  if (isCommonDoc) {
    // Archive old task_files record WITHOUT trashing the Drive file or marking customer_documents as deleted
    if (oldDocSnap.exists()) {
      await updateDoc(oldDocRef, {
        status: 'archived',
        isArchived: true,
        isCurrent: false,
        archivedAt: new Date().toISOString(),
        archivedById: updaterProfile.uid || '',
        archivedByName: updaterProfile.displayName || '',
      });
    }
  } else {
    // Non-common attachments (영수증, 추가 첨부서류 등): keep existing replace behavior
    await removeUnifiedFile(oldFileId);
  }

  // Add the new file (preserving links)
  const mergedPayload: UnifiedFilePayload = {
    ...fallbackLinks,
    ...newPayload,
    category,
    skipCustomerDocSync: options?.skipCustomerDocSync ?? newPayload.skipCustomerDocSync,
  };
  // Never carry over archived flags onto the new file record
  delete (mergedPayload as any).isArchived;
  delete (mergedPayload as any).archivedAt;
  delete (mergedPayload as any).archivedById;
  delete (mergedPayload as any).archivedByName;
  if ((mergedPayload as any).status === 'archived') {
    delete (mergedPayload as any).status;
  }

  return await addUnifiedFile(mergedPayload, updaterProfile);
}

/**
 * Saves successfully uploaded Google Drive file info to localStorage before adding to Firestore.
 * This tracks "orphan" uploads in case Firestore write fails due to network/database limits.
 */
export function saveOrphanUploadToLocalStorage(payload: UnifiedFilePayload, updaterProfile: { uid: string; displayName: string }) {
  try {
    const list = JSON.parse(localStorage.getItem('pending_orphan_uploads') || '[]');
    list.push({
      payload,
      updaterProfile,
      timestamp: new Date().toISOString()
    });
    localStorage.setItem('pending_orphan_uploads', JSON.stringify(list));
    console.log(`saveOrphanUploadToLocalStorage: Saved upload backup for driveFileId: ${payload.driveFileId}`);
  } catch (e) {
    console.error('saveOrphanUploadToLocalStorage error:', e);
  }
}

/**
 * Removes a successfully synced upload from the local orphan log.
 */
export function removeOrphanUploadFromLocalStorage(driveFileId: string) {
  try {
    const list = JSON.parse(localStorage.getItem('pending_orphan_uploads') || '[]');
    const filtered = list.filter((item: any) => item.payload?.driveFileId !== driveFileId);
    localStorage.setItem('pending_orphan_uploads', JSON.stringify(filtered));
  } catch (e) {
    console.error('removeOrphanUploadFromLocalStorage error:', e);
  }
}

/**
 * Automatically retries creating Firestore records for any successfully uploaded Google Drive files
 * whose metadata records were not persisted due to a prior crash or network error.
 */
export async function retryPendingOrphanUploads(): Promise<number> {
  try {
    const list = JSON.parse(localStorage.getItem('pending_orphan_uploads') || '[]');
    if (list.length === 0) return 0;

    let successCount = 0;
    const remainingList = [];

    for (const item of list) {
      try {
        console.log(`retryPendingOrphanUploads: Retrying sync for driveFileId: ${item.payload.driveFileId}`);
        await addUnifiedFile(item.payload, item.updaterProfile);
        successCount++;
      } catch (err) {
        console.error(`retryPendingOrphanUploads: Failed to sync ${item.payload.driveFileId}, will keep in queue`, err);
        remainingList.push(item);
      }
    }

    localStorage.setItem('pending_orphan_uploads', JSON.stringify(remainingList));
    return successCount;
  } catch (e) {
    console.error('retryPendingOrphanUploads error:', e);
    return 0;
  }
}

/**
 * Real-time subscription to task_files using entity link parameters (taskId, customerId, jobSeekerId, managementNo).
 * Merges results from each distinct query and deduplicates by Firestore document ID and driveFileId.
 * Returns an unsubscribe function to clean up all active listeners.
 */
/**
 * Real-time subscription to task_files using entity link parameters (taskId, customerId, jobSeekerId).
 * Queries task_files using the single optimized 'scopeKey' field via the Firestore 'in' operator.
 * This guarantees a maximum of 1 active Firestore real-time listener per screen/modal.
 */
export function subscribeUnifiedFiles(
  links: {
    taskId?: string;
    customerId?: string;
    jobSeekerId?: string;
    foreignJobSeekerId?: string;
    managementNo?: string;
    taskOnly?: boolean;
  },
  callback: (files: UnifiedFileRecord[]) => void,
  onError?: (err: any) => void
): () => void {
  const taskId = links.taskId?.trim() || '';
  const customerId = links.customerId?.trim() || '';
  const jobSeekerId = links.jobSeekerId?.trim() || links.foreignJobSeekerId?.trim() || '';

  if (links.taskOnly && taskId) {
    const q = query(
      collection(db, 'task_files'),
      where('taskId', '==', taskId)
    );

    const queryKey = `task_files:task:${taskId}`;
    return firestoreReadManager.registerQueryListener<UnifiedFileRecord>(
      queryKey,
      q,
      (records) => {
        const sorted = [...records].sort((a, b) => {
          if (a.uploadedAt && b.uploadedAt) {
            return b.uploadedAt.localeCompare(a.uploadedAt);
          }
          return (a.name || '').localeCompare(b.name || '');
        });
        callback(sorted);
      },
      (err) => {
        console.error('subscribeUnifiedFiles task-only error:', err);
        if (onError) onError(err);
      },
      { source: 'unifiedFileService:taskOnly', isSessionPersistent: false }
    );
  }

  const scopeKeys: string[] = [];
  if (customerId) {
    scopeKeys.push(`CUSTOMER:${customerId}`);
  }
  if (jobSeekerId) {
    scopeKeys.push(`JOB_SEEKER:${jobSeekerId}`);
  }
  if (taskId) {
    scopeKeys.push(`TASK:${taskId}`);
  }

  if (scopeKeys.length === 0) {
    callback([]);
    return () => {};
  }

  const sortedScopeKeys = [...scopeKeys].sort();
  const q = query(
    collection(db, 'task_files'),
    where('scopeKey', 'in', sortedScopeKeys)
  );

  const queryKey = `task_files:${sortedScopeKeys.join(',')}`;
  return firestoreReadManager.registerQueryListener<UnifiedFileRecord>(
    queryKey,
    q,
    (records) => {
      const sorted = [...records].sort((a, b) => {
        if (a.uploadedAt && b.uploadedAt) {
          return b.uploadedAt.localeCompare(a.uploadedAt);
        }
        return (a.name || '').localeCompare(b.name || '');
      });
      callback(sorted);
    },
    (err) => {
      console.error('subscribeUnifiedFiles single-query error:', err);
      if (onError) onError(err);
    },
    { source: 'unifiedFileService:scopes', isSessionPersistent: false }
  );
}

/**
 * One-time fetch of task_files using entity link parameters (taskId, customerId, jobSeekerId).
 * Queries task_files using the single optimized 'scopeKey' field via the Firestore 'in' operator.
 */
export async function getUnifiedFiles(links: {
  taskId?: string;
  customerId?: string;
  jobSeekerId?: string;
  foreignJobSeekerId?: string;
  managementNo?: string;
  taskOnly?: boolean;
}): Promise<UnifiedFileRecord[]> {
  const taskId = links.taskId?.trim() || '';
  const customerId = links.customerId?.trim() || '';
  const jobSeekerId = links.jobSeekerId?.trim() || links.foreignJobSeekerId?.trim() || '';

  if (links.taskOnly && taskId) {
    try {
      const q = query(
        collection(db, 'task_files'),
        where('taskId', '==', taskId)
      );
      const queryKey = `task_files:task:${taskId}`;
      const records = await firestoreReadManager.getQueryOrFetch<UnifiedFileRecord>(
        queryKey,
        q,
        { source: 'unifiedFileService:getUnifiedFilesTaskOnly', ttlMs: 60 * 1000 }
      );
      const sorted = [...records].sort((a, b) => {
        if (a.uploadedAt && b.uploadedAt) {
          return b.uploadedAt.localeCompare(a.uploadedAt);
        }
        return (a.name || '').localeCompare(b.name || '');
      });
      return sorted;
    } catch (err) {
      console.error('getUnifiedFiles task-only query error:', err);
      return [];
    }
  }

  const scopeKeys: string[] = [];
  if (customerId) {
    scopeKeys.push(`CUSTOMER:${customerId}`);
  }
  if (jobSeekerId) {
    scopeKeys.push(`JOB_SEEKER:${jobSeekerId}`);
  }
  if (taskId) {
    scopeKeys.push(`TASK:${taskId}`);
  }

  if (scopeKeys.length === 0) return [];

  const sortedScopeKeys = [...scopeKeys].sort();
  const q = query(
    collection(db, 'task_files'),
    where('scopeKey', 'in', sortedScopeKeys)
  );

  try {
    const queryKey = `task_files:${sortedScopeKeys.join(',')}`;
    const records = await firestoreReadManager.getQueryOrFetch<UnifiedFileRecord>(
      queryKey,
      q,
      { source: 'unifiedFileService:getUnifiedFilesScopes', ttlMs: 60 * 1000 }
    );
    const sorted = [...records].sort((a, b) => {
      if (a.uploadedAt && b.uploadedAt) {
        return b.uploadedAt.localeCompare(a.uploadedAt);
      }
      return (a.name || '').localeCompare(b.name || '');
    });
    return sorted;
  } catch (err) {
    console.error('getUnifiedFiles query error:', err);
    return [];
  }
}

export interface BackfillDryRunResult {
  totalFiles: number;
  normalRecords: number;
  missingKeysCount: number;
  foreignJobSeekerIdOnlyCount: number;
  fixableRecords: number;
  unfixableRecords: number;
  fixCriteriaSummary: string[];
  details: {
    fileId: string;
    fileName: string;
    status: 'normal' | 'fixable' | 'unfixable';
    currentKeys: { customerId?: string; jobSeekerId?: string; foreignJobSeekerId?: string; taskId?: string; managementNo?: string };
    proposedKeys?: { customerId?: string; jobSeekerId?: string; taskId?: string; managementNo?: string };
    reason?: string;
  }[];
}

/**
 * Dry-run inspection of existing task_files. DOES NOT WRITE TO FIRESTORE.
 */
export async function dryRunBackfillTaskFiles(): Promise<BackfillDryRunResult> {
  const snap = await getDocs(collection(db, 'task_files'));
  const totalFiles = snap.docs.length;

  let normalRecords = 0;
  let missingKeysCount = 0;
  let foreignJobSeekerIdOnlyCount = 0;
  let fixableRecords = 0;
  let unfixableRecords = 0;

  const fixCriteriaSummary = [
    '1. taskId로 tasks 문서의 customerId, jobSeekerId, managementNo 매칭',
    '2. jobSeekerId/foreignJobSeekerId로 foreign_job_seekers 문서의 customerId, managementNo, taskId 매칭',
    '3. managementNo로 foreign_job_seekers 또는 tasks 문서 매칭',
    '4. 단일 customerId 매칭 항목 추론',
    '5. foreignJobSeekerId 필드를 표준 jobSeekerId 필드로 전환'
  ];

  const details: BackfillDryRunResult['details'] = [];

  for (const docSnap of snap.docs) {
    const data = docSnap.data();
    const fileId = docSnap.id;
    const fileName = data.name || '무제';

    const currentCust = data.customerId || '';
    const currentSeeker = data.jobSeekerId || '';
    const currentForeignSeeker = data.foreignJobSeekerId || '';
    const currentTask = data.taskId || '';
    const currentMgmt = data.managementNo || '';

    const effectiveSeeker = currentSeeker || currentForeignSeeker;

    if (currentForeignSeeker && !currentSeeker) {
      foreignJobSeekerIdOnlyCount++;
    }

    const isFullyKeyed = Boolean(currentCust && effectiveSeeker && currentTask && currentMgmt);

    if (isFullyKeyed && currentSeeker) {
      normalRecords++;
      details.push({
        fileId,
        fileName,
        status: 'normal',
        currentKeys: { customerId: currentCust, jobSeekerId: currentSeeker, taskId: currentTask, managementNo: currentMgmt }
      });
      continue;
    }

    missingKeysCount++;

    const proposed = await resolveFileEntityLinks({
      customerId: currentCust,
      jobSeekerId: effectiveSeeker,
      taskId: currentTask,
      managementNo: currentMgmt
    });

    const hasNewKeyResolved = (
      (!currentCust && Boolean(proposed.customerId)) ||
      (!effectiveSeeker && Boolean(proposed.jobSeekerId)) ||
      (!currentTask && Boolean(proposed.taskId)) ||
      (!currentMgmt && Boolean(proposed.managementNo)) ||
      (Boolean(currentForeignSeeker) && !currentSeeker)
    );

    if (hasNewKeyResolved) {
      fixableRecords++;
      details.push({
        fileId,
        fileName,
        status: 'fixable',
        currentKeys: {
          customerId: currentCust,
          jobSeekerId: currentSeeker,
          foreignJobSeekerId: currentForeignSeeker,
          taskId: currentTask,
          managementNo: currentMgmt
        },
        proposedKeys: proposed,
        reason: '연관 taskId / jobSeekerId / managementNo 인덱스로 나머지 식별키 매칭 성공'
      });
    } else {
      unfixableRecords++;
      details.push({
        fileId,
        fileName,
        status: 'unfixable',
        currentKeys: {
          customerId: currentCust,
          jobSeekerId: currentSeeker,
          foreignJobSeekerId: currentForeignSeeker,
          taskId: currentTask,
          managementNo: currentMgmt
        },
        reason: '연관된 업무, 구직자, 고객 레코드 단서가 없어 식별키 추론 불가'
      });
    }
  }

  return {
    totalFiles,
    normalRecords,
    missingKeysCount,
    foreignJobSeekerIdOnlyCount,
    fixableRecords,
    unfixableRecords,
    fixCriteriaSummary,
    details
  };
}

export interface FolderSyncResult {
  totalDriveFiles: number;
  totalFirestoreFiles: number;
  synced: number;
  added: string[];
  deleted: string[];
  renamed: string[];
  moved: string[];
  errors: string[];
}

/**
 * Syncs and reconciles files in a specific Google Drive folder with Firestore task_files.
 */
export async function reconcileDriveFolder(
  folderId: string,
  scope: 'CUSTOMER' | 'JOB_SEEKER' | 'TASK',
  context: { customerId?: string; jobSeekerId?: string; taskId?: string; managementNo?: string },
  defaultCategory?: string
): Promise<FolderSyncResult> {
  const result: FolderSyncResult = {
    totalDriveFiles: 0,
    totalFirestoreFiles: 0,
    synced: 0,
    added: [],
    deleted: [],
    renamed: [],
    moved: [],
    errors: []
  };

  try {
    if (!folderId) {
      throw new Error('folderId is required for drive reconciliation.');
    }

    // 1. Fetch files from Google Drive
    const driveFiles = await listDriveFolder(folderId);
    result.totalDriveFiles = driveFiles.length;

    // 2. Fetch files from Firestore where driveFolderId == folderId
    const q = query(collection(db, 'task_files'), where('driveFolderId', '==', folderId));
    const firestoreSnap = await getDocs(q);
    const firestoreFiles = firestoreSnap.docs.map(doc => ({
      id: doc.id,
      ...doc.data()
    })) as UnifiedFileRecord[];
    result.totalFirestoreFiles = firestoreFiles.length;

    const driveMap = new Map<string, DriveFileInfo>();
    for (const f of driveFiles) {
      driveMap.set(f.id, f);
    }

    const firestoreMap = new Map<string, UnifiedFileRecord>();
    for (const f of firestoreFiles) {
      if (f.driveFileId) {
        firestoreMap.set(f.driveFileId, f);
      }
    }

    // A & C. Compare files present in Firestore
    for (const fsFile of firestoreFiles) {
      const driveFileId = fsFile.driveFileId;
      if (!driveFileId) continue;

      const driveFile = driveMap.get(driveFileId);

      if (driveFile) {
        // Exists in both: Check if renamed
        if (driveFile.name !== fsFile.name) {
          // File has been renamed in Drive!
          await updateDoc(doc(db, 'task_files', fsFile.id), {
            name: driveFile.name,
            syncStatus: 'SYNCED',
            lastSyncAttemptAt: new Date().toISOString()
          });

          // If CUSTOMER scope, also update customer_documents
          if (fsFile.fileScope === 'CUSTOMER' && fsFile.customerId) {
            const qDoc = query(
              collection(db, 'customer_documents'),
              where('customerId', '==', fsFile.customerId),
              where('driveFileId', '==', driveFileId)
            );
            const docSnap = await getDocs(qDoc);
            for (const d of docSnap.docs) {
              await updateDoc(d.ref, {
                name: driveFile.name,
                fileName: driveFile.name
              });
            }
          }

          result.renamed.push(driveFile.name);
        } else {
          // Normal synced file
          if (fsFile.syncStatus !== 'SYNCED' || fsFile.isDriveMissing) {
            await updateDoc(doc(db, 'task_files', fsFile.id), {
              syncStatus: 'SYNCED',
              isDriveMissing: false,
              lastSyncError: '',
              lastSyncAttemptAt: new Date().toISOString()
            });
          }
          result.synced++;
        }
      } else {
        // Exists in Firestore but NOT in Drive: Drive file was deleted or moved
        let restored = false;

        // Auto Re-upload: If Firestore has saved data (base64 data URL or HTTP URL), re-upload to Google Drive folder!
        if (fsFile.data && typeof fsFile.data === 'string' && (fsFile.data.startsWith('data:') || fsFile.data.startsWith('http'))) {
          try {
            console.log(`[reconcileDriveFolder] Auto re-uploading missing file '${fsFile.name}' to Drive folder ${folderId}...`);
            let fileToUpload: File | null = null;

            if (fsFile.data.startsWith('data:')) {
              const parts = fsFile.data.split(',');
              const mime = parts[0].match(/:(.*?);/)?.[1] || fsFile.type || 'application/octet-stream';
              const bstr = atob(parts[1]);
              let n = bstr.length;
              const u8arr = new Uint8Array(n);
              while (n--) {
                u8arr[n] = bstr.charCodeAt(n);
              }
              fileToUpload = new File([u8arr], fsFile.name, { type: mime });
            } else if (fsFile.data.startsWith('http')) {
              const res = await fetch(fsFile.data);
              if (res.ok) {
                const blob = await res.blob();
                fileToUpload = new File([blob], fsFile.name, { type: fsFile.type || blob.type || 'application/octet-stream' });
              }
            }

            if (fileToUpload) {
              const driveRes = await uploadFileToDrive(
                fileToUpload,
                fsFile.category || '기타',
                context.customerId || '고객',
                undefined,
                undefined,
                undefined,
                folderId
              );

              if (driveRes && driveRes.id) {
                await updateDoc(doc(db, 'task_files', fsFile.id), {
                  driveFileId: driveRes.id,
                  driveFolderId: folderId,
                  webViewLink: driveRes.webViewLink,
                  syncStatus: 'SYNCED',
                  isDriveMissing: false,
                  lastSyncError: '',
                  lastSyncAttemptAt: new Date().toISOString()
                });
                restored = true;
                result.synced++;
              }
            }
          } catch (reUploadErr: any) {
            console.warn(`[reconcileDriveFolder] Auto re-upload failed for '${fsFile.name}':`, reUploadErr);
          }
        }

        if (!restored) {
          // Update syncStatus to ERROR / MISSING
          await updateDoc(doc(db, 'task_files', fsFile.id), {
            syncStatus: 'ERROR',
            isDriveMissing: true,
            lastSyncError: 'File deleted or moved out of folder on Google Drive',
            lastSyncAttemptAt: new Date().toISOString()
          });
          result.deleted.push(fsFile.name);
        }
      }
    }

    // B. Check for files in Drive but NOT in Firestore (Added directly)
    for (const driveFile of driveFiles) {
      if (!firestoreMap.has(driveFile.id)) {
        // Directly added file on Google Drive!
        // Determine file category
        let category = defaultCategory || '기타';
        if (scope === 'JOB_SEEKER') {
          if (driveFile.name.startsWith('이력서')) category = '이력서';
          else if (driveFile.name.startsWith('자기소개서')) category = '자기소개서';
          else category = '기타';
        } else if (scope === 'TASK') {
          category = '제출서류';
        }

        const { fileScope, scopeKey } = getUploadFileScopeAndKey(category, driveFile.name, {
          customerId: context.customerId,
          jobSeekerId: context.jobSeekerId,
          taskId: context.taskId
        });

        const recordPayload: any = {
          customerId: context.customerId || '',
          jobSeekerId: context.jobSeekerId || '',
          taskId: context.taskId || '',
          managementNo: context.managementNo || '',
          name: driveFile.name,
          size: typeof driveFile.size === 'string' ? parseInt(driveFile.size) : driveFile.size || 0,
          type: driveFile.mimeType || 'application/octet-stream',
          data: driveFile.webViewLink || '',
          driveFileId: driveFile.id,
          driveFolderId: folderId,
          webViewLink: driveFile.webViewLink || '',
          category,
          uploadedById: 'google-drive-web',
          uploadedByName: 'Google Drive Web',
          uploadedAt: driveFile.modifiedTime || new Date().toISOString(),
          fileScope: scope,
          scopeKey,
          syncStatus: 'SYNCED',
          lastSyncAttemptAt: new Date().toISOString()
        };

        // Write deterministic document ID based on driveFileId
        await setDoc(doc(db, 'task_files', driveFile.id), recordPayload);

        // If CUSTOMER scope, automatically create/sync to customer_documents
        if (scope === 'CUSTOMER' && context.customerId) {
          await syncCustomerDocumentReference(
            context.customerId,
            category,
            driveFile.name,
            driveFile.id,
            driveFile.webViewLink || '',
            recordPayload.size,
            recordPayload.type,
            'google-drive-web',
            'Google Drive Web',
            context.taskId
          );
        }

        result.added.push(driveFile.name);
      }
    }

  } catch (err: any) {
    console.error('reconcileDriveFolder error:', err);
    result.errors.push(err.message || 'Unknown reconciliation error');
  }

  return result;
}
