import { collection, getDocs, getDoc, doc, updateDoc } from 'firebase/firestore';
import { db } from '../firebase';

export interface ProfilePhotoMigrationResult {
  totalTaskFilesScanned: number;
  profileFilesFound: number;
  customersUpdated: number;
  jobSeekersUpdated: number;
  errors: string[];
}

export interface ProfilePhotoMigrationProgress {
  stage: string;
  detail?: string;
}

export interface ProfilePhotoCandidate {
  driveFileId: string;
  photoUrl: string;
  time: number;
}

const IMAGE_EXTENSIONS = [
  '.jpg',
  '.jpeg',
  '.png',
  '.webp',
  '.gif',
  '.bmp',
  '.heic',
  '.heif',
  '.avif',
  '.tif',
  '.tiff',
];

const NON_IMAGE_EXTENSIONS = [
  '.pdf',
  '.doc',
  '.docx',
  '.hwp',
  '.hwpx',
  '.xls',
  '.xlsx',
  '.ppt',
  '.pptx',
  '.txt',
  '.csv',
  '.zip',
  '.rar',
  '.7z',
  '.mp4',
  '.mov',
  '.avi',
  '.mp3',
  '.wav',
];

const EXCLUDED_DOC_KEYWORDS = [
  '신청서',
  '신고서',
  '사유서',
  '위임장',
  '확인서',
  '증명서',
  '번역',
];

const ARC_OR_ID_KEYWORDS = [
  '외국인등록증',
  '등록증',
  '거소증',
  '거소신고증',
  '영주증',
  '영주권',
  'alien_registration',
];

const STANDALONE_ARC_REGEX = /(?:^|[^a-z])arc(?:$|[^a-z])/i;
const STANDALONE_PASSPORT_REGEX = /(?:^|[^a-z])passport(?:$|[^a-z])/i;
const PASSPORT_PHOTO_EN_REGEX = /(?:^|[^a-z])passport[\s_-]*photo(?:$|[^a-z])/i;

function compactText(value: unknown): string {
  return String(value || '').replace(/\s+/g, '').toLowerCase();
}

export function isArchivedOrDeletedFile(data: Record<string, any> | null | undefined): boolean {
  if (!data) return true;
  const status = String(data.status || '').trim().toLowerCase();
  if (status === 'archived' || status === 'deleted') return true;
  if (data.isArchived === true || data.archived === true) return true;
  if (data.isDeleted === true || data.deleted === true) return true;
  if (data.syncStatus === 'PENDING_DELETE') return true;
  return false;
}

export function isImageFileRecord(data: Record<string, any> | null | undefined): boolean {
  if (!data) return false;
  const mime = String(data.mimeType || data.type || '').trim().toLowerCase();
  const name = String(data.name || data.fileName || '').trim().toLowerCase();

  if (name && NON_IMAGE_EXTENSIONS.some((ext) => name.endsWith(ext))) {
    return false;
  }

  if (mime.startsWith('image/')) {
    return true;
  }

  // Explicit non-image MIME (excluding empty or generic octet-stream)
  if (mime && mime !== 'application/octet-stream') {
    return false;
  }

  return IMAGE_EXTENSIONS.some((ext) => name.endsWith(ext));
}

function hasPositiveProfilePhotoKeyword(compact: string): boolean {
  if (!compact) return false;
  return (
    compact.includes('프로필사진') ||
    compact.includes('표준규격사진') ||
    compact.includes('증명사진') ||
    compact.includes('여권사진') ||
    compact.includes('profile_photo') ||
    compact.includes('profile_image') ||
    compact.includes('profilephoto') ||
    compact.includes('profileimage')
  );
}

function isPassportOrArcText(rawText: string): boolean {
  if (!rawText) return false;
  const stripped = rawText.replace(/여권\s*사진/g, '').replace(PASSPORT_PHOTO_EN_REGEX, ' ');
  const strippedCompact = compactText(stripped);

  if (EXCLUDED_DOC_KEYWORDS.some((kw) => strippedCompact.includes(kw))) {
    return true;
  }
  if (ARC_OR_ID_KEYWORDS.some((kw) => strippedCompact.includes(kw))) {
    return true;
  }
  if (strippedCompact.includes('여권')) {
    return true;
  }
  if (STANDALONE_ARC_REGEX.test(stripped) || STANDALONE_PASSPORT_REGEX.test(stripped)) {
    return true;
  }
  return false;
}

/**
 * TaskList.tsx의 프로필 사진 찾기 기준과 동일하게 프로필 사진을 판별합니다:
 * - 대상: 프로필사진, 표준규격사진, 증명사진, 여권사진 (공백 유무 무관, 영문 PROFILE/profile_photo/profile_image 포함)
 * - 이미지 파일만 허용 (PDF 등 비이미지 제외)
 * - 보관(archived) / 삭제된 파일 제외
 * - 여권 스캔본 / 외국인등록증(거소증·영주증·ARC 등) / 신청서류 제외
 */
