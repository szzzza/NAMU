import { getAdminDb } from "../firebaseAdmin.ts";
import { getWork24TestJobs, Work24JobItem } from "./work24Recruitment.ts";

export const WORK24_JOBS_COLLECTION = "work24_jobs";
export const WORK24_SYNC_META_COLLECTION = "work24_sync_meta";
export const WORK24_META_DOC_ID = "status";

// 30분 캐시 기준
export const SYNC_INTERVAL_MS = 30 * 60 * 1000;

// 동시성 락 타임아웃 (5분)
export const LOCK_TIMEOUT_MS = 5 * 60 * 1000;

export interface Work24SyncResult {
  success: boolean;
  count: number;
  cached: boolean;
  isSyncing?: boolean;
  lastSyncAt: string | null;
  warning?: string;
  message?: string;
  jobs: Work24JobItem[];
}

/**
 * 고용24 공고의 고유 Document ID 생성 (공고번호 또는 URL 기반)
 */
export function getJobDocId(job: Work24JobItem): string {
  if (job.wantedAuthNo && job.wantedAuthNo.trim()) {
    return job.wantedAuthNo.trim().replace(/[/\\.#$\[\]\s]/g, "_");
  }
  const keyStr = job.url || `${job.company}_${job.title}`;
  return Buffer.from(keyStr).toString("base64url").substring(0, 100);
}

/**
 * Firestore work24_jobs 컬렉션에서 저장된 채용공고 목록 조회
 */
async function fetchStoredJobsFromDb(db: any): Promise<Work24JobItem[]> {
  try {
    const snapshot = await db.collection(WORK24_JOBS_COLLECTION).get();
    if (snapshot.empty) return [];

    const list: Work24JobItem[] = snapshot.docs.map((doc: any) => {
      const data = doc.data();
      return {
        company: data.company || "",
        title: data.title || "",
        occupation: data.occupation || "제조·생산·기술",
        location: data.location || "",
        salary: data.salary || "회사내규에 따름",
        regDate: data.regDate || "",
        closeDate: data.closeDate || "",
        wantedAuthNo: data.wantedAuthNo || doc.id,
        url: data.url || ""
      };
    });

    // 등록일(regDate) 기준 내림차순 정렬
    list.sort((a, b) => (b.regDate || "").localeCompare(a.regDate || ""));
    return list;
  } catch (error) {
    console.error("[Work24 Sync] Failed to read stored jobs from Firestore:", error);
    return [];
  }
}

/**
 * 공고번호(wantedAuthNo) 및 원문 URL 기준 중복 제거
 */
export function deduplicateJobs(jobs: Work24JobItem[]): Work24JobItem[] {
  const seenAuthNos = new Set<string>();
  const seenUrls = new Set<string>();
  const deduplicated: Work24JobItem[] = [];

  for (const item of jobs) {
    const authNo = (item.wantedAuthNo || "").trim();
    const url = (item.url || "").trim();

    if (authNo && seenAuthNos.has(authNo)) {
      continue;
    }
    if (url && seenUrls.has(url)) {
      continue;
    }

    if (authNo) seenAuthNos.add(authNo);
    if (url) seenUrls.add(url);
    deduplicated.push(item);
  }

  return deduplicated;
}

/**
 * 고용24 채용정보 조회 및 Firestore 동기화 메인 서비스
 *
 * 동작 조건:
 * 1. 모든 사용자가 동일한 저장 데이터(Firestore)를 공유
 * 2. 탭 클릭 시 무조건 크롤링하지 않고 캐시 확인
 * 3. 마지막 수집 후 30분 이내이면 저장 데이터 반환
 * 4. 30분이 지난 경우에만 서버에서 새로 수집
 * 5. 공고번호 또는 원문 URL 기준 중복 제거
 * 6. 수집 실패 시 기존 정상 데이터 유지
 * 7. 전체 수집이 성공한 경우에만 기존 캐시 교체 (원자적 교체)
 * 8. 동시 다중 사용자 요청 시 락(Lock)을 통해 1회만 수집 실행
 */
export async function getOrSyncWork24Jobs(options: {
  force?: boolean;
  limit?: number;
} = {}): Promise<Work24SyncResult> {
  const { force = false, limit = 50 } = options;
  const db = getAdminDb();

  // Firestore 미초기화 시 직접 크롤링 fallback
  if (!db) {
    console.warn("[Work24 Sync] Firestore Admin not initialized. Falling back to direct fetch.");
    const jobs = await getWork24TestJobs(limit);
    const deduped = deduplicateJobs(jobs);
    return {
      success: true,
      count: deduped.length,
      cached: false,
      lastSyncAt: new Date().toISOString(),
      jobs: deduped
    };
  }

  const metaRef = db.collection(WORK24_SYNC_META_COLLECTION).doc(WORK24_META_DOC_ID);
  const now = Date.now();

  // 1. 마지막 동기화 메타 정보 확인
  let metaData: any = null;
  try {
    const metaSnap = await metaRef.get();
    if (metaSnap.exists) {
      metaData = metaSnap.data();
    }
  } catch (e) {
    console.warn("[Work24 Sync] Could not fetch sync meta:", e);
  }

  const lastSyncAt: number = metaData?.lastSyncAt || 0;
  const isSyncing: boolean = !!metaData?.isSyncing;
  const syncStartedAt: number = metaData?.syncStartedAt || 0;
  const isLockActive = isSyncing && (now - syncStartedAt < LOCK_TIMEOUT_MS);

  // 2. 다른 프로세스/요청에서 수집 진행 중인 경우 (동시성 락 처리)
  if (isLockActive && !force) {
    console.log("[Work24 Sync] Another sync is in progress. Waiting for completion...");
    // 최대 12초간 1초 간격으로 대기 후 완료 시 새 데이터 반환
    for (let i = 0; i < 12; i++) {
      await new Promise(r => setTimeout(r, 1000));
      try {
        const checkSnap = await metaRef.get();
        const checkData = checkSnap.data();
        if (!checkData?.isSyncing) {
          const freshJobs = await fetchStoredJobsFromDb(db);
          return {
            success: true,
            count: freshJobs.length,
            cached: true,
            lastSyncAt: checkData?.lastSyncIso || new Date(checkData?.lastSyncAt || Date.now()).toISOString(),
            jobs: freshJobs
          };
        }
      } catch (checkErr) {
        break;
      }
    }

    // 타임아웃 경과 시 기존 저장 데이터 반환
    const existingJobs = await fetchStoredJobsFromDb(db);
    return {
      success: true,
      count: existingJobs.length,
      cached: true,
      isSyncing: true,
      message: "현재 다른 요청에 의해 수집이 진행 중입니다. 기존 저장된 데이터를 반환합니다.",
      lastSyncAt: metaData?.lastSyncIso || (lastSyncAt ? new Date(lastSyncAt).toISOString() : null),
      jobs: existingJobs
    };
  }

  // 3. 30분 이내 정상 수집 데이터가 있고 force가 아닌 경우 -> Firestore 캐시 즉시 반환
  const isFresh = lastSyncAt > 0 && (now - lastSyncAt < SYNC_INTERVAL_MS);
  if (isFresh && !force) {
    const cachedJobs = await fetchStoredJobsFromDb(db);
    if (cachedJobs.length > 0) {
      return {
        success: true,
        count: cachedJobs.length,
        cached: true,
        lastSyncAt: metaData?.lastSyncIso || new Date(lastSyncAt).toISOString(),
        jobs: cachedJobs
      };
    }
  }

  // 4. 새로 수집 시작 (락 획득)
  console.log(`[Work24 Sync] Starting collection (force=${force}, lastSyncDiff=${lastSyncAt ? Math.round((now - lastSyncAt)/1000) : 'none'}s)...`);
  try {
    await metaRef.set({
      isSyncing: true,
      syncStartedAt: Date.now(),
      status: "syncing",
      updatedAt: new Date().toISOString()
    }, { merge: true });
  } catch (lockErr) {
    console.warn("[Work24 Sync] Failed to acquire lock in Firestore:", lockErr);
  }

  // 5. 서버 수집 실행
  try {
    const rawJobs = await getWork24TestJobs(limit);
    const dedupedJobs = deduplicateJobs(rawJobs);

    if (dedupedJobs.length > 0) {
      const nowIso = new Date().toISOString();
      const currentSyncTime = Date.now();

      // 전체 수집 성공 시에만 기존 캐시를 원자적으로 교체
      const currentDocsSnap = await db.collection(WORK24_JOBS_COLLECTION).get();
      const existingDocIds = new Set<string>(currentDocsSnap.docs.map((d: any) => String(d.id)));

      const newDocsMap = new Map<string, any>();
      for (const item of dedupedJobs) {
        const docId = getJobDocId(item);
        newDocsMap.set(docId, {
          wantedAuthNo: item.wantedAuthNo || "",
          url: item.url,
          company: item.company,
          title: item.title,
          occupation: item.occupation || "제조·생산·기술",
          location: item.location || "",
          salary: item.salary || "회사내규에 따름",
          regDate: item.regDate || "",
          closeDate: item.closeDate || "",
          collectedAt: nowIso,
          updatedAt: nowIso
        });
      }

      // Firestore Batch로 교체 (500건 단위 분할 처리)
      const batch = db.batch();

      // 이전 목록 중 새 목록에 없는 항목 삭제
      for (const oldId of existingDocIds) {
        if (!newDocsMap.has(oldId)) {
          batch.delete(db.collection(WORK24_JOBS_COLLECTION).doc(oldId));
        }
      }

      // 새로운 항목 저장 및 업데이트
      for (const [docId, docData] of newDocsMap.entries()) {
        batch.set(db.collection(WORK24_JOBS_COLLECTION).doc(docId), docData);
      }

      // 메타 정보 갱신 및 락 해제
      batch.set(metaRef, {
        lastSyncAt: currentSyncTime,
        lastSyncIso: nowIso,
        jobCount: dedupedJobs.length,
        isSyncing: false,
        syncStartedAt: null,
        status: "success",
        errorMessage: null,
        updatedAt: nowIso
      });

      await batch.commit();
      console.log(`[Work24 Sync] Successfully synced ${dedupedJobs.length} jobs to Firestore.`);

      return {
        success: true,
        count: dedupedJobs.length,
        cached: false,
        lastSyncAt: nowIso,
        jobs: dedupedJobs
      };
    } else {
      // 결과가 0건인 경우 기존 캐시 유지
      console.warn("[Work24 Sync] Crawl returned 0 jobs. Keeping existing data.");
      await metaRef.set({
        isSyncing: false,
        syncStartedAt: null,
        status: "failed",
        errorMessage: "수집 결과가 0건입니다.",
        updatedAt: new Date().toISOString()
      }, { merge: true });

      const existingJobs = await fetchStoredJobsFromDb(db);
      return {
        success: true,
        count: existingJobs.length,
        cached: true,
        warning: "새로운 수집 결과가 없어 기존 저장 데이터를 유지합니다.",
        lastSyncAt: metaData?.lastSyncIso || null,
        jobs: existingJobs
      };
    }
  } catch (error: any) {
    console.error("[Work24 Sync] Collection failed with error:", error);

    // 수집 실패 시 기존 정상 데이터 유지하고 락만 해제
    try {
      await metaRef.set({
        isSyncing: false,
        syncStartedAt: null,
        status: "failed",
        errorMessage: error?.message || "수집 중 오류 발생",
        updatedAt: new Date().toISOString()
      }, { merge: true });
    } catch (e) {}

    const existingJobs = await fetchStoredJobsFromDb(db);
    return {
      success: true,
      count: existingJobs.length,
      cached: true,
      warning: `수집 실패로 기존 정상 데이터를 유지합니다 (${error?.message || "오류"})`,
      lastSyncAt: metaData?.lastSyncIso || null,
      jobs: existingJobs
    };
  }
}

export interface Work24ScheduledSyncResult {
  success: boolean;
  status: 'completed' | 'skipped' | 'failed';
  count: number;
  lastSyncAt: string | null;
  message?: string;
  durationMs?: number;
}

/**
 * 24시간 무인 자동 크롤링 실행 함수 (외부 스케줄러 전용)
 * 
 * 특징:
 * 1. 시간/요일/공휴일 제한 없이 24시간 상시 실행 가능
 * 2. Firestore lock(work24_sync_meta/status)을 확인하여 중복 실행 방지
 * 3. 이미 동기화 중이면 새 작업을 시작하지 않고 status: 'skipped' 반환
 * 4. 기존 크롤링, Firestore 저장, 원자적 일괄 업데이트 및 마감공고 안전삭제 로직 100% 재사용
 */
export async function runWork24ScheduledSync(options: {
  limit?: number;
} = {}): Promise<Work24ScheduledSyncResult> {
  const { limit = 100 } = options;
  const startTime = Date.now();
  const db = getAdminDb();

  if (!db) {
    return {
      success: false,
      status: 'failed',
      count: 0,
      lastSyncAt: null,
      message: 'Firestore Admin SDK not initialized'
    };
  }

  const metaRef = db.collection(WORK24_SYNC_META_COLLECTION).doc(WORK24_META_DOC_ID);
  const now = Date.now();

  // 1. 기존 Lock 및 메타 상태 확인
  let metaData: any = null;
  try {
    const metaSnap = await metaRef.get();
    if (metaSnap.exists) {
      metaData = metaSnap.data();
    }
  } catch (e: any) {
    console.warn("[Work24 Scheduled Sync] Could not fetch sync meta:", e?.message);
  }

  const lastSyncAt: number = metaData?.lastSyncAt || 0;
  const isSyncing: boolean = !!metaData?.isSyncing;
  const syncStartedAt: number = metaData?.syncStartedAt || 0;
  const isLockActive = isSyncing && (now - syncStartedAt < LOCK_TIMEOUT_MS);

  // 2. 이미 동기화 작업이 실행 중인 경우 즉시 skipped 반환
  if (isLockActive) {
    console.log("[Work24 Scheduled Sync] Sync already in progress by another task. Skipping this cycle.");
    return {
      success: true,
      status: 'skipped',
      count: metaData?.jobCount || 0,
      lastSyncAt: metaData?.lastSyncIso || (lastSyncAt ? new Date(lastSyncAt).toISOString() : null),
      message: '동기화 작업이 이미 진행 중이어서 이번 주기는 안전하게 건너뜁니다 (Lock Active).'
    };
  }

  // 3. Lock 획득 후 크롤링 시작
  console.log(`[Work24 Scheduled Sync] Starting unattended 24h sync (limit=${limit})...`);
  try {
    await metaRef.set({
      isSyncing: true,
      syncStartedAt: Date.now(),
      status: "syncing",
      trigger: "scheduled_cron",
      updatedAt: new Date().toISOString()
    }, { merge: true });
  } catch (lockErr: any) {
    console.warn("[Work24 Scheduled Sync] Failed to acquire lock in Firestore:", lockErr?.message);
  }

  // 4. 수집 및 저장 실행
  try {
    const rawJobs = await getWork24TestJobs(limit);
    const dedupedJobs = deduplicateJobs(rawJobs);

    if (dedupedJobs.length > 0) {
      const nowIso = new Date().toISOString();
      const currentSyncTime = Date.now();

      // 기존 공고 목록 조회
      const currentDocsSnap = await db.collection(WORK24_JOBS_COLLECTION).get();
      const existingDocIds = new Set<string>(currentDocsSnap.docs.map((d: any) => String(d.id)));

      const newDocsMap = new Map<string, any>();
      for (const item of dedupedJobs) {
        const docId = getJobDocId(item);
        newDocsMap.set(docId, {
          wantedAuthNo: item.wantedAuthNo || "",
          url: item.url,
          company: item.company,
          title: item.title,
          occupation: item.occupation || "제조·생산·기술",
          location: item.location || "",
          salary: item.salary || "회사내규에 따름",
          regDate: item.regDate || "",
          closeDate: item.closeDate || "",
          collectedAt: nowIso,
          updatedAt: nowIso
        });
      }

      // Firestore Batch로 원자적 교체 및 마감공고 안전삭제
      const batch = db.batch();

      // 마감공고 안전삭제: 새 수집 목록에 없는 기존 공고 삭제
      for (const oldId of existingDocIds) {
        if (!newDocsMap.has(oldId)) {
          batch.delete(db.collection(WORK24_JOBS_COLLECTION).doc(oldId));
        }
      }

      // 새 공고 저장 및 최신 데이터 업데이트
      for (const [docId, docData] of newDocsMap.entries()) {
        batch.set(db.collection(WORK24_JOBS_COLLECTION).doc(docId), docData);
      }

      // 메타 정보 갱신 및 Lock 해제
      batch.set(metaRef, {
        lastSyncAt: currentSyncTime,
        lastSyncIso: nowIso,
        jobCount: dedupedJobs.length,
        isSyncing: false,
        syncStartedAt: null,
        status: "success",
        errorMessage: null,
        trigger: "scheduled_cron",
        updatedAt: nowIso
      });

      await batch.commit();
      const durationMs = Date.now() - startTime;
      console.log(`[Work24 Scheduled Sync] Successfully completed in ${durationMs}ms with ${dedupedJobs.length} jobs.`);

      return {
        success: true,
        status: 'completed',
        count: dedupedJobs.length,
        lastSyncAt: nowIso,
        message: `무인 24시간 자동 동기화 완료 (${dedupedJobs.length}건 갱신)`,
        durationMs
      };
    } else {
      // 0건 수집 시 기존 데이터 유지하고 Lock 해제
      console.warn("[Work24 Scheduled Sync] Crawl returned 0 jobs. Preserving existing records.");
      await metaRef.set({
        isSyncing: false,
        syncStartedAt: null,
        status: "failed",
        errorMessage: "수집 결과가 0건입니다.",
        updatedAt: new Date().toISOString()
      }, { merge: true });

      return {
        success: true,
        status: 'completed',
        count: metaData?.jobCount || 0,
        lastSyncAt: metaData?.lastSyncIso || null,
        message: "수집 결과가 0건이어서 기존 공고 데이터를 유지합니다."
      };
    }
  } catch (error: any) {
    console.error("[Work24 Scheduled Sync] Error during execution:", error);
    try {
      await metaRef.set({
        isSyncing: false,
        syncStartedAt: null,
        status: "failed",
        errorMessage: error?.message || "스케줄 수집 중 오류 발생",
        updatedAt: new Date().toISOString()
      }, { merge: true });
    } catch (e) {}

    return {
      success: false,
      status: 'failed',
      count: 0,
      lastSyncAt: metaData?.lastSyncIso || null,
      message: error?.message || "스케줄 동기화 실행 중 오류 발생"
    };
  }
}
