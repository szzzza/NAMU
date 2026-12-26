import { ByteProgressTracker } from '../utils/uploadQueueUtils';

export type BackgroundSyncStatus = 'running' | 'completed' | 'failed';
export type BackgroundUploadStatus = 'preparing' | 'uploading' | 'completed' | 'failed';

export interface BackgroundSyncJob {
  id: string;
  kind: 'sync';
  label: string;
  status: BackgroundSyncStatus;
  errorMessage?: string;
  startedAt: number;
}

export interface BackgroundUploadFailedItem {
  id: string;
  name: string;
  category: string;
  message: string;
}

export interface BackgroundUploadJob {
  id: string;
  kind: 'upload';
  label: string;
  status: BackgroundUploadStatus;
  completedCount: number;
  totalCount: number;
  progressPercent: number;
  failedItems: BackgroundUploadFailedItem[];
  startedAt: number;
}

export type BackgroundJob = BackgroundSyncJob | BackgroundUploadJob;

export interface BackgroundUploadItemSpec<TContext> {
  id: string;
  name: string;
  category: string;
  size: number;
  run: (ctx: TContext, onFilePct: (pct: number) => void) => Promise<void>;
}

export interface EnqueueBackgroundUploadConfig<TContext> {
  label: string;
  prepareFolders: () => Promise<TContext>;
  items: BackgroundUploadItemSpec<TContext>[];
  concurrency?: number;
  onBatchComplete?: (
    ctx: TContext,
    succeededIds: Set<string>,
    failedIds: Set<string>
  ) => Promise<void>;
}

interface InternalSyncEntry {
  job: BackgroundSyncJob;
  runner: () => Promise<void>;
}

interface InternalUploadEntry<TContext = any> {
  job: BackgroundUploadJob;
  config: EnqueueBackgroundUploadConfig<TContext>;
  preparedContext?: TContext;
  hasPrepared: boolean;
  pendingItems: BackgroundUploadItemSpec<TContext>[];
}

const syncEntries = new Map<string, InternalSyncEntry>();
const uploadEntries = new Map<string, InternalUploadEntry>();
const listeners = new Set<() => void>();
let cachedSnapshot: BackgroundJob[] = [];
let jobSeq = 0;

function rebuildSnapshotAndNotify(): void {
  const next: BackgroundJob[] = [
    ...Array.from(syncEntries.values()).map((e) => ({ ...e.job })),
    ...Array.from(uploadEntries.values()).map((e) => ({
      ...e.job,
      failedItems: [...e.job.failedItems],
    })),
  ].sort((a, b) => a.startedAt - b.startedAt);
  cachedSnapshot = next;
  listeners.forEach((listener) => {
    try {
      listener();
    } catch (err) {
      console.warn('[BackgroundJobManager] Listener error:', err);
    }
  });
}

export function getBackgroundJobsSnapshot(): BackgroundJob[] {
  return cachedSnapshot;
}

