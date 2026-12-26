import React, { useEffect, useSyncExternalStore } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  AlertCircle,
  CheckCircle2,
  Loader2,
  RefreshCw,
  UploadCloud,
  X,
} from 'lucide-react';
import {
  dismissBackgroundJob,
  getBackgroundJobsSnapshot,
  retryBackgroundJob,
  subscribeBackgroundJobs,
  type BackgroundJob,
} from '../../services/taskBackgroundJobManager';

/**
 * 전역 백그라운드 동기화/파일 업로드 상태 표시 바.
 * - 동기화 중 / 파일 올리는 중(X/Y, 진행률 %)을 화면에 표시합니다.
 * - 작업 완료 전에 페이지를 닫거나 새로고침하려 하면 브라우저 경고를 띄웁니다.
 * - 실패한 동기화나 실패한 파일 목록을 알려주고 [다시 시도]를 제공합니다.
 */
export default function BackgroundSaveStatusBar() {
  const jobs = useSyncExternalStore(
    subscribeBackgroundJobs,
    getBackgroundJobsSnapshot,
    getBackgroundJobsSnapshot
  );

  const hasActiveJob = jobs.some(
    (j) =>
      (j.kind === 'sync' && j.status === 'running') ||
      (j.kind === 'upload' && (j.status === 'preparing' || j.status === 'uploading'))
  );

  useEffect(() => {
    if (!hasActiveJob) return;
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '동기화 또는 파일 업로드가 진행 중입니다. 페이지를 나가시겠습니까?';
      return e.returnValue;
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => {
      window.removeEventListener('beforeunload', handleBeforeUnload);
    };
  }, [hasActiveJob]);

  if (jobs.length === 0) return null;

  return (
    <div
      aria-live="polite"
      className="fixed bottom-20 sm:bottom-5 right-4 z-[70] flex flex-col gap-2.5 w-[min(360px,calc(100vw-2rem))] pointer-events-none"
    >
      <AnimatePresence initial={false}>
        {jobs.map((job: BackgroundJob) => {
          if (job.kind === 'sync') {
            return (
              <motion.div
                key={job.id}
                initial={{ opacity: 0, y: 16, scale: 0.96 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: 12, scale: 0.96 }}
                transition={{ duration: 0.18 }}
                className="pointer-events-auto rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 shadow-lg px-4 py-3 text-xs"
              >
                <div className="flex items-start justify-between gap-2.5">
                  <div className="flex items-center gap-2.5 min-w-0">
                    {job.status === 'running' && (
                      <Loader2 size={16} className="animate-spin text-blue-600 dark:text-blue-400 shrink-0" />
                    )}
                    {job.status === 'completed' && (
                      <CheckCircle2 size={16} className="text-green-600 dark:text-green-400 shrink-0" />
                    )}
                    {job.status === 'failed' && (
                      <AlertCircle size={16} className="text-rose-600 dark:text-rose-400 shrink-0" />
                    )}
                    <div className="min-w-0">
                      <p className="font-bold text-neutral-900 dark:text-white truncate">
                        {job.status === 'running'
                          ? '동기화 중'
                          : job.status === 'completed'
                            ? '동기화 완료'
                            : '동기화 실패'}
                      </p>
                      <p className="text-[11px] text-neutral-500 dark:text-neutral-400 truncate">
                        {job.label}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    {job.status === 'failed' && (
                      <button
                        type="button"
                        onClick={() => retryBackgroundJob(job.id)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-bold bg-rose-50 hover:bg-rose-100 text-rose-700 dark:bg-rose-900/30 dark:hover:bg-rose-900/50 dark:text-rose-300 border border-rose-200 dark:border-rose-800 transition-colors cursor-pointer"
                      >
                        <RefreshCw size={12} />
                        다시 시도
                      </button>
                    )}
                    {job.status !== 'running' && (
                      <button
                        type="button"
                        onClick={() => dismissBackgroundJob(job.id)}
                        className="p-1 text-neutral-400 hover:text-neutral-700 dark:hover:text-neutral-200 rounded-lg transition-colors cursor-pointer"
                        aria-label="닫기"
                      >
                        <X size={14} />
                      </button>
                    )}
                  </div>
                </div>
                {job.status === 'failed' && job.errorMessage && (
                  <p className="mt-1.5 text-[11px] text-rose-600 dark:text-rose-400 break-words">
                    {job.errorMessage}
                  </p>
                )}
              </motion.div>
            );
          }

          // Upload job card
          const isWorking = job.status === 'preparing' || job.status === 'uploading';
          const displayCount = Math.min(
            job.totalCount,
            job.status === 'uploading' && job.completedCount < job.totalCount
              ? job.completedCount + 1
              : job.completedCount
          );

          return (
            <motion.div
              key={job.id}
              initial={{ opacity: 0, y: 16, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 12, scale: 0.96 }}
              transition={{ duration: 0.18 }}
              className="pointer-events-auto rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 shadow-lg px-4 py-3 text-xs"
            >
              <div className="flex items-start justify-between gap-2.5">
                <div className="flex items-center gap-2.5 min-w-0">
                  {isWorking && (
                    <UploadCloud size={16} className="text-blue-600 dark:text-blue-400 animate-pulse shrink-0" />
                  )}
                  {job.status === 'completed' && (
                    <CheckCircle2 size={16} className="text-green-600 dark:text-green-400 shrink-0" />
                  )}
                  {job.status === 'failed' && (
                    <AlertCircle size={16} className="text-rose-600 dark:text-rose-400 shrink-0" />
                  )}
                  <div className="min-w-0">
                    <p className="font-bold text-neutral-900 dark:text-white truncate">
                      {job.status === 'preparing'
                        ? `폴더 준비 중 (0/${job.totalCount})`
                        : job.status === 'uploading'
                          ? `파일 올리는 중 ${displayCount}/${job.totalCount}`
                          : job.status === 'completed'
                            ? `파일 업로드 완료 (${job.totalCount}/${job.totalCount})`
                            : `파일 업로드 실패 (${job.failedItems.length}건)`}
                    </p>
                    <p className="text-[11px] text-neutral-500 dark:text-neutral-400 truncate">
                      {job.label}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  {isWorking && (
                    <span className="text-[11px] font-bold tabular-nums text-blue-600 dark:text-blue-400">
                      {job.progressPercent}%
                    </span>
                  )}
                  {job.status === 'failed' && (
                    <button
                      type="button"
                      onClick={() => retryBackgroundJob(job.id)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-bold bg-rose-50 hover:bg-rose-100 text-rose-700 dark:bg-rose-900/30 dark:hover:bg-rose-900/50 dark:text-rose-300 border border-rose-200 dark:border-rose-800 transition-colors cursor-pointer"
                    >
                      <RefreshCw size={12} />
                      다시 시도
                    </button>
                  )}
                  {!isWorking && (
                    <button
                      type="button"
                      onClick={() => dismissBackgroundJob(job.id)}
                      className="p-1 text-neutral-400 hover:text-neutral-700 dark:hover:text-neutral-200 rounded-lg transition-colors cursor-pointer"
                      aria-label="닫기"
                    >
                      <X size={14} />
                    </button>
                  )}
                </div>
              </div>

              {isWorking && (
                <div className="mt-2.5 h-1.5 w-full rounded-full bg-neutral-100 dark:bg-neutral-800 overflow-hidden">
                  <div
                    className="h-full rounded-full bg-blue-600 dark:bg-blue-500 transition-all duration-200"
                    style={{ width: `${Math.max(4, Math.min(100, job.progressPercent))}%` }}
                  />
                </div>
              )}

              {job.status === 'failed' && job.failedItems.length > 0 && (
                <ul className="mt-2 max-h-32 overflow-y-auto space-y-1 rounded-xl bg-rose-50/70 dark:bg-rose-950/20 border border-rose-200/70 dark:border-rose-900/40 p-2">
                  {job.failedItems.map((item) => (
                    <li
                      key={item.id}
                      className="text-[11px] text-rose-700 dark:text-rose-300 leading-snug break-words"
                    >
                      <span className="font-semibold">• {item.name}</span>
                      {item.message ? ` — ${item.message}` : ''}
                    </li>
                  ))}
                </ul>
              )}
            </motion.div>
          );
        })}
      </AnimatePresence>
    </div>
  );
}