export function isProfilePhotoFileRecord(data: Record<string, any> | null | undefined): boolean {
  if (!data) return false;
  if (isArchivedOrDeletedFile(data)) return false;
  if (!isImageFileRecord(data)) return false;

  const catRaw = String(data.category || '').trim();
  const catCompact = compactText(catRaw);
  const nameRaw = String(data.name || data.fileName || '').trim();
  const nameCompact = compactText(nameRaw);

  const isPositiveCategory =
    catCompact === 'profile' ||
    hasPositiveProfilePhotoKeyword(catCompact);

  // Category explicitly indicates passport scan / ARC / excluded doc -> never treat as profile photo
  if (catRaw && isPassportOrArcText(catRaw)) {
    return false;
  }

  // Filename indicates passport scan / ARC / excluded doc -> never treat as profile photo
  if (nameRaw && isPassportOrArcText(nameRaw)) {
    return false;
  }

  if (isPositiveCategory) {
    return true;
  }

  return hasPositiveProfilePhotoKeyword(nameCompact) || PASSPORT_PHOTO_EN_REGEX.test(nameRaw);
}

export function parsePhotoTimestampMs(value: unknown): number {
  if (value === null || value === undefined) return 0;

  if (typeof value === 'number') {
    return Number.isFinite(value) && value > 0 ? value : 0;
  }

  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!trimmed) return 0;
    if (/^\d+$/.test(trimmed)) {
      const num = Number(trimmed);
      return Number.isFinite(num) && num > 0 ? num : 0;
    }
    const parsed = Date.parse(trimmed);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
  }

  if (value instanceof Date) {
    const ms = value.getTime();
    return Number.isFinite(ms) && ms > 0 ? ms : 0;
  }

  if (typeof value === 'object') {
    const maybeTs = value as { toMillis?: () => number; seconds?: number };
    if (typeof maybeTs.toMillis === 'function') {
      const ms = maybeTs.toMillis();
      return Number.isFinite(ms) && ms > 0 ? ms : 0;
    }
    if (typeof maybeTs.seconds === 'number' && Number.isFinite(maybeTs.seconds) && maybeTs.seconds > 0) {
      return maybeTs.seconds * 1000;
    }
  }

  return 0;
}

export function getFileTimestampMs(data: Record<string, any>): number {
  return (
    parsePhotoTimestampMs(data.uploadedAt) ||
    parsePhotoTimestampMs(data.updatedAt) ||
    parsePhotoTimestampMs(data.createdAt) ||
    0
  );
}

/**
 * 이미 고객/구직자 사진이 있으면 후보 파일이 더 최신일 때만 업데이트합니다.
 * 사진이 비어 있으면 바로 채웁니다.
 */
export function shouldUpdateProfilePhoto(
  existingDoc: Record<string, any> | null | undefined,
  candidate: ProfilePhotoCandidate
): boolean {
  if (!candidate.driveFileId || !candidate.photoUrl) return false;
  if (!existingDoc) return true;

  const existingProfilePhotoUrl = String(existingDoc.profilePhotoUrl || '').trim();
  const existingPhotoUrl = String(existingDoc.photoUrl || '').trim();
  const existingFileId = String(existingDoc.profilePhotoFileId || '').trim();

  const hasExistingPhoto = Boolean(existingProfilePhotoUrl || existingPhotoUrl || existingFileId);
  if (!hasExistingPhoto) {
    return true;
  }

  if (existingFileId && existingFileId === candidate.driveFileId) {
    return false;
  }

  const existingTimeMs =
    parsePhotoTimestampMs(existingDoc.profilePhotoUpdatedAt) ||
    parsePhotoTimestampMs(existingDoc.updatedAt) ||
    parsePhotoTimestampMs(existingDoc.createdAt);

  if (candidate.time <= 0 || existingTimeMs <= 0) {
    return false;
  }

  return candidate.time > existingTimeMs;
}

function extractCustomerIdFromFile(data: Record<string, any>): string {
  const direct = String(data.customerId || '').trim();
  if (direct) return direct;
  const scopeKey = String(data.scopeKey || '').trim();
  if (scopeKey.startsWith('CUSTOMER:')) {
    return scopeKey.slice('CUSTOMER:'.length).trim();
  }
  return '';
}