export function subscribeBackgroundJobs(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function hasActiveBackgroundJobs(): boolean {
  for (const entry of syncEntries.values()) {
    if (entry.job.status === 'running') return true;
  }
  for (const entry of uploadEntries.values()) {
    if (entry.job.status === 'preparing' || entry.job.status === 'uploading') {
      return true;
    }
  }
  return false;
}

export function dismissBackgroundJob(jobId: string): void {
  const deletedSync = syncEntries.delete(jobId);
  const deletedUpload = uploadEntries.delete(jobId);
  if (deletedSync || deletedUpload) {
    rebuildSnapshotAndNotify();
  }
}

/**
 * 지정된 동시 실행 수(기본 3) 제한으로 작업 배열을 병렬 실행합니다.
 */
export async function runWithConcurrency<T>(
  items: T[],
  limit: number,
  worker: (item: T, index: number) => Promise<void>
): Promise<void> {
  if (items.length === 0) return;
  const effectiveLimit = Math.max(1, Math.min(limit, items.length));
  let cursor = 0;

  const runWorker = async () => {
    while (true) {
      const currentIdx = cursor++;
      if (currentIdx >= items.length) return;
      await worker(items[currentIdx], currentIdx);
    }
  };

  await Promise.all(Array.from({ length: effectiveLimit }, () => runWorker()));
}

function extractErrorMsg(err: any): string {
  if (!err) return '알 수 없는 오류';
  if (typeof err === 'string') return err;
  return err.message || String(err);
}

async function executeSyncEntry(jobId: string): Promise<void> {
  const entry = syncEntries.get(jobId);
  if (!entry) return;

  entry.job.status = 'running';
  entry.job.errorMessage = undefined;
  rebuildSnapshotAndNotify();

  const timerLabel = `[TaskSave:BG] 동기화(${entry.job.label})`;
  console.time(timerLabel);
  try {
    await entry.runner();
    console.timeEnd(timerLabel);
    const current = syncEntries.get(jobId);
    if (!current) return;
    current.job.status = 'completed';
    rebuildSnapshotAndNotify();
    setTimeout(() => {
      const latest = syncEntries.get(jobId);
      if (latest && latest.job.status === 'completed') {
        syncEntries.delete(jobId);
        rebuildSnapshotAndNotify();
      }
    }, 2200);
  } catch (err) {
    console.timeEnd(timerLabel);
    console.error(`[TaskSave:BG] Sync failed (${entry.job.label}):`, err);
    const current = syncEntries.get(jobId);
    if (!current) return;
    current.job.status = 'failed';
    current.job.errorMessage = extractErrorMsg(err);
    rebuildSnapshotAndNotify();
  }
}

export function enqueueBackgroundSync(
  label: string,
  runner: () => Promise<void>
): string {
  const id = `bg-sync-${++jobSeq}-${Date.now()}`;
  const entry: InternalSyncEntry = {
    job: {
      id,
      kind: 'sync',
      label,
      status: 'running',
      startedAt: Date.now(),
    },
    runner,
  };
  syncEntries.set(id, entry);
  rebuildSnapshotAndNotify();
  void executeSyncEntry(id);
  return id;
}

async function executeUploadEntry(jobId: string): Promise<void> {
  const entry = uploadEntries.get(jobId);
  if (!entry) return;

  const itemsToRun = [...entry.pendingItems];
  if (itemsToRun.length === 0) {
    uploadEntries.delete(jobId);
    rebuildSnapshotAndNotify();
    return;
  }

  const concurrency = entry.config.concurrency ?? 3;
  entry.job.totalCount = itemsToRun.length;
  entry.job.completedCount = 0;
  entry.job.progressPercent = 0;
  entry.job.failedItems = [];

  const totalTimerLabel = `[TaskSave:BG] 파일업로드_전체(${entry.job.label}, ${itemsToRun.length}건)`;
  console.time(totalTimerLabel);

  try {
    // 1. 드라이브 폴더는 최초 1회만 준비 (재시도 시 캐시된 폴더 ID 재사용 -> 폴더 중복 생성 방지)
    if (!entry.hasPrepared) {
      entry.job.status = 'preparing';
      rebuildSnapshotAndNotify();
      const folderTimerLabel = `[TaskSave:BG] 드라이브폴더_준비(${entry.job.label})`;
      console.time(folderTimerLabel);
      try {
        entry.preparedContext = await entry.config.prepareFolders();
        entry.hasPrepared = true;
      } finally {
        console.timeEnd(folderTimerLabel);
      }
    }

    const ctx = entry.preparedContext;
    entry.job.status = 'uploading';
    rebuildSnapshotAndNotify();

    // 2. 준비된 폴더에 파일 3개씩 동시 업로드
    const tracker = new ByteProgressTracker(
      itemsToRun.map((item) => (item.size > 0 ? item.size : 1)),
      (pct) => {
        const current = uploadEntries.get(jobId);
        if (!current) return;
        if (current.job.progressPercent !== pct) {
          current.job.progressPercent = pct;
          rebuildSnapshotAndNotify();
        }
      }
    );

    const succeededIds = new Set<string>();
    const failedIds = new Set<string>();
    const nextPendingItems: BackgroundUploadItemSpec<any>[] = [];
    const failedReports: BackgroundUploadFailedItem[] = [];

    const uploadWorkersTimer = `[TaskSave:BG] 파일전송_동시${concurrency}개(${entry.job.label})`;
    console.time(uploadWorkersTimer);
    try {
      await runWithConcurrency(itemsToRun, concurrency, async (item, idx) => {
        try {
          await item.run(ctx, (pct) => {
            tracker.updateFilePercent(idx, pct);
          });
          tracker.markFileUploaded(idx);
          succeededIds.add(item.id);
        } catch (err) {
          console.error(`[TaskSave:BG] File upload failed (${item.name}):`, err);
          tracker.markFileUploaded(idx);
          failedIds.add(item.id);
          nextPendingItems.push(item);
          failedReports.push({
            id: item.id,
            name: item.name,
            category: item.category,
            message: extractErrorMsg(err),
          });
        } finally {
          const current = uploadEntries.get(jobId);
          if (current) {
            current.job.completedCount += 1;
            rebuildSnapshotAndNotify();
          }
        }
      });
    } finally {
      console.timeEnd(uploadWorkersTimer);
    }

    // 3. 업로드 완료 후 후처리 (linkedDocuments / 프로필 사진 반영 등)
    if (entry.config.onBatchComplete && succeededIds.size > 0) {
      try {
        await entry.config.onBatchComplete(ctx, succeededIds, failedIds);
      } catch (postErr) {
        console.warn('[TaskSave:BG] Post-upload finalization warning:', postErr);
      }
    }

    console.timeEnd(totalTimerLabel);

    const current = uploadEntries.get(jobId);
    if (!current) return;

    current.pendingItems = nextPendingItems;
    current.job.failedItems = failedReports;

    if (failedReports.length > 0) {
      current.job.status = 'failed';
      rebuildSnapshotAndNotify();
    } else {
      tracker.markComplete();
      current.job.progressPercent = 100;
      current.job.status = 'completed';
      rebuildSnapshotAndNotify();
      setTimeout(() => {
        const latest = uploadEntries.get(jobId);
        if (latest && latest.job.status === 'completed') {
          uploadEntries.delete(jobId);
          rebuildSnapshotAndNotify();
        }
      }, 2600);
    }
  } catch (fatalErr) {
    console.timeEnd(totalTimerLabel);
    console.error(`[TaskSave:BG] Upload folder preparation failed (${entry.job.label}):`, fatalErr);
    const current = uploadEntries.get(jobId);
    if (!current) return;
    const msg = extractErrorMsg(fatalErr);
    current.job.status = 'failed';
    current.job.failedItems = itemsToRun.map((item) => ({
      id: item.id,
      name: item.name,
      category: item.category,
      message: msg,
    }));
    rebuildSnapshotAndNotify();
  }
}

export function enqueueBackgroundUpload<TContext>(
  config: EnqueueBackgroundUploadConfig<TContext>
): string | null {
  if (!config.items || config.items.length === 0) return null;
  const id = `bg-upload-${++jobSeq}-${Date.now()}`;
  const entry: InternalUploadEntry<TContext> = {
    job: {
      id,
      kind: 'upload',
      label: config.label,
      status: 'preparing',
      completedCount: 0,
      totalCount: config.items.length,
      progressPercent: 0,
      failedItems: [],
      startedAt: Date.now(),
    },
    config,
    hasPrepared: false,
    pendingItems: [...config.items],
  };
  uploadEntries.set(id, entry);
  rebuildSnapshotAndNotify();
  void executeUploadEntry(id);
  return id;
}

export function retryBackgroundJob(jobId: string): void {
  if (syncEntries.has(jobId)) {
    void executeSyncEntry(jobId);
    return;
  }
  if (uploadEntries.has(jobId)) {
    void executeUploadEntry(jobId);
  }
}
