import { useState, useEffect } from 'react';
import type { User as FirebaseUser } from 'firebase/auth';
import { fetchAuthenticatedApi } from '../utils/apiAuthClient';

export type DriveSyncStatus = 'IDLE' | 'RUNNING' | 'SUCCESS' | 'ERROR';

export interface DriveSyncState {
  lastSyncAt: number | null;
  lastSyncStatus: DriveSyncStatus;
  lastSyncError: string | null;
}

export interface DriveAutoSyncResult {
  success: boolean;
  skipped?: boolean;
  reason?: string;
  [key: string]: any;
}

const LOCAL_STORAGE_KEY = 'namu_last_drive_sync_at';

let lastAutoSyncTimestamp = 0;
let lastAttemptTimestamp = 0;
let cooldownUntilTimestamp = 0;
let isAutoSyncInProgress = false;

let lastSyncAt: number | null = (() => {
  try {
    const saved = localStorage.getItem(LOCAL_STORAGE_KEY);
    return saved ? Number(saved) : null;
  } catch {
    return null;
  }
})();

let lastSyncStatus: DriveSyncStatus = lastSyncAt ? 'SUCCESS' : 'IDLE';
let lastSyncError: string | null = null;

const stateListeners = new Set<() => void>();

function notifyStateChange() {
  stateListeners.forEach((listener) => {
    try {
      listener();
    } catch (e) {
      console.error('[DriveAutoSync] Listener notification error:', e);
    }
  });
}

/**
 * 마지막 동기화 상태 스냅샷 반환
 */
export function getDriveSyncState(): DriveSyncState {
  return {
    lastSyncAt,
    lastSyncStatus,
    lastSyncError,
  };
}

/**
 * 마지막 정상 동기화 타임스탬프 반환 (밀리초)
 */
export function getLastSuccessfulSyncAt(): number | null {
  return lastSyncAt;
}

/**
 * 마지막 동기화 시도 타임스탬프 반환 (밀리초)
 */
export function getLastSyncAttemptAt(): number {
  return lastAttemptTimestamp;
}

/**
 * 동기화 상태 변경 리스너 등록
 */
export function subscribeDriveSyncState(listener: () => void): () => void {
  stateListeners.add(listener);
  return () => {
    stateListeners.delete(listener);
  };
}

/**
 * React 컴포넌트에서 동기화 상태를 구독하기 위한 훅
 */
export function useDriveSyncState(): DriveSyncState {
  const [state, setState] = useState<DriveSyncState>(getDriveSyncState());

  useEffect(() => {
    const unsubscribe = subscribeDriveSyncState(() => {
      setState(getDriveSyncState());
    });
    return unsubscribe;
  }, []);

  return state;
}

/**
 * Google Drive 자동 동기화 단일 실행기 (3단계-D-5-B)
 * - 마지막 sync 후 30초 이내면 재호출 skip
 * - 429 Rate Limit / Cooldown 시 5분 백오프 적용
 * - 서버에서 409 (RUNNING) 응답 시 "이미 동기화 중"으로 조용히 skip
 * - 네트워크 오류 및 예외 발생 시에도 앱 동작에 영향 없도록 catch 후 조용히 처리
 * - lastSyncAt, lastSyncStatus, lastSyncError 상태 관리
 */