function extractJobSeekerIdFromFile(data: Record<string, any>): string {
  const direct = String(data.jobSeekerId || data.foreignJobSeekerId || '').trim();
  if (direct) return direct;
  const scopeKey = String(data.scopeKey || '').trim();
  if (scopeKey.startsWith('JOB_SEEKER:')) {
    return scopeKey.slice('JOB_SEEKER:'.length).trim();
  }
  return '';
}

function setIfNewer(
  map: Map<string, ProfilePhotoCandidate>,
  key: string,
  candidate: ProfilePhotoCandidate
): void {
  if (!key) return;
  const existing = map.get(key);
  if (!existing || candidate.time > existing.time) {
    map.set(key, candidate);
  }
}

/**
 * 1회성 마이그레이션/백필 함수:
 * 기존 `task_files`에서 프로필 사진(프로필사진·표준규격사진·증명사진·여권사진, 이미지 파일, 미보관)을 찾아
 * 해당 customer 및 jobSeeker 문서에 `profilePhotoUrl`, `photoUrl`, `profilePhotoFileId`, `profilePhotoUpdatedAt`을 반영합니다.
 * - 파일에 customerId가 없으면 taskId의 업무에서 고객을 조회합니다.
 * - 이미 고객/구직자 사진이 있으면 더 최신 파일일 때만 업데이트합니다.
 *
 * 중요: 일상 화면이나 메인 목록 진입 시에는 자동 실행되지 않으며, 관리자 설정에서 수동 실행합니다.
 */
