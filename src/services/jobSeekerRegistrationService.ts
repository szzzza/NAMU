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
import { findExistingCustomer, mergeCustomerPayload } from '../utils/customerMatcher';
import { syncFromJobSeeker } from '../utils/entitySync';
import { 
  getSharedJobSeekerTaskFields, 
  syncJobSeekerToTasks 
} from './jobSeekerTaskSyncService';
import { getFullStatusConfig, getMatchedTaskStatus } from './jobSeekerStatusMappingService';
import { removeUndefinedDeep } from '../lib/utils';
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
  onProgress?: (message: string) => void
) => {
  const isEditMode = !!formData.id;
  const seekerId = formData.id;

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

  // 1. Find or Link Customer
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

  const matchedCustomer = findExistingCustomer(customerCandidate, allCustomers);
  if (matchedCustomer) {
    finalCustomerId = matchedCustomer.id;
  }

  let existingCustomerData: any = matchedCustomer || null;
  if (finalCustomerId && !existingCustomerData) {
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

  const customerPayload = mergeCustomerPayload(existingCustomerData, {
    name: validName || rawName,
    nameKor: rawNameKor,
    type: 'foreigner' as const,
    registrationNumber: formData.registrationNumber || '',
    visaType: formData.visaType || '',
    visaExpiryDate: formData.visaExpiryDate || '',
    jobSeekExpiryDate: formData.jobSeekExpiryDate || '',
    contact: formData.contact || '',
    birthDate: formData.birthDate || '',
    gender: formData.gender === 'female' ? ('female' as const) : ('male' as const),
    address: formData.residence || '',
    detailedAddress: formData.detailedResidence || '',
    nationality: formData.nationality || '',
    job: formData.desiredJob1 || '',
    workplace: formData.currentWorkplace || '',
    isJobSeeker: true,
    photoUrl: initialPhotoUrl,
  });

  if (finalCustomerId) {
    const customerRef = doc(db, 'customers', finalCustomerId);
    await updateDoc(customerRef, removeUndefinedDeep(customerPayload));
  } else if (validName) {
    // 고객 신규 생성 직전에 이름(성명) 검증 - 성명이 유효할 때만 신규 customers 생성
    const newCustRef = await addDoc(collection(db, 'customers'), removeUndefinedDeep({
      ...customerPayload,
      createdAt: new Date().toISOString()
    }));
    finalCustomerId = newCustRef.id;
  } else {
    console.warn('[jobSeekerRegistrationService] 구직자 성명이 비어 있어 customers 신규 생성을 차단했습니다.');
  }

  // 2. Resolve unique management number
  if (onProgress) onProgress('구직자 관리번호 중복 검증 중...');
  const mgmtResolution = await resolveUniqueManagementNo(
    formData.managementNo,
    isEditMode ? seekerId : undefined
  );
  const finalManagementNo = mgmtResolution.managementNo;

  // 3. Save Seeker doc first to get savedSeekerId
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

  let savedSeekerId = seekerId || '';
  if (isEditMode) {
    const docRef = doc(db, 'foreign_job_seekers', seekerId);
    await updateDoc(docRef, removeUndefinedDeep({
      ...dataToSave,
      updatedAt: serverTimestamp()
    }));
  } else {
    if (onProgress) onProgress('구직 외국인 정보 등록 중...');
    const newSeekerRef = await addDoc(collection(db, 'foreign_job_seekers'), removeUndefinedDeep({
      ...dataToSave,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp()
    }));
    savedSeekerId = newSeekerRef.id;
  }

  // 4. Ensure Customer and Seeker Google Drive Folders (only if files have changed)
  let driveFolderInfo: {
    driveFolderId?: string;
    driveFolderName?: string;
    driveFolderWebViewLink?: string;
  } = {
    driveFolderId: formData.driveFolderId || '',
    driveFolderName: formData.driveFolderName || '',
    driveFolderWebViewLink: formData.driveFolderWebViewLink || '',
  };

  if (hasFileChanges && finalCustomerId && finalManagementNo) {
    if (onProgress) onProgress('구글 드라이브 구직자 폴더 생성 및 동기화 중...');
    try {
      const folderRes = await ensureJobSeekerFolder(
        finalCustomerId,
        finalManagementNo,
        {
          name: formData.name,
          nameKor: formData.nameKor,
          contact: formData.contact,
        }
      );
      if (folderRes && folderRes.driveFolderId) {
        driveFolderInfo = {
          driveFolderId: folderRes.driveFolderId,
          driveFolderName: folderRes.driveFolderName,
          driveFolderWebViewLink: folderRes.driveFolderWebViewLink,
        };
        // Update job seeker with folder information
        await updateDoc(doc(db, 'foreign_job_seekers', savedSeekerId), {
          driveFolderId: folderRes.driveFolderId,
          driveFolderName: folderRes.driveFolderName,
          driveFolderWebViewLink: folderRes.driveFolderWebViewLink,
        });
      }
    } catch (driveErr) {
      console.error('Google Drive jobseeker folder creation failed:', driveErr);
    }
  }

  // 5. Auto Task Creation Flow!
  const hasCurrentVisa = !!formData.visaType?.trim();
  const hasDesiredVisa = !!formData.desiredVisaType?.trim();

  const createdTasks: { id: string; content: string; serialNumber: string }[] = [];

  if (hasCurrentVisa && hasDesiredVisa) {
    // 주업무: 체류자격 변경허가 (Change of Status of Residence)
    // 추가업무: 근무처 추가·변경 (Change or Addition of Workplace)
    const mainContent = '체류자격 변경허가';
    const subContent = '근무처 추가·변경';
    const isDup = await isTaskDuplicate(finalCustomerId, savedSeekerId, '체류자격 변경');

    if (!isDup) {
      if (onProgress) onProgress(`신규 업무 자동 등록 중 (${mainContent} / 추가: ${subContent})...`);
      const createdTaskSerial = await generateSerialNumber('출입국(VISA)');
      
      const todayStr = format(new Date(), 'yyyy-MM-dd');
      const descLines = [
        `- 구직 등록 연동 신규 등록 (${todayStr})`,
        `- 성명: ${formData.name}`,
        `- 연락처: ${formData.contact || '없음'}`,
        `- 현재 체류자격: ${formData.visaType}`,
        `- 희망 체류자격: ${formData.desiredVisaType}`,
        `- 주업무: ${mainContent}`,
        `- 추가업무: ${subContent}`,
        `- 담당 직원: ${staffName}`
      ];

      const sharedFields1 = getSharedJobSeekerTaskFields({
        ...dataToSave,
        id: savedSeekerId,
        jobSeekerId: savedSeekerId,
        managementNo: finalManagementNo,
        customerId: finalCustomerId,
        passportNumber: formData.passportNumber || '',
        photoUrl: initialPhotoUrl,
      });

      const additionalTasks = [
        {
          id: `add_${Date.now()}`,
          type: '출입국(VISA)',
          taskContent: subContent,
          targetVisaType: formData.desiredVisaType || '',
          requirements: [],
          requiredDocuments: [],
          checklistProgress: {
            requirements: [],
            requiredDocuments: []
          },
          description: `구직 등록 연동 추가 업무 (${subContent})`
        }
      ];

      const newTaskData = {
        ...sharedFields1,
        serialNumber: createdTaskSerial,
        customerId: finalCustomerId,
        customerType: 'foreigner' as const,
        isJobSeeker: true,
        jobSeekerId: savedSeekerId,
        foreignJobSeekerId: savedSeekerId,
        managementNo: finalManagementNo,
        targetVisaType: formData.desiredVisaType || '',

        type: '출입국(VISA)' as const,
        taskContent: mainContent,
        additionalTasks: additionalTasks,
        status: 'consultation' as const,
        contractDate: formData.consultationDate || todayStr,
        receptionDate: formData.consultationDate || todayStr,
        totalFee: formData.totalFee || 0,
        downPayment: formData.downPayment || 0,
        downPaymentDate: formData.downPaymentDate || '',
        isDownPaymentPaid: !!formData.downPaymentDate,
        itemizedFees: formData.itemizedFees || [],
        balance: formData.balance || 0,
        balanceDate: formData.balanceDate || '',
        isBalancePaid: !!formData.balanceDate,
        assignedStaffId: staffId,
        assignedStaffName: staffName,
        schedules: formData.schedules || [],
        description: descLines,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        isDeleted: false
      };

      const docRef = await addDoc(collection(db, 'tasks'), removeUndefinedDeep(newTaskData));
      const createdTaskId = docRef.id;

      // Auto create folder for task in Google Drive (only if files have changed)
      let taskDriveFolderId = '';
      let taskDriveFolderWebViewLink = '';
      let taskDriveFolderName = '';

      if (hasFileChanges) {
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

      // Add auto notification
      try {
        await addDoc(collection(db, "notifications"), {
          userId: staffId,
          taskId: createdTaskId,
          title: '신규 업무 자동 등록 (구직 외국인 연동)',
          message: `[${formData.name}] 외국인 구직 등록에 따라 주업무 '${mainContent}' (추가업무 '${subContent}') 신규 업무가 생성되었습니다.`,
          type: 'success',
          isRead: false,
          createdAt: new Date().toISOString(),
        });
      } catch (notifErr) {
        console.error('Notification creation error:', notifErr);
      }
    }
  } else if (hasCurrentVisa) {
    // Create only '근무처 변경추가' / '근무처 추가·변경'
    const content = '근무처 추가·변경';
    const keyword = '근무처';
    const isDup = await isTaskDuplicate(finalCustomerId, savedSeekerId, keyword);

    if (!isDup) {
      if (onProgress) onProgress(`신규 업무 자동 등록 중 (${content})...`);
      const createdTaskSerial = await generateSerialNumber('출입국(VISA)');
      
      const todayStr = format(new Date(), 'yyyy-MM-dd');
      const descLines = [
        `- 구직 등록 연동 신규 등록 (${todayStr})`,
        `- 성명: ${formData.name}`,
        `- 연락처: ${formData.contact || '없음'}`,
        `- 현재 체류자격: ${formData.visaType}`,
        `- 담당 직원: ${staffName}`
      ];

      const sharedFields2 = getSharedJobSeekerTaskFields({
        ...dataToSave,
        id: savedSeekerId,
        jobSeekerId: savedSeekerId,
        managementNo: finalManagementNo,
        customerId: finalCustomerId,
        passportNumber: formData.passportNumber || '',
        photoUrl: initialPhotoUrl,
      });

      const statusConfig = await getFullStatusConfig();
      const initialTaskStatus = getMatchedTaskStatus(formData.status, statusConfig.mappings, statusConfig.taskStatuses) || 'consultation';

      const newTaskData = {
        ...sharedFields2,
        serialNumber: createdTaskSerial,
        customerId: finalCustomerId,
        customerType: 'foreigner' as const,
        isJobSeeker: true,
        jobSeekerId: savedSeekerId,
        foreignJobSeekerId: savedSeekerId,
        managementNo: finalManagementNo,

        type: '출입국(VISA)' as const,
        taskContent: content,
        status: initialTaskStatus as any,
        contractDate: formData.consultationDate || todayStr,
        receptionDate: formData.consultationDate || todayStr,
        totalFee: formData.totalFee || 0,
        downPayment: formData.downPayment || 0,
        downPaymentDate: formData.downPaymentDate || '',
        isDownPaymentPaid: !!formData.downPaymentDate,
        itemizedFees: formData.itemizedFees || [],
        balance: formData.balance || 0,
        balanceDate: formData.balanceDate || '',
        isBalancePaid: !!formData.balanceDate,
        assignedStaffId: staffId,
        assignedStaffName: staffName,
        schedules: formData.schedules || [],
        description: descLines,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        isDeleted: false
      };

      const docRef = await addDoc(collection(db, 'tasks'), removeUndefinedDeep(newTaskData));
      const createdTaskId = docRef.id;

      let taskDriveFolderId = '';
      let taskDriveFolderWebViewLink = '';
      let taskDriveFolderName = '';

      try {
        const taskFolderRes = await ensureTaskFolderInDrive({
          customerId: finalCustomerId,
          taskId: createdTaskId,
          serialNumber: createdTaskSerial,
          taskContent: content,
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
        console.error(`Failed to create drive folder for auto-task ${content}:`, folderErr);
      }

      createdTasks.push({
        id: createdTaskId,
        content,
        serialNumber: createdTaskSerial
      });

      try {
        await addDoc(collection(db, "notifications"), {
          userId: staffId,
          taskId: createdTaskId,
          title: '신규 업무 자동 등록 (구직 외국인 연동)',
          message: `[${formData.name}] 외국인 구직 등록에 따라 '${content}' 신규 업무가 생성되었습니다.`,
          type: 'success',
          isRead: false,
          createdAt: new Date().toISOString(),
        });
      } catch (notifErr) {
        console.error('Notification creation error:', notifErr);
      }
    }
  }

  // Cross-entity synchronization
  let mainTaskId = createdTasks[0]?.id || formData.taskId || '';
  let mainTaskContent = createdTasks[0]?.content || formData.taskContent || '';
  let mainTaskSerial = createdTasks[0]?.serialNumber || formData.taskSerialNumber || '';

  if (!mainTaskId) {
    try {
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
    } catch (findErr) {
      console.warn('Error finding linked task in saveOrUpdateJobSeeker:', findErr);
    }
  }

  const syncPayload = {
    ...dataToSave,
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
    isDownPaymentPaid: !!formData.downPaymentDate,
    balance: formData.balance || 0,
    balanceDate: formData.balanceDate || '',
    isBalancePaid: !!formData.balanceDate,
    itemizedFees: formData.itemizedFees || [],
    schedules: formData.schedules || [],
  };

  try {
    await syncJobSeekerToTasks(savedSeekerId, syncPayload);
    await syncFromJobSeeker(syncPayload);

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

  // 6. Handle File Uploads & Replacements (only if files have changed)
  if (hasFileChanges) {
    const nowIso = new Date().toISOString();
    let commonFolderId = '';
    if (finalCustomerId) {
      try {
        const custFolderRes = await ensureCustomerFolder(finalCustomerId, {
          name: formData.name,
          nameKor: formData.nameKor,
          contact: formData.contact,
        });
        commonFolderId = custFolderRes?.subfolders?.common || custFolderRes?.folderId || '';
      } catch (commonErr) {
        console.error('Failed to resolve common folder ID:', commonErr);
      }
    }

    const uploadOrReplaceStandardFile = async (
      file: File,
      category: '프로필사진' | '여권' | '외국인등록증_앞면' | '외국인등록증_뒷면' | '외국인등록증' | '체크리스트',
      targetFolderId: string,
      nameSuffix: string
    ) => {
      if (!targetFolderId) return null;

      // Remove old category files
      const oldFiles = existingFiles.filter(f => {
        if (category === '외국인등록증') {
          return f.category === '외국인등록증' || f.category === '외국인등록증_앞면' || f.category === '외국인등록증_뒷면';
        }
        return f.category === category;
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
        formData.name.trim(),
        undefined,
        undefined,
        undefined,
        targetFolderId
      );

      const { fileScope, scopeKey } = getUploadFileScopeAndKey(
        category,
        renamedFile.name,
        { customerId: finalCustomerId, jobSeekerId: savedSeekerId, taskId: mainTaskId }
      );

      await addUnifiedFile({
        customerId: finalCustomerId,
        taskId: mainTaskId,
        managementNo: finalManagementNo,
        jobSeekerId: savedSeekerId,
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
        scopeKey
      }, {
        uid: currentUserId,
        displayName: currentUserName
      });

      return driveResult;
    };

    if (driveFolderInfo.driveFolderId || commonFolderId) {
      if (onProgress) onProgress('파일 업로드 중');
      const standardUploadTasks: Promise<any>[] = [];
      const commonOrDriveFolder = commonFolderId || driveFolderInfo.driveFolderId || '';

      if (files.profilePhotoFile) {
        standardUploadTasks.push(
          (async () => {
            const result = await uploadOrReplaceStandardFile(files.profilePhotoFile!, '프로필사진', commonOrDriveFolder, '프로필사진');
            const uploadedUrl = result?.webViewLink;
            if (uploadedUrl) {
              await updateDoc(doc(db, 'customers', finalCustomerId), { photoUrl: uploadedUrl });
              await updateDoc(doc(db, 'foreign_job_seekers', savedSeekerId), { photoUrl: uploadedUrl });
              if (mainTaskId) {
                await updateDoc(doc(db, 'tasks', mainTaskId), {
                  customerPhotoUrl: uploadedUrl,
                  photoUrl: uploadedUrl
                });
              }
            }
          })()
        );
      }

      if (files.passportFile) {
        standardUploadTasks.push(
          uploadOrReplaceStandardFile(files.passportFile, '여권', commonOrDriveFolder, '여권')
        );
      }

      if (files.arcFrontFile) {
        standardUploadTasks.push(
          uploadOrReplaceStandardFile(files.arcFrontFile, '외국인등록증_앞면', commonOrDriveFolder, '외국인등록증_앞면')
        );
      }

      if (files.arcBackFile) {
        standardUploadTasks.push(
          uploadOrReplaceStandardFile(files.arcBackFile, '외국인등록증_뒷면', commonOrDriveFolder, '외국인등록증_뒷면')
        );
      }

      if (files.arcFile) {
        standardUploadTasks.push(
          uploadOrReplaceStandardFile(files.arcFile, '외국인등록증', commonOrDriveFolder, '외국인등록증')
        );
      }

      if (files.checklistFile && driveFolderInfo.driveFolderId) {
        standardUploadTasks.push(
          uploadOrReplaceStandardFile(files.checklistFile, '체크리스트', driveFolderInfo.driveFolderId, '구직자_체크리스트')
        );
      }

      if (standardUploadTasks.length > 0) {
        await Promise.all(standardUploadTasks);
      }

      // Common and Additional files (Parallel Upload)
      if (files.commonFiles && files.commonFiles.length > 0) {
        if (onProgress) onProgress('파일 업로드 중');
        const uploadFolderId = commonFolderId || driveFolderInfo.driveFolderId || '';
        await Promise.all(
          files.commonFiles.map(async (f) => {
            const driveResult = await uploadFileToDrive(f, '공통서류', formData.name.trim(), undefined, undefined, undefined, uploadFolderId);
            const { fileScope, scopeKey } = getUploadFileScopeAndKey('공통서류', f.name, { customerId: finalCustomerId, jobSeekerId: savedSeekerId, taskId: mainTaskId });
            await addUnifiedFile({
              customerId: finalCustomerId,
              taskId: mainTaskId,
              managementNo: finalManagementNo,
              jobSeekerId: savedSeekerId,
              driveFileId: driveResult.id,
              driveFolderId: uploadFolderId,
              webViewLink: driveResult.webViewLink || '',
              data: driveResult.webViewLink || '',
              category: '공통서류',
              name: f.name,
              size: f.size,
              type: f.type,
              uploadedById: currentUserId,
              uploadedByName: currentUserName,
              uploadedAt: nowIso,
              fileScope,
              scopeKey
            }, {
              uid: currentUserId,
              displayName: currentUserName
            });
          })
        );
      }

      if (files.additionalFiles && files.additionalFiles.length > 0 && driveFolderInfo.driveFolderId) {
        if (onProgress) onProgress('파일 업로드 중');
        await Promise.all(
          files.additionalFiles.map(async (item) => {
            const finalFileName = item.name || item.file.name;
            const renamedFile = new File([item.file], finalFileName, { type: item.file.type });
            const driveResult = await uploadFileToDrive(renamedFile, '기타', formData.name.trim(), undefined, undefined, undefined, driveFolderInfo.driveFolderId);
            const { fileScope, scopeKey } = getUploadFileScopeAndKey('추가첨부파일', item.name, { customerId: finalCustomerId, jobSeekerId: savedSeekerId, taskId: mainTaskId });
            await addUnifiedFile({
              customerId: finalCustomerId,
              taskId: mainTaskId,
              managementNo: finalManagementNo,
              jobSeekerId: savedSeekerId,
              driveFileId: driveResult.id,
              driveFolderId: driveFolderInfo.driveFolderId,
              webViewLink: driveResult.webViewLink || '',
              data: driveResult.webViewLink || '',
              category: '추가첨부파일',
              name: item.name,
              size: item.file.size,
              type: item.file.type,
              uploadedById: currentUserId,
              uploadedByName: currentUserName,
              uploadedAt: nowIso,
              fileScope,
              scopeKey
            }, {
              uid: currentUserId,
              displayName: currentUserName
            });
          })
        );
      }
    }
  }

  return {
    savedSeekerId,
    customerId: finalCustomerId,
    managementNo: finalManagementNo,
    isManagementNoChanged: mgmtResolution.isChanged,
    originalManagementNo: mgmtResolution.originalNo,
    createdTasks
  };
};