export async function runDriveAutoSync(user?: FirebaseUser | null): Promise<DriveAutoSyncResult> {
  const now = Date.now();

  // 쿨다운 대기 중인 경우 호출 스킵
  if (now < cooldownUntilTimestamp) {
    return {
      success: true,
      skipped: true,
      reason: 'RATE_LIMIT_COOLDOWN',
    };
  }

  // 중복 호출 방지: 마지막 자동 sync 후 30초 이내면 재호출 skip
  if (now - lastAutoSyncTimestamp < 30 * 1000) {
    return {
      success: true,
      skipped: true,
      reason: 'THROTTLED_30S',
    };
  }

  if (isAutoSyncInProgress) {
    return {
      success: true,
      skipped: true,
      reason: 'ALREADY_IN_PROGRESS',
    };
  }

  lastAttemptTimestamp = now;
  isAutoSyncInProgress = true;
  lastSyncStatus = 'RUNNING';
  notifyStateChange();

  try {
    let res: Response;
    if (user) {
      const idToken = await user.getIdToken();
      res = await fetch('/api/drive-changes-sync', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
      });
    } else {
      res = await fetchAuthenticatedApi('/api/drive-changes-sync', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
      });
    }

    // 구글 API Rate Limit(429) 또는 서버 일시 대기(503) 시 5분 쿨다운 적용
    if (res.status === 429 || res.status === 503) {
      cooldownUntilTimestamp = Date.now() + 5 * 60 * 1000;
      lastAutoSyncTimestamp = cooldownUntilTimestamp;
      lastSyncStatus = lastSyncAt ? 'SUCCESS' : 'IDLE';
      lastSyncError = '구글 드라이브 요청 한도로 인해 일시 대기 중입니다 (5분 후 자동 재개).';
      notifyStateChange();
      console.warn('[DriveAutoSync] Google Drive API 429/503 감지 - 5분 쿨다운 적용');
      return {
        success: true,
        skipped: true,
        reason: 'RATE_LIMITED_429',
      };
    }

    // 서버에서 409 RUNNING 응답이 오면 오류로 표시하지 말고 "이미 동기화 중"으로 조용히 skip
    if (res.status === 409) {
      lastAutoSyncTimestamp = Date.now();
      lastSyncStatus = lastSyncAt ? 'SUCCESS' : 'IDLE';
      notifyStateChange();
      console.log('[DriveAutoSync] 서버에서 이미 동기화 진행 중 (409 RUNNING) - 조용히 skip');
      return {
        success: true,
        skipped: true,
        reason: 'SERVER_RUNNING_409',
      };
    }

    if (!res.ok) {
      let errText = '';
      try {
        errText = await res.text();
      } catch {}
      const isQuota =
        res.status === 429 ||
        errText.toLowerCase().includes('quota') ||
        errText.toLowerCase().includes('resource_exhausted');

      if (isQuota) {
        cooldownUntilTimestamp = Date.now() + 30 * 60 * 1000;
        lastAutoSyncTimestamp = cooldownUntilTimestamp;
        lastSyncStatus = lastSyncAt ? 'SUCCESS' : 'IDLE';
        lastSyncError = 'Firestore 일일 무료 읽기 할당량이 초과되어 동기화가 일시 유예되었습니다.';
        notifyStateChange();
        console.warn('[DriveAutoSync] Firestore 할당량 초과 감지 - 30분 쿨다운 적용');
        return {
          success: true,
          skipped: true,
          reason: 'FIRESTORE_QUOTA_EXCEEDED',
        };
      }

      // 일반 오류 발생 시 최소 2분간 재시도 유예
      lastAutoSyncTimestamp = Date.now() + 2 * 60 * 1000;
      lastSyncStatus = 'ERROR';
      lastSyncError = `HTTP ${res.status}`;
      notifyStateChange();
      console.warn(`[DriveAutoSync] 동기화 요청 실패 (HTTP ${res.status}) - 2분 유예 적용`);
      return {
        success: false,
        reason: `HTTP_${res.status}`,
      };
    }

    const data = await res.json();

    // 서버 측에서 FIRESTORE_QUOTA_EXCEEDED 반환한 경우
    if (data.skipped && data.reason === 'FIRESTORE_QUOTA_EXCEEDED') {
      const remainingSec = Number(data.remainingSec) || 1800;
      cooldownUntilTimestamp = Date.now() + remainingSec * 1000;
      lastAutoSyncTimestamp = cooldownUntilTimestamp;
      lastSyncStatus = lastSyncAt ? 'SUCCESS' : 'IDLE';
      lastSyncError = 'Firestore 일일 무료 읽기 할당량이 초과되어 동기화가 일시 유예되었습니다.';
      notifyStateChange();
      console.warn(`[DriveAutoSync] Firestore 할당량 초과 안내 수신 - ${remainingSec}초 쿨다운 적용`);
      return {
        success: true,
        skipped: true,
        reason: 'FIRESTORE_QUOTA_EXCEEDED',
      };
    }

    // 서버 측에서 RATE_LIMIT_COOLDOWN 반환한 경우
    if (data.skipped && data.reason === 'RATE_LIMIT_COOLDOWN') {
      const remainingSec = Number(data.remainingSec) || 300;
      cooldownUntilTimestamp = Date.now() + remainingSec * 1000;
      lastAutoSyncTimestamp = cooldownUntilTimestamp;
      lastSyncStatus = lastSyncAt ? 'SUCCESS' : 'IDLE';
      notifyStateChange();
      return {
        success: true,
        skipped: true,
        reason: 'RATE_LIMIT_COOLDOWN',
      };
    }

    const completionTime = Date.now();
    lastAutoSyncTimestamp = completionTime;
    lastSyncAt = completionTime;
    lastSyncStatus = 'SUCCESS';
    lastSyncError = null;

    try {
      localStorage.setItem(LOCAL_STORAGE_KEY, String(completionTime));
    } catch {
      // ignore localStorage write errors
    }

    notifyStateChange();
    return {
      success: true,
      ...data,
    };
  } catch (error) {
    // sync 실패해도 앱 전체가 멈추지 않게 함
    lastAutoSyncTimestamp = Date.now() + 2 * 60 * 1000;
    lastSyncStatus = 'ERROR';
    lastSyncError = error instanceof Error ? error.message : '동기화 중 오류가 발생했습니다.';
    notifyStateChange();
    console.warn('[DriveAutoSync] 자동 동기화 네트워크 또는 예외 발생 (앱 정상 유지):', error);
    return {
      success: false,
      reason: 'EXCEPTION',
      error,
    };
  } finally {
    isAutoSyncInProgress = false;
  }
}