export async function backfillCustomerProfilePhotos(
  onProgress?: (progress: ProfilePhotoMigrationProgress) => void
): Promise<ProfilePhotoMigrationResult> {
  const result: ProfilePhotoMigrationResult = {
    totalTaskFilesScanned: 0,
    profileFilesFound: 0,
    customersUpdated: 0,
    jobSeekersUpdated: 0,
    errors: [],
  };

  try {
    // 1. task_files 1회성 스캔
    onProgress?.({ stage: '업무 파일 목록을 불러오는 중...' });
    const taskFilesSnap = await getDocs(collection(db, 'task_files'));
    result.totalTaskFilesScanned = taskFilesSnap.size;

    onProgress?.({
      stage: `업무 파일 ${taskFilesSnap.size.toLocaleString()}건을 검사하는 중...`,
    });

    interface MatchedPhotoFile {
      candidate: ProfilePhotoCandidate;
      customerId: string;
      jobSeekerId: string;
      taskId: string;
    }

    const matchedFiles: MatchedPhotoFile[] = [];
    const taskIdsToResolve = new Set<string>();

    for (const docSnap of taskFilesSnap.docs) {
      const data = docSnap.data();
      if (!isProfilePhotoFileRecord(data)) continue;

      const driveFileId = String(data.driveFileId || '').trim();
      if (!driveFileId) continue;

      result.profileFilesFound++;

      const photoUrl = `/api/drive-action?action=GET_IMAGE&fileId=${driveFileId}`;
      const time = getFileTimestampMs(data);
      const customerId = extractCustomerIdFromFile(data);
      const jobSeekerId = extractJobSeekerIdFromFile(data);
      const taskId = String(data.taskId || '').trim();

      if (!customerId && taskId) {
        taskIdsToResolve.add(taskId);
      }

      matchedFiles.push({
        candidate: { driveFileId, photoUrl, time },
        customerId,
        jobSeekerId,
        taskId,
      });
    }

    // 2. customerId가 비어 있는 파일은 taskId의 업무에서 고객 조회
    const taskLinkMap = new Map<string, { customerId: string; jobSeekerId: string }>();
    if (taskIdsToResolve.size > 0) {
      onProgress?.({
        stage: `연결된 업무 ${taskIdsToResolve.size.toLocaleString()}건에서 고객 정보를 찾는 중...`,
      });
      const taskIds = Array.from(taskIdsToResolve);
      const CHUNK_SIZE = 10;
      for (let i = 0; i < taskIds.length; i += CHUNK_SIZE) {
        const chunk = taskIds.slice(i, i + CHUNK_SIZE);
        const settled = await Promise.allSettled(
          chunk.map(async (tid) => {
            const snap = await getDoc(doc(db, 'tasks', tid));
            return { tid, snap };
          })
        );
        for (const item of settled) {
          if (item.status === 'fulfilled') {
            const { tid, snap } = item.value;
            if (snap.exists()) {
              const tData = snap.data();
              taskLinkMap.set(tid, {
                customerId: String(tData.customerId || '').trim(),
                jobSeekerId: String(tData.jobSeekerId || tData.foreignJobSeekerId || '').trim(),
              });
            }
          } else {
            const msg = item.reason?.message || String(item.reason || '알 수 없는 오류');
            result.errors.push(`업무 조회 오류: ${msg}`);
          }
        }
      }
    }

    const customerPhotoMap = new Map<string, ProfilePhotoCandidate>();
    const seekerPhotoMap = new Map<string, ProfilePhotoCandidate>();

    for (const entry of matchedFiles) {
      let custId = entry.customerId;
      let seekerId = entry.jobSeekerId;

      if (!custId && entry.taskId) {
        const fromTask = taskLinkMap.get(entry.taskId);
        if (fromTask) {
          if (!custId && fromTask.customerId) custId = fromTask.customerId;
          if (!seekerId && fromTask.jobSeekerId) seekerId = fromTask.jobSeekerId;
        }
      }

      if (custId) {
        setIfNewer(customerPhotoMap, custId, entry.candidate);
      }
      if (seekerId) {
        setIfNewer(seekerPhotoMap, seekerId, entry.candidate);
      }
    }

    // 3. 고객 문서 동기화
    onProgress?.({ stage: '고객 프로필 사진을 비교하고 업데이트하는 중...' });
    const customersSnap = await getDocs(collection(db, 'customers'));
    const customerDataById = new Map<string, Record<string, any>>();
    for (const custDoc of customersSnap.docs) {
      customerDataById.set(custDoc.id, custDoc.data());
    }

    // 병합된(mergedInto) 고객 ID에 매핑된 사진은 최종 활성 고객으로 전달
    const resolveCanonicalCustomerId = (startId: string): string => {
      let currentId = startId;
      const visited = new Set<string>();
      while (currentId && !visited.has(currentId)) {
        visited.add(currentId);
        const cData = customerDataById.get(currentId);
        const mergedInto = String(cData?.mergedInto || '').trim();
        if (!mergedInto || !customerDataById.has(mergedInto)) break;
        currentId = mergedInto;
      }
      return currentId;
    };

    const canonicalCustomerPhotoMap = new Map<string, ProfilePhotoCandidate>();
    for (const [rawCustId, candidate] of customerPhotoMap.entries()) {
      const canonicalId = resolveCanonicalCustomerId(rawCustId);
      setIfNewer(canonicalCustomerPhotoMap, canonicalId, candidate);
    }

    for (const custDoc of customersSnap.docs) {
      const custData = custDoc.data();
      const custId = custDoc.id;

      // 병합 완료된 비활성 고객 문서는 건드리지 않음
      if (custData.mergedInto) continue;

      const photoInfo = canonicalCustomerPhotoMap.get(custId);
      if (!photoInfo) continue;

      if (!shouldUpdateProfilePhoto(custData, photoInfo)) continue;

      try {
        await updateDoc(doc(db, 'customers', custId), {
          profilePhotoUrl: photoInfo.photoUrl,
          photoUrl: photoInfo.photoUrl,
          profilePhotoFileId: photoInfo.driveFileId,
          profilePhotoUpdatedAt: photoInfo.time,
        });
        result.customersUpdated++;
      } catch (err: any) {
        const displayName = custData.nameKor || custData.name || custId;
        result.errors.push(`고객(${displayName}) 업데이트 실패: ${err?.message || String(err)}`);
      }
    }

    // 4. 구직자 문서 동기화
    onProgress?.({ stage: '구직자 프로필 사진을 비교하고 업데이트하는 중...' });
    const seekersSnap = await getDocs(collection(db, 'foreign_job_seekers'));
    for (const seekerDoc of seekersSnap.docs) {
      const seekerData = seekerDoc.data();
      const seekerId = seekerDoc.id;

      let photoInfo = seekerPhotoMap.get(seekerId);
      if (seekerData.customerId) {
        const canonicalCustId = resolveCanonicalCustomerId(String(seekerData.customerId).trim());
        const custPhoto = canonicalCustomerPhotoMap.get(canonicalCustId);
        if (custPhoto && (!photoInfo || custPhoto.time > photoInfo.time)) {
          photoInfo = custPhoto;
        }
      }

      if (!photoInfo) continue;

      if (!shouldUpdateProfilePhoto(seekerData, photoInfo)) continue;

      try {
        await updateDoc(doc(db, 'foreign_job_seekers', seekerId), {
          profilePhotoUrl: photoInfo.photoUrl,
          photoUrl: photoInfo.photoUrl,
          profilePhotoFileId: photoInfo.driveFileId,
          profilePhotoUpdatedAt: photoInfo.time,
        });
        result.jobSeekersUpdated++;
      } catch (err: any) {
        const displayName = seekerData.nameKor || seekerData.name || seekerId;
        result.errors.push(`구직자(${displayName}) 업데이트 실패: ${err?.message || String(err)}`);
      }
    }

    return result;
  } catch (globalErr: any) {
    result.errors.push(`동기화 실행 오류: ${globalErr?.message || String(globalErr)}`);
    return result;
  }
}
