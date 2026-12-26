import { collection, doc, getDoc, getDocs, query, updateDoc, where } from 'firebase/firestore';
import { format } from 'date-fns';
import { db } from '../firebase';
import {
  createSaveFolderCache,
  ensureCustomerFolderCached,
  ensureJobSeekerFolderCached,
  ensureTaskFolderCached,
  uploadOrReplaceCustomerStandardFile,
} from './jobSeekerRegistrationService';
import { uploadFileToDrive, moveDriveFile } from './googleApiService';
import {
  addUnifiedFile,
  removeUnifiedFile,
  replaceUnifiedFile,
  getUploadFileScopeAndKey,
  resolveCommonDocumentType,
  syncCustomerDocumentReference,
} from './unifiedFileService';
import { callEntitySyncApi } from './entitySyncApiClient';
import { isOwnTaskScope } from '../utils/scopedFirestoreQuery';
import {
  enqueueBackgroundUpload,
  type BackgroundUploadItemSpec,
} from './taskBackgroundJobManager';

export interface QueuedResidenceCardSnapshot {
  id: string;
  file: File;
  side?: 'front' | 'back' | 'both';
  docName: string;
  documentGroupId?: string;
}

export interface QueuedLocalTaskFileSnapshot {
  id: string;
  file: File;
  name: string;
  category: string;
  docName?: string;
  registerAsLatestDocType?: 'passport' | 'alien_registration_card' | 'profile_image';
}

export interface TaskBackgroundUploadSnapshot {
  label: string;
  taskId: string;
  customerId: string;
  jobSeekerId: string;
  managementNo: string;
  serialNumber: string;
  taskContent: string;
  customTaskContent: string;
  driveTaskContent: string;
  customerName: string;
  customerNameKor: string;
  customerContact: string;
  customerDisplayNameForFolder: string;
  isForeignerJobSeeker: boolean;
  existingTaskDriveFolderId: string;
  existingSeekerDriveFolderId: string;
  existingCustomerDriveFolderId: string;
  linkedDocumentsSnapshot: Record<string, any>;
  existingSeekerFilesSnapshot: any[];
  existingTaskFilesSnapshot: any[];
  currentUserId: string;
  currentUserName: string;
  // Queued files (immutable snapshot taken before modal closes)
  profilePhotoFile: File | null;
  passportFile: File | null;
  arcFile: File | null;
  arcFrontFile: File | null;
  arcBackFile: File | null;
  checklistFile: File | null;
  commonFiles: File[];
  additionalFiles: { file: File; name: string }[];
  pendingResidenceCardFiles: QueuedResidenceCardSnapshot[];
  pendingLocalTaskFiles: QueuedLocalTaskFileSnapshot[];
  pendingFiles: any[];
}

interface PreparedUploadFolders {
  folderCache: ReturnType<typeof createSaveFolderCache>;
  commonFolderId: string;
  seekerFolderId: string;
  taskFolderId: string;
  uploadedPhotoUrl: string;
  uploadedPhotoFileId: string;
  uploadedPassport: boolean;
  uploadedArc: boolean;
  uploadedResidenceCardDocs: Array<{
    docId: string;
    documentType: 'passport' | 'alien_registration_card' | 'profile_image';
    documentSide?: 'front' | 'back';
  }>;
}

