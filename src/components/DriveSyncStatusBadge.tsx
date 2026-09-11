import React, { useState, useEffect } from 'react';
import { useDriveSyncState } from '../services/driveAutoSyncService';
import { cn } from '../lib/utils';

export function formatSyncRelativeTime(timestamp: number | null): string {
  if (!timestamp) return '방금 전';
  const diffSec = Math.max(0, Math.floor((Date.now() - timestamp) / 1000));
  if (diffSec < 60) {
    return '방금 전';
  }
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) {
    return `${diffMin}분 전`;
  }
  const diffHour = Math.floor(diffMin / 60);
  if (diffHour < 24) {
    return `${diffHour}시간 전`;
  }
  const diffDay = Math.floor(diffHour / 24);
  return `${diffDay}일 전`;
}

interface DriveSyncStatusBadgeProps {
  className?: string;
  hasError?: boolean;
  errorMessage?: string | null;
}

export default function DriveSyncStatusBadge({ className, hasError, errorMessage }: DriveSyncStatusBadgeProps) {
  const { lastSyncAt, lastSyncStatus, lastSyncError } = useDriveSyncState();
  const [, setTick] = useState(0);

  // 30초마다 상대 시간 텍스트 자동 갱신
  useEffect(() => {
    const timer = setInterval(() => {
      setTick((t) => t + 1);
    }, 30000);
    return () => clearInterval(timer);
  }, []);

  const isError = typeof hasError === 'boolean' ? hasError : (lastSyncStatus === 'ERROR' || !!lastSyncError);
  const errorTitle = errorMessage || lastSyncError || 'Drive 동기화 오류';

  if (isError) {
    return (
      <span
        title={errorTitle}
        className={cn(
          "inline-flex items-center gap-1.5 px-2 py-0.5 rounded text-[11px] font-medium text-rose-600 bg-rose-50 dark:text-rose-400 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-900/50 select-none",
          className
        )}
      >
        <span className="w-1.5 h-1.5 rounded-full bg-rose-500" />
        Drive 동기화 오류
      </span>
    );
  }

  if (lastSyncStatus === 'RUNNING' && !lastSyncAt) {
    return (
      <span
        className={cn(
          "inline-flex items-center gap-1.5 px-2 py-0.5 rounded text-[11px] font-normal text-emerald-600 dark:text-emerald-400 select-none",
          className
        )}
      >
        <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
        Drive 동기화 중...
      </span>
    );
  }

  if (!lastSyncAt) {
    return null;
  }

  const relativeText = formatSyncRelativeTime(lastSyncAt);

  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 px-2 py-0.5 rounded text-[11px] font-normal text-neutral-500 dark:text-neutral-400 select-none",
        className
      )}
    >
      <span
        className={cn(
          "w-1.5 h-1.5 rounded-full bg-emerald-500",
          lastSyncStatus === 'RUNNING' && "animate-pulse"
        )}
      />
      Drive 자동 동기화 · {relativeText}
    </span>
  );
}
