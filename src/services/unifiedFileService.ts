import { db } from '../firebase';
import { collection, query, where, getDocs, doc, getDoc, addDoc, deleteDoc, onSnapshot } from 'firebase/firestore';
import { trashDriveFile } from './googleApiService';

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
  // Link hints
  customerId?: string;
  jobSeekerId?: string;
  foreignJobSeekerId?: string;
  taskId?: string;
  managementNo?: string;
  customerName?: string;
  registrationNumber?: string;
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
    } catch (e) {
      console.warn('resolveFileEntityLinks: Failed to fetch task', e);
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
          if (!taskId && sData.taskId) taskId = sData.taskId;
        }
      }
      if (!taskId) {
        const qTask = query(collection(db, 'tasks'), where('managementNo', '==', managementNo));
        const snapTask = await getDocs(qTask);
        if (!snapTask.empty) {
          const tDoc = snapTask.docs[0];
          const tData = tDoc.data();
          taskId = tDoc.id;
          if (!customerId && tData.customerId) customerId = tData.customerId;
          if (!jobSeekerId && (tData.jobSeekerId || tData.foreignJobSeekerId)) {
            jobSeekerId = tData.jobSeekerId || tData.foreignJobSeekerId;
          }
        }
      }
    } catch (e) {
      console.warn('resolveFileEntityLinks: Failed to fetch by managementNo', e);
    }
  }

  // 4. Resolve from customerId if jobSeekerId/taskId missing
  if (customerId && (!jobSeekerId || !taskId || !managementNo)) {
    try {
      if (!jobSeekerId || !managementNo) {
        const qSeeker = query(collection(db, 'foreign_job_seekers'), where('customerId', '==', customerId));
        const snapSeeker = await getDocs(qSeeker);
        if (snapSeeker.docs.length === 1) { // Only if unambiguous single seeker
          const sDoc = snapSeeker.docs[0];
          const sData = sDoc.data();
          if (!jobSeekerId) jobSeekerId = sDoc.id;
          if (!managementNo && sData.managementNo) managementNo = sData.managementNo;
          if (!taskId && sData.taskId) taskId = sData.taskId;
        }
      }
      if (!taskId) {
        const qTask = query(collection(db, 'tasks'), where('customerId', '==', customerId));
        const snapTask = await getDocs(qTask);
        if (snapTask.docs.length === 1) { // Only if unambiguous single task
          const tDoc = snapTask.docs[0];
          const tData = tDoc.data();
          taskId = tDoc.id;
          if (!managementNo && tData.managementNo) managementNo = tData.managementNo;
          if (!jobSeekerId && (tData.jobSeekerId || tData.foreignJobSeekerId)) {
            jobSeekerId = tData.jobSeekerId || tData.foreignJobSeekerId;
          }
        }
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
    uploadedAt: payload.uploadedAt || new Date().toISOString()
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

/**
 * Real-time subscription to task_files using entity link parameters (taskId, customerId, jobSeekerId, managementNo).
 * Merges results from each distinct query and deduplicates by Firestore document ID and driveFileId.
 * Returns an unsubscribe function to clean up all active listeners.
 */
export function subscribeUnifiedFiles(
  links: {
    taskId?: string;
    customerId?: string;
    jobSeekerId?: string;
    foreignJobSeekerId?: string;
    managementNo?: string;
  },
  callback: (files: UnifiedFileRecord[]) => void,
  onError?: (err: any) => void
): () => void {
  const taskId = links.taskId?.trim() || '';
  const customerId = links.customerId?.trim() || '';
  const jobSeekerId = links.jobSeekerId?.trim() || links.foreignJobSeekerId?.trim() || '';
  const foreignJobSeekerId = links.foreignJobSeekerId?.trim() || '';
  const managementNo = links.managementNo?.trim() || '';

  const queriesToRun: { key: string; q: ReturnType<typeof query> }[] = [];

  if (taskId) {
    queriesToRun.push({
      key: `taskId:${taskId}`,
      q: query(collection(db, 'task_files'), where('taskId', '==', taskId))
    });
  }

  if (customerId) {
    queriesToRun.push({
      key: `customerId:${customerId}`,
      q: query(collection(db, 'task_files'), where('customerId', '==', customerId))
    });
  }

  if (jobSeekerId) {
    queriesToRun.push({
      key: `jobSeekerId:${jobSeekerId}`,
      q: query(collection(db, 'task_files'), where('jobSeekerId', '==', jobSeekerId))
    });

    if (foreignJobSeekerId && foreignJobSeekerId !== jobSeekerId) {
      queriesToRun.push({
        key: `foreignJobSeekerId:${foreignJobSeekerId}`,
        q: query(collection(db, 'task_files'), where('foreignJobSeekerId', '==', foreignJobSeekerId))
      });
    }
  }

  if (managementNo) {
    queriesToRun.push({
      key: `managementNo:${managementNo}`,
      q: query(collection(db, 'task_files'), where('managementNo', '==', managementNo))
    });
  }

  if (queriesToRun.length === 0) {
    callback([]);
    return () => {};
  }

  const queryResultsMap = new Map<number, UnifiedFileRecord[]>();
  const unsubs: (() => void)[] = [];

  const updateCombinedResults = () => {
    const allFiles: UnifiedFileRecord[] = [];
    queryResultsMap.forEach((records) => {
      allFiles.push(...records);
    });

    const seenDocIds = new Set<string>();
    const seenDriveFileIds = new Set<string>();
    const deduplicated: UnifiedFileRecord[] = [];

    for (const file of allFiles) {
      if (!file.id || seenDocIds.has(file.id)) continue;
      if (file.driveFileId && seenDriveFileIds.has(file.driveFileId)) continue;

      seenDocIds.add(file.id);
      if (file.driveFileId) {
        seenDriveFileIds.add(file.driveFileId);
      }
      deduplicated.push(file);
    }

    deduplicated.sort((a, b) => {
      if (a.uploadedAt && b.uploadedAt) {
        return b.uploadedAt.localeCompare(a.uploadedAt);
      }
      return (a.name || '').localeCompare(b.name || '');
    });

    callback(deduplicated);
  };

  queriesToRun.forEach(({ q }, idx) => {
    const unsub = onSnapshot(
      q,
      (snap) => {
        const records = snap.docs.map((d) => ({ id: d.id, ...(d.data() as any) } as UnifiedFileRecord));
        queryResultsMap.set(idx, records);
        updateCombinedResults();
      },
      (err) => {
        console.error(`subscribeUnifiedFiles listener [${idx}] error:`, err);
        if (onError) onError(err);
      }
    );
    unsubs.push(unsub);
  });

  return () => {
    unsubs.forEach((unsub) => unsub());
  };
}

/**
 * One-time fetch of task_files using entity link parameters (taskId, customerId, jobSeekerId, managementNo).
 * Merges and deduplicates results by doc ID and driveFileId.
 */
export async function getUnifiedFiles(links: {
  taskId?: string;
  customerId?: string;
  jobSeekerId?: string;
  foreignJobSeekerId?: string;
  managementNo?: string;
}): Promise<UnifiedFileRecord[]> {
  const taskId = links.taskId?.trim() || '';
  const customerId = links.customerId?.trim() || '';
  const jobSeekerId = links.jobSeekerId?.trim() || links.foreignJobSeekerId?.trim() || '';
  const foreignJobSeekerId = links.foreignJobSeekerId?.trim() || '';
  const managementNo = links.managementNo?.trim() || '';

  const queriesToRun: ReturnType<typeof query>[] = [];

  if (taskId) {
    queriesToRun.push(query(collection(db, 'task_files'), where('taskId', '==', taskId)));
  }
  if (customerId) {
    queriesToRun.push(query(collection(db, 'task_files'), where('customerId', '==', customerId)));
  }
  if (jobSeekerId) {
    queriesToRun.push(query(collection(db, 'task_files'), where('jobSeekerId', '==', jobSeekerId)));
    if (foreignJobSeekerId && foreignJobSeekerId !== jobSeekerId) {
      queriesToRun.push(query(collection(db, 'task_files'), where('foreignJobSeekerId', '==', foreignJobSeekerId)));
    }
  }
  if (managementNo) {
    queriesToRun.push(query(collection(db, 'task_files'), where('managementNo', '==', managementNo)));
  }

  if (queriesToRun.length === 0) return [];

  const allSnapshots = await Promise.all(queriesToRun.map((q) => getDocs(q)));
  const allFiles: UnifiedFileRecord[] = [];

  allSnapshots.forEach((snap) => {
    snap.docs.forEach((d) => {
      allFiles.push({ id: d.id, ...(d.data() as any) } as UnifiedFileRecord);
    });
  });

  const seenDocIds = new Set<string>();
  const seenDriveFileIds = new Set<string>();
  const deduplicated: UnifiedFileRecord[] = [];

  for (const file of allFiles) {
    if (!file.id || seenDocIds.has(file.id)) continue;
    if (file.driveFileId && seenDriveFileIds.has(file.driveFileId)) continue;

    seenDocIds.add(file.id);
    if (file.driveFileId) {
      seenDriveFileIds.add(file.driveFileId);
    }
    deduplicated.push(file);
  }

  deduplicated.sort((a, b) => {
    if (a.uploadedAt && b.uploadedAt) {
      return b.uploadedAt.localeCompare(a.uploadedAt);
    }
    return (a.name || '').localeCompare(b.name || '');
  });

  return deduplicated;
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