function getKSTFormattedDateTime(): string {
  const now = new Date();
  const kst = new Date(now.getTime() + 9 * 60 * 60 * 1000);
  const yy = String(kst.getUTCFullYear()).slice(-2);
  const mm = String(kst.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(kst.getUTCDate()).padStart(2, '0');
  const hh = String(kst.getUTCHours()).padStart(2, '0');
  const min = String(kst.getUTCMinutes()).padStart(2, '0');
  const sec = String(kst.getUTCSeconds()).padStart(2, '0');
  return `${yy}${mm}${dd}_${hh}${min}${sec}`;
}

function getPersonNameWithKor(name?: string, nameKor?: string): string {
  const eng = (name || '').trim();
  const kor = (nameKor || '').trim();
  if (eng && kor) return `${eng}(${kor})`;
  if (eng) return eng;
  if (kor) return kor;
  return '외국인';
}

function buildNewLinkedDocEntry(
  documentType: 'passport' | 'alien_registration_card' | 'profile_image',
  existingEntry: any,
  newRef: {
    customerDocumentId: string;
    version: number;
    linkedAt: string;
    documentSide?: 'front' | 'back';
  },
  documentSide?: 'front' | 'back'
) {
  if (documentType === 'alien_registration_card' && documentSide) {
    const prevFront =
      existingEntry?.front ||
      (existingEntry?.customerDocumentId && existingEntry?.documentSide !== 'back'
        ? {
            customerDocumentId: existingEntry.customerDocumentId,
            version: existingEntry.version || 1,
            linkedAt: existingEntry.linkedAt || newRef.linkedAt,
            documentSide: 'front' as const,
          }
        : undefined);
    const prevBack =
      existingEntry?.back ||
      (existingEntry?.customerDocumentId && existingEntry?.documentSide === 'back'
        ? {
            customerDocumentId: existingEntry.customerDocumentId,
            version: existingEntry.version || 1,
            linkedAt: existingEntry.linkedAt || newRef.linkedAt,
            documentSide: 'back' as const,
          }
        : undefined);
    return {
      ...newRef,
      front: documentSide === 'front' ? newRef : prevFront,
      back: documentSide === 'back' ? newRef : prevBack,
    };
  }
  return newRef;
}

async function archiveCustomerDocRef(params: {
  customerId: string;
  documentType: 'passport' | 'alien_registration_card' | 'profile_image';
  fileName: string;
  driveFileId: string;
  webViewLink: string;
  size: number;
  mimeType: string;
  currentUserId: string;
  currentUserName: string;
  taskId?: string;
  documentSide?: 'front' | 'back';
}): Promise<string | null> {
  let category = '기타';
  if (params.documentType === 'profile_image') category = '프로필사진';
  else if (params.documentType === 'passport') category = '여권';
  else if (params.documentType === 'alien_registration_card') {
    category =
      params.documentSide === 'front'
        ? '외국인등록증_앞면'
        : params.documentSide === 'back'
          ? '외국인등록증_뒷면'
          : '외국인등록증';
  }
  return syncCustomerDocumentReference(
    params.customerId,
    category,
    params.fileName,
    params.driveFileId,
    params.webViewLink,
    params.size,
    params.mimeType,
    params.currentUserId,
    params.currentUserName,
    params.taskId,
    params.documentSide
  );
}

async function fetchLatestCustomerDocs(customerId: string): Promise<{
  passport?: any;
  alien_registration_card?: any;
  alien_registration_card_back?: any;
  profile_image?: any;
}> {
  const snap = await getDocs(
    query(collection(db, 'customer_documents'), where('customerId', '==', customerId))
  );
  const docsObj: {
    passport?: any;
    alien_registration_card?: any;
    alien_registration_card_back?: any;
    profile_image?: any;
  } = {};
  snap.docs.forEach((docSnap) => {
    const data: any = { ...docSnap.data(), id: docSnap.id };
    if (data.status === 'deleted') return;
    if (data.status === 'active' && data.isCurrent === true) {
      if (data.documentType === 'passport') {
        docsObj.passport = data;
      } else if (data.documentType === 'profile_image') {
        docsObj.profile_image = data;
      } else if (data.documentType === 'alien_registration_card') {
        if (data.documentSide === 'back') {
          docsObj.alien_registration_card_back = data;
        } else {
          docsObj.alien_registration_card = data;
        }
      }
    }
  });
  return docsObj;
}

/**
 * 업무 저장 시 첨부된 모든 파일을 백그라운드에서 안전하게 업로드합니다.
 * 1) 드라이브 폴더(고객/구직자/업무)를 최초 1회만 준비 (중복 폴더 생성 원천 차단)
 * 2) 모든 파일을 동시 3개 제한으로 업로드
 * 3) 실패한 파일만 목록으로 표시하고 캐시된 폴더 ID로 재시도 가능
 */
export function enqueueTaskBackgroundUploads(
  snapshot: TaskBackgroundUploadSnapshot
): string | null {
  const items: BackgroundUploadItemSpec<PreparedUploadFolders>[] = [];

  const needsCommonFolder = Boolean(
    snapshot.passportFile ||
      snapshot.arcFile ||
      snapshot.pendingResidenceCardFiles.length > 0 ||
      snapshot.pendingLocalTaskFiles.some((lf) => Boolean(lf.registerAsLatestDocType)) ||
      (snapshot.isForeignerJobSeeker &&
        (snapshot.profilePhotoFile ||
          snapshot.arcFrontFile ||
          snapshot.arcBackFile ||
          snapshot.commonFiles.length > 0))
  );

  const needsSeekerFolder = Boolean(
    snapshot.isForeignerJobSeeker &&
      snapshot.jobSeekerId &&
      snapshot.managementNo &&
      (snapshot.checklistFile ||
        snapshot.additionalFiles.length > 0 ||
        !snapshot.existingSeekerDriveFolderId)
  );

  const needsTaskFolder = Boolean(
    snapshot.taskId &&
      !snapshot.existingTaskDriveFolderId &&
      (snapshot.pendingFiles.length > 0 ||
        snapshot.pendingLocalTaskFiles.some((lf) => !lf.registerAsLatestDocType) ||
        (Boolean(snapshot.checklistFile) && !snapshot.isForeignerJobSeeker))
  );

  // Helper for standard seeker files (profilePhoto, arcFront, arcBack, seeker checklist)
  const addSeekerStandardItem = (
    file: File,
    category: '프로필사진' | '외국인등록증_앞면' | '외국인등록증_뒷면' | '체크리스트',
    nameSuffix: string,
    targetKind: 'common' | 'seeker',
    isProfilePhoto = false
  ) => {
    items.push({
      id: `seeker-std-${category}-${file.name}`,
      name: file.name || category,
      category,
      size: file.size || 1,
      run: async (ctx, onFilePct) => {
        const targetFolderId =
          targetKind === 'common'
            ? ctx.commonFolderId || ctx.seekerFolderId
            : ctx.seekerFolderId;
        if (!targetFolderId) {
          throw new Error(
            targetKind === 'common'
              ? '고객 Google Drive 폴더를 준비하지 못했습니다.'
              : '구직자 Google Drive 폴더를 준비하지 못했습니다.'
          );
        }

        const oldFilesToTrash = (snapshot.existingSeekerFilesSnapshot || []).filter(
          (f: any) => f.category === category
        );
        const ext = file.name.includes('.') ? file.name.split('.').pop() : '';
        let docLabel = nameSuffix;
        if (nameSuffix === '프로필사진' || nameSuffix === '프로필 사진') docLabel = '프로필 사진';
        else if (nameSuffix === '구직자_체크리스트' || nameSuffix === '체크리스트') docLabel = '체크리스트';
        const personName = getPersonNameWithKor(snapshot.customerName, snapshot.customerNameKor);
        const customFileName = ext ? `${personName}_${docLabel}.${ext}` : `${personName}_${docLabel}`;
        const renamedFile = new File([file], customFileName, { type: file.type });

        const driveResult = await uploadFileToDrive(
          renamedFile,
          category === '프로필사진' ? '공통서류' : category,
          snapshot.customerName,
          onFilePct,
          undefined,
          undefined,
          targetFolderId
        );
        if (!driveResult?.id) {
          throw new Error('Google Drive 업로드 결과를 받지 못했습니다.');
        }

        const { fileScope, scopeKey } = getUploadFileScopeAndKey(category, renamedFile.name, {
          customerId: snapshot.customerId,
          jobSeekerId: snapshot.jobSeekerId,
          taskId: snapshot.taskId,
        });

        await addUnifiedFile(
          {
            customerId: snapshot.customerId,
            taskId: snapshot.taskId,
            managementNo: snapshot.managementNo,
            jobSeekerId: snapshot.jobSeekerId,
            driveFileId: driveResult.id,
            driveFolderId: targetFolderId,
            webViewLink: driveResult.webViewLink || '',
            data: driveResult.webViewLink || '',
            category,
            name: renamedFile.name,
            size: renamedFile.size,
            type: renamedFile.type,
            uploadedById: snapshot.currentUserId,
            uploadedByName: snapshot.currentUserName,
            uploadedAt: new Date().toISOString(),
            fileScope,
            scopeKey,
          },
          { uid: snapshot.currentUserId, displayName: snapshot.currentUserName }
        );

        for (const oldFile of oldFilesToTrash) {
          if (oldFile?.id) {
            await removeUnifiedFile(oldFile.id).catch(() => {});
          }
        }

        if (isProfilePhoto) {
          ctx.uploadedPhotoFileId = driveResult.id;
          ctx.uploadedPhotoUrl = `/api/drive-action?action=GET_IMAGE&fileId=${driveResult.id}`;
        }
      },
    });
  };

  // 1. Seeker files (when isForeignerJobSeeker)
  if (snapshot.isForeignerJobSeeker) {
    if (snapshot.profilePhotoFile) {
      addSeekerStandardItem(snapshot.profilePhotoFile, '프로필사진', '프로필사진', 'common', true);
    }
    if (snapshot.arcFrontFile) {
      addSeekerStandardItem(snapshot.arcFrontFile, '외국인등록증_앞면', '외국인등록증_앞면', 'common');
    }
    if (snapshot.arcBackFile) {
      addSeekerStandardItem(snapshot.arcBackFile, '외국인등록증_뒷면', '외국인등록증_뒷면', 'common');
    }
    if (snapshot.checklistFile) {
      addSeekerStandardItem(snapshot.checklistFile, '체크리스트', '구직자_체크리스트', 'seeker');
    }

    snapshot.commonFiles.forEach((f, idx) => {
      items.push({
        id: `seeker-common-${idx}-${f.name}`,
        name: f.name,
        category: '공통서류',
        size: f.size || 1,
        run: async (ctx, onFilePct) => {
          const targetFolderId = ctx.commonFolderId || ctx.seekerFolderId;
          if (!targetFolderId) {
            throw new Error('고객 Google Drive 공통 폴더를 준비하지 못했습니다.');
          }
          const driveResult = await uploadFileToDrive(
            f,
            '공통서류',
            snapshot.customerName,
            onFilePct,
            undefined,
            undefined,
            targetFolderId
          );
          if (!driveResult?.id) {
            throw new Error('Google Drive 업로드 결과를 받지 못했습니다.');
          }
          const { fileScope, scopeKey } = getUploadFileScopeAndKey('공통서류', f.name, {
            customerId: snapshot.customerId,
            jobSeekerId: snapshot.jobSeekerId,
            taskId: snapshot.taskId,
          });
          await addUnifiedFile(
            {
              customerId: snapshot.customerId,
              taskId: snapshot.taskId,
              managementNo: snapshot.managementNo,
              jobSeekerId: snapshot.jobSeekerId,
              driveFileId: driveResult.id,
              driveFolderId: targetFolderId,
              webViewLink: driveResult.webViewLink || '',
              data: driveResult.webViewLink || '',
              category: '공통서류',
              name: f.name,
              size: f.size,
              type: f.type,
              uploadedById: snapshot.currentUserId,
              uploadedByName: snapshot.currentUserName,
              uploadedAt: new Date().toISOString(),
              fileScope,
              scopeKey,
            },
            { uid: snapshot.currentUserId, displayName: snapshot.currentUserName }
          );
        },
      });
    });

    snapshot.additionalFiles.forEach((item, idx) => {
      const displayName = item.name || item.file.name;
      items.push({
        id: `seeker-additional-${idx}-${displayName}`,
        name: displayName,
        category: '추가첨부파일',
        size: item.file.size || 1,
        run: async (ctx, onFilePct) => {
          if (!ctx.seekerFolderId) {
            throw new Error('구직자 Google Drive 폴더를 준비하지 못했습니다.');
          }
          const renamedFile = new File([item.file], displayName, { type: item.file.type });
          const driveResult = await uploadFileToDrive(
            renamedFile,
            '기타',
            snapshot.customerName,
            onFilePct,
            undefined,
            undefined,
            ctx.seekerFolderId
          );
          if (!driveResult?.id) {
            throw new Error('Google Drive 업로드 결과를 받지 못했습니다.');
          }
          const { fileScope, scopeKey } = getUploadFileScopeAndKey('추가첨부파일', displayName, {
            customerId: snapshot.customerId,
            jobSeekerId: snapshot.jobSeekerId,
            taskId: snapshot.taskId,
          });
          await addUnifiedFile(
            {
              customerId: snapshot.customerId,
              taskId: snapshot.taskId,
              managementNo: snapshot.managementNo,
              jobSeekerId: snapshot.jobSeekerId,
              driveFileId: driveResult.id,
              driveFolderId: ctx.seekerFolderId,
              webViewLink: driveResult.webViewLink || '',
              data: driveResult.webViewLink || '',
              category: '추가첨부파일',
              name: displayName,
              size: item.file.size,
              type: item.file.type,
              uploadedById: snapshot.currentUserId,
              uploadedByName: snapshot.currentUserName,
              uploadedAt: new Date().toISOString(),
              fileScope,
              scopeKey,
            },
            { uid: snapshot.currentUserId, displayName: snapshot.currentUserName }
          );
        },
      });
    });
  } else if (snapshot.checklistFile) {
    // 2. Standalone checklist file (non-job-seeker task)
    const checklistFile = snapshot.checklistFile;
    items.push({
      id: `standalone-checklist-${checklistFile.name}`,
      name: checklistFile.name || '체크리스트',
      category: '체크리스트',
      size: checklistFile.size || 1,
      run: async (ctx, onFilePct) => {
        const today = format(new Date(), 'yyMMdd');
        const cName = snapshot.customerName || '알수없음';
        const lastDotIndex = checklistFile.name.lastIndexOf('.');
        const ext = lastDotIndex !== -1 ? checklistFile.name.substring(lastDotIndex) : '';
        const finalFileName = `${today}_${cName}_체크리스트${ext}`;
        const uploadFileObj = new File([checklistFile], finalFileName, { type: checklistFile.type });

        const driveFile = await uploadFileToDrive(
          uploadFileObj,
          '업무 제출서류',
          cName,
          onFilePct,
          undefined,
          `${today}_신규업무`,
          ctx.taskFolderId || undefined
        );
        if (!driveFile?.id) {
          throw new Error('Google Drive 업로드 결과를 받지 못했습니다.');
        }

        if (snapshot.taskId) {
          await addUnifiedFile(
            {
              taskId: snapshot.taskId,
              customerId: snapshot.customerId,
              jobSeekerId: snapshot.jobSeekerId,
              managementNo: snapshot.managementNo,
              name: uploadFileObj.name,
              size: uploadFileObj.size,
              type: uploadFileObj.type,
              data: driveFile.webViewLink || '',
              driveFileId: driveFile.id,
              driveFolderId: ctx.taskFolderId || driveFile.folderId || '',
              webViewLink: driveFile.webViewLink || '',
              category: '체크리스트',
              uploadedById: snapshot.currentUserId,
              uploadedByName: snapshot.currentUserName,
              uploadedAt: new Date().toISOString(),
            },
            { uid: snapshot.currentUserId, displayName: snapshot.currentUserName }
          );
        }
      },
    });
  }

  // 3. Selected passportFile / arcFile (standard customer docs)
  if (snapshot.passportFile) {
    const selectedPassport = snapshot.passportFile;
    items.push({
      id: `std-passport-${selectedPassport.name}`,
      name: selectedPassport.name || '여권',
      category: '여권',
      size: selectedPassport.size || 1,
      run: async (ctx, onFilePct) => {
        if (!snapshot.customerId) {
          throw new Error('고객 정보가 확정되지 않았습니다.');
        }
        await uploadOrReplaceCustomerStandardFile({
          file: selectedPassport,
          category: '여권',
          customerId: snapshot.customerId,
          customerName: snapshot.customerName,
          customerNameKor: snapshot.customerNameKor,
          customerContact: snapshot.customerContact,
          taskId: snapshot.taskId,
          jobSeekerId: snapshot.jobSeekerId,
          managementNo: snapshot.managementNo,
          currentUserId: snapshot.currentUserId,
          currentUserName: snapshot.currentUserName,
          folderCache: ctx.folderCache,
          onProgress: onFilePct,
        });
        ctx.uploadedPassport = true;
      },
    });
  }

  if (snapshot.arcFile) {
    const selectedArc = snapshot.arcFile;
    items.push({
      id: `std-arc-${selectedArc.name}`,
      name: selectedArc.name || '외국인등록증',
      category: '외국인등록증',
      size: selectedArc.size || 1,
      run: async (ctx, onFilePct) => {
        if (!snapshot.customerId) {
          throw new Error('고객 정보가 확정되지 않았습니다.');
        }
        await uploadOrReplaceCustomerStandardFile({
          file: selectedArc,
          category: '외국인등록증',
          customerId: snapshot.customerId,
          customerName: snapshot.customerName,
          customerNameKor: snapshot.customerNameKor,
          customerContact: snapshot.customerContact,
          taskId: snapshot.taskId,
          jobSeekerId: snapshot.jobSeekerId,
          managementNo: snapshot.managementNo,
          currentUserId: snapshot.currentUserId,
          currentUserName: snapshot.currentUserName,
          folderCache: ctx.folderCache,
          onProgress: onFilePct,
        });
        ctx.uploadedArc = true;
      },
    });
  }

  // Helper for uploadAsLatestDocument in background (uses pre-resolved commonFolderId)
  const uploadLatestCommonDocInBg = async (
    ctx: PreparedUploadFolders,
    file: File,
    documentType: 'passport' | 'alien_registration_card' | 'profile_image',
    docName: string | undefined,
    documentSide: 'front' | 'back' | undefined,
    documentGroupId: string | undefined,
    onFilePct: (pct: number) => void
  ) => {
    if (!snapshot.customerId) {
      throw new Error('고객 정보가 확정되지 않아 파일을 업로드할 수 없습니다.');
    }
    const targetFolderId = ctx.commonFolderId;
    if (!targetFolderId) {
      throw new Error('고객 Google Drive 공통 폴더를 준비하지 못했습니다.');
    }

    const kstTime = getKSTFormattedDateTime();
    const lastDotIndex = file.name.lastIndexOf('.');
    const ext = lastDotIndex !== -1 ? file.name.substring(lastDotIndex) : '';
    const baseDocName =
      docName ||
      (documentType === 'passport'
        ? '여권 사본'
        : documentType === 'profile_image'
          ? '여권 사진'
          : '외국인등록증');
    const finalFileName = `${baseDocName}_${kstTime}${ext}`;
    const uploadFileObj = new File([file], finalFileName, { type: file.type });

    const driveFile = await uploadFileToDrive(
      uploadFileObj,
      '고객 공통서류',
      snapshot.customerName || '알수없음',
      onFilePct,
      undefined,
      undefined,
      targetFolderId
    );
    if (!driveFile?.id) {
      throw new Error('Google Drive 업로드 결과를 받지 못했습니다.');
    }

    const newDocId = await archiveCustomerDocRef({
      customerId: snapshot.customerId,
      documentType,
      fileName: uploadFileObj.name,
      driveFileId: driveFile.id,
      webViewLink: driveFile.webViewLink || '',
      size: uploadFileObj.size,
      mimeType: uploadFileObj.type || 'application/octet-stream',
      currentUserId: snapshot.currentUserId,
      currentUserName: snapshot.currentUserName,
      taskId: snapshot.taskId,
      documentSide,
    });

    if (newDocId) {
      ctx.uploadedResidenceCardDocs.push({
        docId: newDocId,
        documentType,
        documentSide,
      });

      const docCategory =
        documentType === 'passport'
          ? '여권'
          : documentType === 'profile_image'
            ? '프로필사진'
            : documentSide === 'front'
              ? '외국인등록증_앞면'
              : documentSide === 'back'
                ? '외국인등록증_뒷면'
                : '외국인등록증';

      const existingSameCategory = (snapshot.existingTaskFilesSnapshot || []).find(
        (f: any) => f.category === docCategory && f.status !== 'archived' && f.isArchived !== true
      );
      const unifiedPayload = {
        customerId: snapshot.customerId,
        taskId: snapshot.taskId,
        jobSeekerId: snapshot.jobSeekerId,
        managementNo: snapshot.managementNo,
        name: uploadFileObj.name,
        size: uploadFileObj.size,
        type: uploadFileObj.type,
        data: driveFile.webViewLink || '',
        driveFileId: driveFile.id,
        driveFolderId: targetFolderId,
        webViewLink: driveFile.webViewLink || '',
        category: docCategory,
        fileScope: 'CUSTOMER' as const,
        scopeKey: `CUSTOMER:${snapshot.customerId}`,
        skipCustomerDocSync: true,
      };
      const updaterProfile = {
        uid: snapshot.currentUserId,
        displayName: snapshot.currentUserName,
      };
      if (existingSameCategory?.id) {
        try {
          await replaceUnifiedFile(existingSameCategory.id, unifiedPayload, updaterProfile, {
            skipCustomerDocSync: true,
          });
        } catch {
          await addUnifiedFile(unifiedPayload, updaterProfile);
        }
      } else {
        await addUnifiedFile(unifiedPayload, updaterProfile);
      }

      if (documentType === 'profile_image') {
        ctx.uploadedPhotoFileId = driveFile.id;
        ctx.uploadedPhotoUrl = `/api/drive-action?action=GET_IMAGE&fileId=${driveFile.id}`;
      }
    }
  };

  // 4. Queued residence card files
  snapshot.pendingResidenceCardFiles.forEach((rf) => {
    items.push({
      id: `res-${rf.id}`,
      name: rf.file.name || rf.docName,
      category: '외국인등록증',
      size: rf.file.size || 1,
      run: async (ctx, onFilePct) => {
        await uploadLatestCommonDocInBg(
          ctx,
          rf.file,
          'alien_registration_card',
          rf.docName,
          rf.side === 'front' ? 'front' : rf.side === 'back' ? 'back' : undefined,
          rf.documentGroupId,
          onFilePct
        );
      },
    });
  });

  // 5. Queued local task attachment files
  snapshot.pendingLocalTaskFiles.forEach((lf) => {
    items.push({
      id: `local-${lf.id}`,
      name: lf.name || lf.file.name,
      category: lf.category || '추가첨부파일',
      size: lf.file.size || 1,
      run: async (ctx, onFilePct) => {
        if (lf.registerAsLatestDocType) {
          await uploadLatestCommonDocInBg(
            ctx,
            lf.file,
            lf.registerAsLatestDocType,
            lf.docName,
            undefined,
            undefined,
            onFilePct
          );
          return;
        }

        const today = format(new Date(), 'yyMMdd');
        const docFolder = snapshot.driveTaskContent || '신규업무';
        let finalSubfolder = `${today}_${docFolder}`;
        const formattedDateTime = format(new Date(), 'yyMMdd_HHmmss');
        const lastDotIndex = lf.file.name.lastIndexOf('.');
        const ext = lastDotIndex !== -1 && lastDotIndex !== 0 ? lf.file.name.substring(lastDotIndex) : '';
        const baseName = lastDotIndex !== -1 && lastDotIndex !== 0 ? lf.file.name.substring(0, lastDotIndex) : lf.file.name;

        let finalFileName = `${baseName}_${formattedDateTime}`;
        if (lf.docName) {
          const cleanDocName = lf.docName.replace(/\.[^/.]+$/, '');
          const isBasicDoc =
            cleanDocName.includes('표준규격사진') ||
            cleanDocName.includes('여권') ||
            cleanDocName.includes('외국인등록증');
          if (isBasicDoc) {
            let baseDocName = cleanDocName;
            if (cleanDocName.includes('표준규격사진')) baseDocName = '여권 사진';
            else if (cleanDocName.includes('여권')) baseDocName = '여권 사본';
            else if (cleanDocName.includes('외국인등록증')) baseDocName = '외국인등록증';
            finalFileName = `${baseDocName}_${formattedDateTime}`;
            finalSubfolder = '기본 서류';
          } else {
            finalFileName = `${cleanDocName}_${formattedDateTime}`;
          }
        }

        const uploadFileObj = new File([lf.file], `${finalFileName}${ext}`, { type: lf.file.type });
        const categoryVal = lf.docName || '기타';
        const { fileScope } = getUploadFileScopeAndKey(categoryVal, uploadFileObj.name, {
          customerId: snapshot.customerId,
          jobSeekerId: snapshot.jobSeekerId,
          taskId: snapshot.taskId,
        });

        const targetFolderId =
          fileScope === 'CUSTOMER'
            ? ctx.commonFolderId || ctx.taskFolderId
            : ctx.taskFolderId;

        const driveFile = await uploadFileToDrive(
          uploadFileObj,
          '업무 제출서류',
          snapshot.customerName || '알수없음',
          onFilePct,
          undefined,
          finalSubfolder,
          targetFolderId || undefined
        );
        if (!driveFile?.id) {
          throw new Error('Google Drive 업로드 결과를 받지 못했습니다.');
        }

        await addUnifiedFile(
          {
            taskId: snapshot.taskId,
            customerId: snapshot.customerId,
            jobSeekerId: snapshot.jobSeekerId,
            managementNo: snapshot.managementNo,
            name: uploadFileObj.name,
            size: uploadFileObj.size,
            type: uploadFileObj.type,
            data: driveFile.webViewLink || '',
            driveFileId: driveFile.id,
            driveFolderId: targetFolderId || driveFile.folderId || '',
            webViewLink: driveFile.webViewLink || '',
            category: categoryVal,
            uploadedById: snapshot.currentUserId,
            uploadedByName: snapshot.currentUserName,
            uploadedAt: new Date().toISOString(),
          },
          { uid: snapshot.currentUserId, displayName: snapshot.currentUserName }
        );

        const isPhotoFile =
          uploadFileObj.name.includes('여권 사진') ||
          uploadFileObj.name.includes('여권사진') ||
          uploadFileObj.name.includes('프로필사진') ||
          uploadFileObj.name.includes('프로필 사진');
        if (isPhotoFile) {
          ctx.uploadedPhotoFileId = driveFile.id;
          ctx.uploadedPhotoUrl = `/api/drive-action?action=GET_IMAGE&fileId=${driveFile.id}`;
        }
      },
    });
  });

  // 6. Pre-uploaded pendingFiles (move folder if needed + record metadata + archive common docs)
  snapshot.pendingFiles.forEach((file, idx) => {
    items.push({
      id: `pending-${idx}-${file.name}`,
      name: file.name || '첨부파일',
      category: file.category || '추가첨부파일',
      size: file.size || 1,
      run: async (ctx, onFilePct) => {
        const categoryVal = file.category || '기타';
        const { fileScope, scopeKey } = getUploadFileScopeAndKey(categoryVal, file.name, {
          customerId: snapshot.customerId,
          jobSeekerId: snapshot.jobSeekerId,
          taskId: snapshot.taskId,
        });

        let finalFileDriveFolderId = file.driveFolderId || '';
        let finalFileWebViewLink = file.webViewLink || '';

        if (
          fileScope === 'TASK' &&
          ctx.taskFolderId &&
          file.driveFileId &&
          file.driveFolderId !== ctx.taskFolderId
        ) {
          try {
            const moveRes = await moveDriveFile(
              file.driveFileId,
              ctx.taskFolderId,
              file.driveFolderId || undefined
            );
            if (moveRes.success) {
              finalFileDriveFolderId = ctx.taskFolderId;
              if (moveRes.file?.webViewLink) {
                finalFileWebViewLink = moveRes.file.webViewLink;
              }
            }
          } catch (moveErr) {
            console.warn(`Failed to move pending file ${file.name} to task folder:`, moveErr);
          }
        }

        await addUnifiedFile(
          {
            taskId: snapshot.taskId,
            customerId: snapshot.customerId,
            jobSeekerId: snapshot.jobSeekerId,
            managementNo: snapshot.managementNo,
            name: file.name,
            size: file.size,
            type: file.type,
            data: finalFileWebViewLink || file.data,
            driveFileId: file.driveFileId,
            driveFolderId: finalFileDriveFolderId,
            webViewLink: finalFileWebViewLink || '',
            category: categoryVal,
            uploadedById: snapshot.currentUserId,
            uploadedByName: snapshot.currentUserName,
            uploadedAt: new Date().toISOString(),
            fileScope,
            scopeKey,
          },
          { uid: snapshot.currentUserId, displayName: snapshot.currentUserName }
        );

        if (snapshot.customerId && file.driveFileId) {
          const resolved = resolveCommonDocumentType(categoryVal, file.name);
          if (resolved) {
            await archiveCustomerDocRef({
              customerId: snapshot.customerId,
              documentType: resolved.documentType,
              fileName: file.name,
              driveFileId: file.driveFileId,
              webViewLink: finalFileWebViewLink || '',
              size: file.size,
              mimeType: file.type || 'application/octet-stream',
              currentUserId: snapshot.currentUserId,
              currentUserName: snapshot.currentUserName,
              taskId: snapshot.taskId,
              documentSide: resolved.documentSide,
            });
          }
        }

        onFilePct(100);
      },
    });
  });

  if (items.length === 0) return null;

  return enqueueBackgroundUpload<PreparedUploadFolders>({
    label: snapshot.label,
    concurrency: 3,
    prepareFolders: async () => {
      const folderCache = createSaveFolderCache();
      let commonFolderId = '';
      let seekerFolderId = snapshot.existingSeekerDriveFolderId || '';
      let taskFolderId = snapshot.existingTaskDriveFolderId || '';

      const customerMeta = {
        name: snapshot.customerName,
        nameKor: snapshot.customerNameKor,
        contact: snapshot.customerContact,
      };

      // Step 1: Ensure customer parent folder ONCE BEFORE any subfolder creation (prevents duplicate folders!)
      if (snapshot.customerId && (needsCommonFolder || needsSeekerFolder || needsTaskFolder)) {
        const custFolderRes = await ensureCustomerFolderCached(
          folderCache,
          snapshot.customerId,
          snapshot.customerDisplayNameForFolder || customerMeta
        );
        commonFolderId = custFolderRes?.subfolders?.common || custFolderRes?.folderId || '';
        if (custFolderRes?.folderId && !snapshot.existingCustomerDriveFolderId) {
          updateDoc(doc(db, 'customers', snapshot.customerId), {
            driveFolderId: custFolderRes.folderId,
          }).catch((e) => console.warn('[TaskSave:BG] Failed to persist customer driveFolderId:', e));
        }
      }

      // Step 2: Parent customer folder is guaranteed & cached -> create seeker & task subfolders ONCE in parallel
      const subfolderTasks: Promise<void>[] = [];

      if (needsSeekerFolder && snapshot.customerId && snapshot.managementNo) {
        subfolderTasks.push(
          ensureJobSeekerFolderCached(
            folderCache,
            snapshot.customerId,
            snapshot.managementNo,
            customerMeta
          ).then(async (folderRes) => {
            if (folderRes?.driveFolderId) {
              seekerFolderId = folderRes.driveFolderId;
              await updateDoc(doc(db, 'foreign_job_seekers', snapshot.jobSeekerId), {
                driveFolderId: folderRes.driveFolderId,
                driveFolderName: folderRes.driveFolderName,
                driveFolderWebViewLink: folderRes.driveFolderWebViewLink,
              }).catch(() => {});
            }
          })
        );
      }

      if (needsTaskFolder && snapshot.customerId && snapshot.taskId) {
        subfolderTasks.push(
          ensureTaskFolderCached(folderCache, {
            customerId: snapshot.customerId,
            taskId: snapshot.taskId,
            serialNumber: snapshot.serialNumber,
            taskContent: snapshot.driveTaskContent,
            customerName: snapshot.customerName,
          }).then(async (taskFolderRes) => {
            if (taskFolderRes?.driveFolderId) {
              taskFolderId = taskFolderRes.driveFolderId;
              await updateDoc(doc(db, 'tasks', snapshot.taskId), {
                driveFolderId: taskFolderRes.driveFolderId,
                driveFolderWebViewLink: taskFolderRes.driveFolderWebViewLink,
                driveFolderName: taskFolderRes.driveFolderName,
              }).catch(() => {});
            }
          })
        );
      }

      if (subfolderTasks.length > 0) {
        await Promise.all(subfolderTasks);
      }

      return {
        folderCache,
        commonFolderId,
        seekerFolderId,
        taskFolderId,
        uploadedPhotoUrl: '',
        uploadedPhotoFileId: '',
        uploadedPassport: false,
        uploadedArc: false,
        uploadedResidenceCardDocs: [],
      };
    },
    items,
    onBatchComplete: async (ctx) => {
      const postTasks: Promise<any>[] = [];

      // 1. Update linkedDocuments on task if any standard/residence-card customer docs uploaded
      if (
        snapshot.taskId &&
        snapshot.customerId &&
        (ctx.uploadedPassport || ctx.uploadedArc || ctx.uploadedResidenceCardDocs.length > 0)
      ) {
        postTasks.push(
          (async () => {
            const taskSnap = await getDoc(doc(db, 'tasks', snapshot.taskId));
            const currentLinked: Record<string, any> = taskSnap.exists()
              ? { ...(taskSnap.data()?.linkedDocuments || snapshot.linkedDocumentsSnapshot || {}) }
              : { ...(snapshot.linkedDocumentsSnapshot || {}) };

            let changed = false;

            for (const entry of ctx.uploadedResidenceCardDocs) {
              const docSnap = await getDoc(doc(db, 'customer_documents', entry.docId));
              const version = docSnap.exists() ? docSnap.data()?.version || 1 : 1;
              const linkedAt = new Date().toISOString();
              const newRef = {
                customerDocumentId: entry.docId,
                version,
                linkedAt,
                ...(entry.documentSide ? { documentSide: entry.documentSide } : {}),
              };
              currentLinked[entry.documentType] = buildNewLinkedDocEntry(
                entry.documentType,
                currentLinked[entry.documentType],
                newRef,
                entry.documentSide
              );
              changed = true;
            }

            if (ctx.uploadedPassport || ctx.uploadedArc) {
              const latestDocs = await fetchLatestCustomerDocs(snapshot.customerId);
              if (ctx.uploadedPassport && latestDocs.passport) {
                currentLinked.passport = {
                  customerDocumentId: latestDocs.passport.id,
                  version: latestDocs.passport.version,
                  linkedAt: latestDocs.passport.uploadedAt || new Date().toISOString(),
                };
                changed = true;
              }
              const arcFront = latestDocs.alien_registration_card;
              const arcBack = latestDocs.alien_registration_card_back;
              if (ctx.uploadedArc && (arcFront || arcBack)) {
                if (arcFront && arcBack) {
                  const latest =
                    (arcBack.uploadedAt || '') >= (arcFront.uploadedAt || '') ? arcBack : arcFront;
                  currentLinked.alien_registration_card = {
                    customerDocumentId: latest.id,
                    version: latest.version,
                    linkedAt: latest.uploadedAt || new Date().toISOString(),
                    front: {
                      customerDocumentId: arcFront.id,
                      version: arcFront.version,
                      linkedAt: arcFront.uploadedAt || new Date().toISOString(),
                      documentSide: 'front',
                    },
                    back: {
                      customerDocumentId: arcBack.id,
                      version: arcBack.version,
                      linkedAt: arcBack.uploadedAt || new Date().toISOString(),
                      documentSide: 'back',
                    },
                  };
                } else {
                  const latestArc = (arcFront || arcBack)!;
                  const side = (latestArc as any).documentSide as 'front' | 'back' | undefined;
                  currentLinked.alien_registration_card = {
                    customerDocumentId: latestArc.id,
                    version: latestArc.version,
                    linkedAt: latestArc.uploadedAt || new Date().toISOString(),
                    ...(side
                      ? {
                          documentSide: side,
                          [side]: {
                            customerDocumentId: latestArc.id,
                            version: latestArc.version,
                            linkedAt: latestArc.uploadedAt || new Date().toISOString(),
                            documentSide: side,
                          },
                        }
                      : {}),
                  };
                }
                changed = true;
              }
            }

            if (changed) {
              await updateDoc(doc(db, 'tasks', snapshot.taskId), {
                linkedDocuments: currentLinked,
              });
            }
          })()
        );
      }

      // 2. Update photoUrl / profilePhotoUrl across seeker, customer, and task
      if (ctx.uploadedPhotoUrl) {
        const photoPayload = {
          photoUrl: ctx.uploadedPhotoUrl,
          profilePhotoUrl: ctx.uploadedPhotoUrl,
          ...(ctx.uploadedPhotoFileId ? { profilePhotoFileId: ctx.uploadedPhotoFileId } : {}),
          profilePhotoUpdatedAt: Date.now(),
        };
        if (snapshot.jobSeekerId) {
          postTasks.push(
            updateDoc(doc(db, 'foreign_job_seekers', snapshot.jobSeekerId), photoPayload)
          );
        }
        if (snapshot.customerId) {
          postTasks.push(updateDoc(doc(db, 'customers', snapshot.customerId), photoPayload));
        }
        if (snapshot.taskId) {
          if (isOwnTaskScope()) {
            postTasks.push(
              updateDoc(doc(db, 'tasks', snapshot.taskId), {
                customerPhotoUrl: ctx.uploadedPhotoUrl,
                photoUrl: ctx.uploadedPhotoUrl,
              }).catch(() =>
                callEntitySyncApi('SYNC_JOB_SEEKER_TO_TASKS', {
                  mode: 'photoOnly',
                  seekerId: snapshot.jobSeekerId,
                  photoUrl: ctx.uploadedPhotoUrl,
                  seekerData: {
                    id: snapshot.jobSeekerId,
                    taskId: snapshot.taskId,
                    customerId: snapshot.customerId,
                    managementNo: snapshot.managementNo,
                    photoUrl: ctx.uploadedPhotoUrl,
                  },
                })
              )
            );
          } else {
            postTasks.push(
              updateDoc(doc(db, 'tasks', snapshot.taskId), {
                customerPhotoUrl: ctx.uploadedPhotoUrl,
                photoUrl: ctx.uploadedPhotoUrl,
              })
            );
          }
        }
      }

      if (postTasks.length > 0) {
        await Promise.allSettled(postTasks);
      }
    },
  });
}
