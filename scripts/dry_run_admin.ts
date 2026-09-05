import admin from 'firebase-admin';
import { getFirestore } from 'firebase-admin/firestore';
import firebaseConfig from '../firebase-applet-config.json' with { type: 'json' };

if (!admin.apps.length) {
  admin.initializeApp({
    projectId: firebaseConfig.projectId
  });
}

const firestoreDatabaseId = (firebaseConfig as any).firestoreDatabaseId || "ai-studio-namu-bc5ab363-86fc-4648-84aa-9b64eb678387";
const firestore = getFirestore(firestoreDatabaseId);

async function resolveLinks(hints: {
  customerId?: string;
  jobSeekerId?: string;
  foreignJobSeekerId?: string;
  taskId?: string;
  managementNo?: string;
}) {
  let customerId = hints.customerId || '';
  let jobSeekerId = hints.jobSeekerId || hints.foreignJobSeekerId || '';
  let taskId = hints.taskId || '';
  let managementNo = hints.managementNo || '';

  // 1. taskId
  if (taskId && (!customerId || !jobSeekerId || !managementNo)) {
    try {
      const taskDoc = await firestore.collection('tasks').doc(taskId).get();
      if (taskDoc.exists) {
        const t = taskDoc.data() || {};
        if (!customerId && t.customerId) customerId = t.customerId;
        if (!jobSeekerId && (t.jobSeekerId || t.foreignJobSeekerId)) jobSeekerId = t.jobSeekerId || t.foreignJobSeekerId;
        if (!managementNo && t.managementNo) managementNo = t.managementNo;
      }
    } catch (e) {}
  }

  // 2. jobSeekerId
  if (jobSeekerId && (!customerId || !managementNo || !taskId)) {
    try {
      const sDoc = await firestore.collection('foreign_job_seekers').doc(jobSeekerId).get();
      if (sDoc.exists) {
        const s = sDoc.data() || {};
        if (!customerId && s.customerId) customerId = s.customerId;
        if (!managementNo && s.managementNo) managementNo = s.managementNo;
        if (!taskId && s.taskId) taskId = s.taskId;
      }
    } catch (e) {}
  }

  // 3. managementNo
  if (managementNo && (!jobSeekerId || !customerId || !taskId)) {
    try {
      if (!jobSeekerId || !customerId) {
        const snap = await firestore.collection('foreign_job_seekers').where('managementNo', '==', managementNo).get();
        if (!snap.empty) {
          const sDoc = snap.docs[0];
          const s = sDoc.data();
          if (!jobSeekerId) jobSeekerId = sDoc.id;
          if (!customerId && s.customerId) customerId = s.customerId;
          if (!taskId && s.taskId) taskId = s.taskId;
        }
      }
      if (!taskId) {
        const snap = await firestore.collection('tasks').where('managementNo', '==', managementNo).get();
        if (!snap.empty) {
          const tDoc = snap.docs[0];
          const t = tDoc.data();
          taskId = tDoc.id;
          if (!customerId && t.customerId) customerId = t.customerId;
          if (!jobSeekerId && (t.jobSeekerId || t.foreignJobSeekerId)) jobSeekerId = t.jobSeekerId || t.foreignJobSeekerId;
        }
      }
    } catch (e) {}
  }

  // 4. customerId
  if (customerId && (!jobSeekerId || !taskId || !managementNo)) {
    try {
      if (!jobSeekerId || !managementNo) {
        const snap = await firestore.collection('foreign_job_seekers').where('customerId', '==', customerId).get();
        if (snap.docs.length === 1) {
          const sDoc = snap.docs[0];
          const s = sDoc.data();
          if (!jobSeekerId) jobSeekerId = sDoc.id;
          if (!managementNo && s.managementNo) managementNo = s.managementNo;
          if (!taskId && s.taskId) taskId = s.taskId;
        }
      }
      if (!taskId) {
        const snap = await firestore.collection('tasks').where('customerId', '==', customerId).get();
        if (snap.docs.length === 1) {
          const tDoc = snap.docs[0];
          const t = tDoc.data();
          taskId = tDoc.id;
          if (!managementNo && t.managementNo) managementNo = t.managementNo;
          if (!jobSeekerId && (t.jobSeekerId || t.foreignJobSeekerId)) jobSeekerId = t.jobSeekerId || t.foreignJobSeekerId;
        }
      }
    } catch (e) {}
  }

  return { customerId, jobSeekerId, taskId, managementNo };
}

async function runDryRun() {
  console.log('=== DRY-RUN BACKFILL EXECUTION (READ-ONLY) ===');
  const snap = await firestore.collection('task_files').get();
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

  const details: any[] = [];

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

    const proposed = await resolveLinks({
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

  console.log('DRY_RUN_SUMMARY:', {
    totalFiles,
    normalRecords,
    missingKeysCount,
    foreignJobSeekerIdOnlyCount,
    fixableRecords,
    unfixableRecords,
    fixCriteriaSummary
  });

  console.log('SAMPLE_DETAILS:', JSON.stringify(details.slice(0, 10), null, 2));
}

runDryRun().then(() => {
  process.exit(0);
}).catch(err => {
  console.error(err);
  process.exit(1);
});
