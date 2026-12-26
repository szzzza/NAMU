import { doc, getDoc, onSnapshot, setDoc, serverTimestamp } from 'firebase/firestore';
import { db } from '../firebase';
import { TaskStatus } from '../types';

import {
  COLOR_PRESETS,
  DEFAULT_SEEKER_TYPES,
  DEFAULT_STATUS_MAPPINGS,
  DEFAULT_TASK_STATUSES,
  FullStatusConfig,
  JobSeekerTypeItem,
  StatusMappingItem,
  TaskStageType,
  TaskStatusItem,
  getStageType,
  isTaskActive,
  isTaskCompleted,
  isTaskConsultation,
  normalizeTaskStatus,
} from '../utils/taskStatusRules';

export {
  COLOR_PRESETS,
  DEFAULT_SEEKER_TYPES,
  DEFAULT_STATUS_MAPPINGS,
  DEFAULT_TASK_STATUSES,
  getStageType,
  isTaskActive,
  isTaskCompleted,
  isTaskConsultation,
  normalizeTaskStatus,
};
export type {
  FullStatusConfig,
  JobSeekerTypeItem,
  StatusMappingItem,
  TaskStageType,
  TaskStatusItem,
};

const LOCAL_STORAGE_MAPPINGS_KEY = 'namu_job_seeker_status_mappings';
const LOCAL_STORAGE_TASK_STATUSES_KEY = 'namu_task_statuses_list';
const LOCAL_STORAGE_SEEKER_TYPES_KEY = 'namu_job_seeker_types_list';

/**
 * 정규화 및 statusId 기준 매핑 보정 유틸리티
 */
export function normalizeStatusConfig(
  rawMappings?: any[],
  rawTaskStatuses?: any[],
  rawSeekerTypes?: any[]
): FullStatusConfig {
  // 1. Task Statuses normalization & sorting by sortOrder ASC
  let taskStatuses: TaskStatusItem[] = Array.isArray(rawTaskStatuses) && rawTaskStatuses.length > 0
    ? rawTaskStatuses
    : DEFAULT_TASK_STATUSES;

  taskStatuses = taskStatuses.map((ts, idx) => {
    let stageType: TaskStageType = ts.stageType || 'ACTIVE';
    if (!ts.stageType) {
      if (ts.key === 'consultation' || ts.label === '상담') {
        stageType = 'CONSULTATION';
      } else if (ts.key === 'completion' || ts.label === '완료') {
        stageType = 'COMPLETED';
      } else {
        stageType = 'ACTIVE';
      }
    }
    return {
      ...ts,
      id: ts.id || `ts_${ts.key || idx}`,
      key: ts.key || `status_${idx}`,
      label: ts.label || '상태',
      color: ts.color || COLOR_PRESETS[0].value,
      sortOrder: typeof ts.sortOrder === 'number' ? ts.sortOrder : idx,
      stageType,
    };
  }).sort((a, b) => a.sortOrder - b.sortOrder);

  // 2. Seeker Types normalization & sorting by sortOrder ASC
  let seekerTypes: JobSeekerTypeItem[] = Array.isArray(rawSeekerTypes) && rawSeekerTypes.length > 0
    ? rawSeekerTypes
    : DEFAULT_SEEKER_TYPES;

  seekerTypes = seekerTypes.map((st, idx) => ({
    ...st,
    id: st.id || `st_${idx}`,
    name: st.name || '유형',
    color: st.color || COLOR_PRESETS[0].value,
    sortOrder: typeof st.sortOrder === 'number' ? st.sortOrder : idx,
  })).sort((a, b) => a.sortOrder - b.sortOrder);

  // 3. Mappings normalization strictly based on statusId
  const rawMaps: any[] = Array.isArray(rawMappings) && rawMappings.length > 0
    ? rawMappings
    : DEFAULT_STATUS_MAPPINGS;

  const statusIdMap = new Map<string, StatusMappingItem>();

  rawMaps.forEach((m) => {
    // If statusId is missing, resolve it by matching taskStatus id, key, or label
    let resolvedStatusId = m.statusId;
    if (!resolvedStatusId) {
      const matchedTs = taskStatuses.find(
        (ts) => ts.id === m.id || ts.key === m.taskStatus || ts.label === m.taskStatusLabel
      );
      if (matchedTs) {
        resolvedStatusId = matchedTs.id;
      }
    }

    if (resolvedStatusId) {
      const existing = statusIdMap.get(resolvedStatusId);
      const seekerStatuses = Array.isArray(m.seekerStatuses) ? m.seekerStatuses : [];
      const jobSeekerTypeIds = Array.isArray(m.jobSeekerTypeIds) ? m.jobSeekerTypeIds : [];

      if (!existing) {
        statusIdMap.set(resolvedStatusId, {
          id: m.id || `mapping_${resolvedStatusId}`,
          statusId: resolvedStatusId,
          taskStatus: m.taskStatus || '',
          taskStatusLabel: m.taskStatusLabel || '',
          seekerStatuses,
          jobSeekerTypeIds,
        });
      } else {
        // Merge without duplicates
        const mergedStatuses = Array.from(new Set([...existing.seekerStatuses, ...seekerStatuses]));
        const mergedIds = Array.from(new Set([...(existing.jobSeekerTypeIds || []), ...jobSeekerTypeIds]));
        statusIdMap.set(resolvedStatusId, {
          ...existing,
          seekerStatuses: mergedStatuses,
          jobSeekerTypeIds: mergedIds,
        });
      }
    }
  });

  // Ensure every taskStatus has a corresponding mapping entry in statusIdMap
  taskStatuses.forEach((ts) => {
    if (!statusIdMap.has(ts.id)) {
      statusIdMap.set(ts.id, {
        id: `mapping_${ts.id}`,
        statusId: ts.id,
        taskStatus: ts.key,
        taskStatusLabel: ts.label,
        seekerStatuses: [],
        jobSeekerTypeIds: [],
      });
    } else {
      const existing = statusIdMap.get(ts.id)!;
      existing.taskStatus = ts.key;
      existing.taskStatusLabel = ts.label;
    }
  });

  // Return mappings in the exact order of taskStatuses
  const normalizedMappings: StatusMappingItem[] = taskStatuses.map((ts) => statusIdMap.get(ts.id)!);

  return {
    mappings: normalizedMappings,
    taskStatuses,
    seekerTypes,
  };
}

let cachedStatusConfig: FullStatusConfig | null = null;
const statusConfigListeners = new Set<(config: FullStatusConfig) => void>();
let firestoreConfigUnsub: (() => void) | null = null;

function notifyStatusConfigListeners(config: FullStatusConfig): void {
  statusConfigListeners.forEach((listener) => {
    try {
      listener(config);
    } catch (err) {
      console.warn('[StatusMapping] Listener notification error:', err);
    }
  });
}

function readLocalStatusConfigSync(): FullStatusConfig | null {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return null;
    const savedMappings = localStorage.getItem(LOCAL_STORAGE_MAPPINGS_KEY);
    const savedTaskStatuses = localStorage.getItem(LOCAL_STORAGE_TASK_STATUSES_KEY);
    const savedSeekerTypes = localStorage.getItem(LOCAL_STORAGE_SEEKER_TYPES_KEY);
    if (!savedMappings && !savedTaskStatuses && !savedSeekerTypes) return null;
    return normalizeStatusConfig(
      savedMappings ? JSON.parse(savedMappings) : undefined,
      savedTaskStatuses ? JSON.parse(savedTaskStatuses) : undefined,
      savedSeekerTypes ? JSON.parse(savedSeekerTypes) : undefined
    );
  } catch {
    return null;
  }
}

function persistLocalStatusConfig(config: FullStatusConfig): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    localStorage.setItem(LOCAL_STORAGE_MAPPINGS_KEY, JSON.stringify(config.mappings));
    localStorage.setItem(LOCAL_STORAGE_TASK_STATUSES_KEY, JSON.stringify(config.taskStatuses));
    localStorage.setItem(LOCAL_STORAGE_SEEKER_TYPES_KEY, JSON.stringify(config.seekerTypes));
  } catch {
    // ignore
  }
}

/**
 * 동기적으로 현재 캐시된 상태 설정을 반환합니다. (없으면 localStorage -> 기본값)
 */
export function getCachedStatusConfig(): FullStatusConfig {
  if (cachedStatusConfig) return cachedStatusConfig;
  const local = readLocalStatusConfigSync();
  if (local) {
    cachedStatusConfig = local;
    return local;
  }
  return normalizeStatusConfig(
    DEFAULT_STATUS_MAPPINGS,
    DEFAULT_TASK_STATUSES,
    DEFAULT_SEEKER_TYPES
  );
}

function ensureRealtimeStatusConfigListener(): void {
  if (firestoreConfigUnsub) return;
  try {
    const docRef = doc(db, 'admin_settings', 'job_seeker_status_mapping');
    firestoreConfigUnsub = onSnapshot(
      docRef,
      (snap) => {
        if (!snap.exists()) return;
        const data = snap.data();
        const normalized = normalizeStatusConfig(
          data?.items,
          data?.taskStatuses,
          data?.seekerTypes
        );
        cachedStatusConfig = normalized;
        persistLocalStatusConfig(normalized);
        notifyStatusConfigListeners(normalized);
      },
      (err) => {
        // 인증 전 또는 오프라인 시 조용히 무시하고 추후 재시도 가능하도록 해제
        console.warn('[StatusMapping] Realtime snapshot unavailable:', err?.code || err?.message);
        if (firestoreConfigUnsub) {
          firestoreConfigUnsub();
          firestoreConfigUnsub = null;
        }
      }
    );
  } catch {
    firestoreConfigUnsub = null;
  }
}

/**
 * 관리자 설정의 상태 매칭/상태 목록 변경을 실시간 구독합니다.
 * 설정 저장 시 즉시 모든 구독 컴포넌트에 새 설정이 전달됩니다.
 */
export function subscribeFullStatusConfig(
  listener: (config: FullStatusConfig) => void
): () => void {
  statusConfigListeners.add(listener);
  ensureRealtimeStatusConfigListener();

  // 즉시 캐시/로컬 값 전달 후 백그라운드 최신화
  if (cachedStatusConfig) {
    listener(cachedStatusConfig);
  } else {
    const syncInitial = getCachedStatusConfig();
    listener(syncInitial);
    getFullStatusConfig().catch(() => {});
  }

  return () => {
    statusConfigListeners.delete(listener);
    if (statusConfigListeners.size === 0 && firestoreConfigUnsub) {
      firestoreConfigUnsub();
      firestoreConfigUnsub = null;
    }
  };
}

/**
 * 상태 설정 메모리 캐시를 무효화합니다.
 */
export function invalidateStatusConfigCache(): void {
  cachedStatusConfig = null;
}

/**
 * Firestore 및 localStorage에서 전체 매칭 및 상태/유형 설정 불러오기 (세션 메모리 캐시 적용)
 */
export async function getFullStatusConfig(forceRefresh = false): Promise<FullStatusConfig> {
  if (!forceRefresh && cachedStatusConfig) {
    return cachedStatusConfig;
  }

  let mappings = DEFAULT_STATUS_MAPPINGS;
  let taskStatuses = DEFAULT_TASK_STATUSES;
  let seekerTypes = DEFAULT_SEEKER_TYPES;

  try {
    const docRef = doc(db, 'admin_settings', 'job_seeker_status_mapping');
    const snap = await getDoc(docRef);

    if (snap.exists()) {
      const data = snap.data();
      const result = normalizeStatusConfig(data?.items, data?.taskStatuses, data?.seekerTypes);
      cachedStatusConfig = result;
      persistLocalStatusConfig(result);
      notifyStatusConfigListeners(result);
      return result;
    }
  } catch (error) {
    console.warn('[StatusMapping] Firestore 조회 실패, 로컬 캐시 조회 시도:', error);
  }

  // Local fallback
  const localFallback = readLocalStatusConfigSync();
  if (localFallback) {
    cachedStatusConfig = localFallback;
    notifyStatusConfigListeners(localFallback);
    return localFallback;
  }

  const defaultResult = normalizeStatusConfig(mappings, taskStatuses, seekerTypes);
  cachedStatusConfig = defaultResult;
  notifyStatusConfigListeners(defaultResult);
  return defaultResult;
}

/**
 * 하위 호환용 매칭 목록 조회 함수 (sortOrder ASC)
 */
export async function getJobSeekerStatusMappings(): Promise<StatusMappingItem[]> {
  const config = await getFullStatusConfig();
  return config.mappings;
}

/**
 * 구직외국인 유형 목록 조회 함수 (sortOrder ASC)
 */
export async function getJobSeekerTypes(): Promise<JobSeekerTypeItem[]> {
  const config = await getFullStatusConfig();
  return config.seekerTypes;
}

/**
 * 업무상태 목록 조회 함수 (sortOrder ASC)
 */
export async function getTaskStatuses(): Promise<TaskStatusItem[]> {
  const config = await getFullStatusConfig();
  return config.taskStatuses;
}

/**
 * 전체 매칭 및 상태/유형 설정 저장하기
 */
export async function saveFullStatusConfig(config: FullStatusConfig): Promise<void> {
  const normalized = normalizeStatusConfig(config.mappings, config.taskStatuses, config.seekerTypes);
  cachedStatusConfig = normalized;

  // 1. localStorage 캐시
  persistLocalStatusConfig(normalized);

  // 2. 즉시 구독자에게 반영
  notifyStatusConfigListeners(normalized);

  // 3. Firestore 저장
  const docRef = doc(db, 'admin_settings', 'job_seeker_status_mapping');
  await setDoc(
    docRef,
    {
      items: normalized.mappings,
      taskStatuses: normalized.taskStatuses,
      seekerTypes: normalized.seekerTypes,
      updatedAt: serverTimestamp(),
    },
    { merge: true }
  );
}

/**
 * 하위 호환용 매칭 목록 저장 함수
 */
export async function saveJobSeekerStatusMappings(items: StatusMappingItem[]): Promise<void> {
  const currentConfig = await getFullStatusConfig();
  await saveFullStatusConfig({
    ...currentConfig,
    mappings: items,
  });
}



/**
 * 서류준비·접수·보완·완료 등 계약 이후 단계인지 여부 확인
 * (계약금 입금일 입력 시 이 단계들은 절대 낮추지 않음)
 */
export const LATER_TASK_STAGES: readonly TaskStatus[] = [
  'preparation',
  'submission',
  'supplement',
  'completion',
];

export function isLaterTaskStage(status: string | null | undefined): boolean {
  if (!status) return false;
  return LATER_TASK_STAGES.includes(normalizeTaskStatus(status, 'consultation'));
}

/**
 * 구직자 유형이 이미 계약 이후 단계(서류준비·접수·보완·완료)에 해당하는지 여부 확인
 */
export function isLaterSeekerStage(
  seekerStatus: string | null | undefined,
  mappings?: StatusMappingItem[] | null,
): boolean {
  if (!seekerStatus) return false;
  const normSeeker = seekerStatus.trim().toLowerCase();
  if (!normSeeker) return false;

  if (mappings && mappings.length > 0) {
    const matchedRules = mappings.filter((m) =>
      (m.seekerStatuses || []).some((s) => s.trim().toLowerCase() === normSeeker)
    );
    if (matchedRules.length > 0) {
      return matchedRules.some((m) =>
        isLaterTaskStage(m.taskStatus || m.taskStatusLabel || m.statusId)
      );
    }
  }

  return (
    normSeeker === '서류' ||
    normSeeker.startsWith('완료') ||
    normSeeker === '취업완료'
  );
}

export interface DownPaymentStatusUpdateInput {
  newDownPaymentDate: string;
  currentTaskStatus?: string | null;
  currentContractDate?: string | null;
  currentSeekerStatus?: string | null;
  isLinkedSeeker?: boolean;
  mappings?: StatusMappingItem[] | null;
}

export interface DownPaymentStatusUpdateResult {
  nextTaskStatus?: TaskStatus;
  taskStatusChanged: boolean;
  nextContractDate?: string;
  contractDateChanged: boolean;
  nextSeekerStatus?: string;
  seekerStatusChanged: boolean;
}

export interface DownPaymentClearEvalInput {
  savedDownPaymentDate?: string | null;
  nextDownPaymentDate?: string | null;
  currentTaskStatus?: string | null;
  currentContractDate?: string | null;
  currentSeekerStatus?: string | null;
  isLinkedSeeker?: boolean;
  mappings?: StatusMappingItem[] | null;
}

export interface DownPaymentClearEvalResult {
  isClearedFromSaved: boolean;
  needsConfirm: boolean;
  shouldAutoRevert: boolean;
  shouldClearContractDate: boolean;
  clearedDate: string;
}

const normalizeDateKey = (value?: string | null): string =>
  String(value || '').trim().replace(/\./g, '-');

/**
 * 저장돼 있던 계약금 입금일을 사용자가 비우고 저장할 때의 되돌림 여부 판정
 * - 원래 비어 있었거나 저장 전에 다시 입력한 경우: 아무것도 변경하지 않음
 * - 업무 상태가 '계약'(contract)이면 '상담' / 구직자 '등록'으로 자동 되돌림
 * - 서류준비·접수·보완·완료 단계면 저장 시 확인창 필요(needsConfirm: true)
 * - 계약일이 지운 입금일과 같으면 계약일도 함께 비움
 */
export function evaluateDownPaymentClear(
  input: DownPaymentClearEvalInput
): DownPaymentClearEvalResult {
  const savedDate = String(input.savedDownPaymentDate || '').trim();
  const nextDate = String(input.nextDownPaymentDate || '').trim();
  const isClearedFromSaved = Boolean(savedDate) && !nextDate;

  if (!isClearedFromSaved) {
    return {
      isClearedFromSaved: false,
      needsConfirm: false,
      shouldAutoRevert: false,
      shouldClearContractDate: false,
      clearedDate: '',
    };
  }

  const shouldClearContractDate = Boolean(
    input.currentContractDate &&
      normalizeDateKey(input.currentContractDate) === normalizeDateKey(savedDate)
  );

  const hasTaskStatus = Boolean(
    input.currentTaskStatus && String(input.currentTaskStatus).trim()
  );
  const normTaskStatus = hasTaskStatus
    ? normalizeTaskStatus(input.currentTaskStatus, 'consultation')
    : null;
  const taskIsLater = normTaskStatus ? isLaterTaskStage(normTaskStatus) : false;
  const seekerIsLater = Boolean(
    input.isLinkedSeeker && isLaterSeekerStage(input.currentSeekerStatus, input.mappings)
  );
  const needsConfirm = taskIsLater || seekerIsLater;

  const shouldAutoRevert =
    !needsConfirm &&
    (normTaskStatus === 'contract' ||
      (!hasTaskStatus &&
        Boolean(input.isLinkedSeeker) &&
        (input.currentSeekerStatus || '').trim() !== '등록'));

  return {
    isClearedFromSaved: true,
    needsConfirm,
    shouldAutoRevert,
    shouldClearContractDate,
    clearedDate: savedDate,
  };
}

/**
 * 계약금 입금일을 사용자가 새로 입력하거나 변경했을 때의 공통 상태·계약일 계산
 * - 입금일을 지운 경우(''): 입력 중에는 즉시 변경하지 않고 저장 시 evaluateDownPaymentClear로 처리
 * - 업무 상태가 '상담'(consultation)이면 '계약'(contract)으로 승격
 * - 계약일(contractDate)이 비어 있을 때만 입금일로 채움 (기존 계약일 덮어쓰지 않음)
 * - 이미 서류준비·접수·보완·완료 단계면 업무 상태와 구직자 유형 모두 낮추지 않음
 * - 위 조건에 해당하지 않고 구직자 연계 상태이면 구직자 유형을 '진행'으로 변경
 */
export function resolveDownPaymentStatusUpdate(
  input: DownPaymentStatusUpdateInput
): DownPaymentStatusUpdateResult {
  const dateStr = (input.newDownPaymentDate || '').trim();
  if (!dateStr) {
    return {
      taskStatusChanged: false,
      contractDateChanged: false,
      seekerStatusChanged: false,
    };
  }

  const hasTaskStatus = Boolean(input.currentTaskStatus && String(input.currentTaskStatus).trim());
  const normTaskStatus = hasTaskStatus
    ? normalizeTaskStatus(input.currentTaskStatus, 'consultation')
    : null;
  const taskIsLater = normTaskStatus ? isLaterTaskStage(normTaskStatus) : false;
  const seekerIsLater = isLaterSeekerStage(input.currentSeekerStatus, input.mappings);
  const isLater = taskIsLater || seekerIsLater;

  const taskStatusChanged = normTaskStatus === 'consultation';
  const nextTaskStatus = taskStatusChanged ? ('contract' as TaskStatus) : (normTaskStatus || undefined);

  const hasExistingContractDate = Boolean(
    input.currentContractDate && String(input.currentContractDate).trim()
  );
  const contractDateChanged = !hasExistingContractDate;
  const nextContractDate = contractDateChanged ? dateStr : (input.currentContractDate || undefined);

  const shouldSetSeekerInProgress = Boolean(
    input.isLinkedSeeker && !isLater && (input.currentSeekerStatus || '').trim() !== '진행'
  );

  return {
    nextTaskStatus,
    taskStatusChanged,
    nextContractDate,
    contractDateChanged,
    nextSeekerStatus: shouldSetSeekerInProgress ? '진행' : (input.currentSeekerStatus || undefined),
    seekerStatusChanged: shouldSetSeekerInProgress,
  };
}

/**
 * 특정 업무 상태에 매칭되는 구직자 유형 반환
 * - 관리자 설정(admin_settings/job_seeker_status_mapping)의 mappings가 유일한 기준
 * - mappings가 아직 로드되지 않았거나([]) 해당 상태의 매칭 규칙이 비어 있으면 null 반환
 * - currentSeekerStatus가 이미 매칭 목록에 속해 있다면 현재 값 유지
 * - 그렇지 않다면 매칭 규칙의 첫 번째 구직자 유형 반환
 */
export function getMatchedSeekerStatus(
  taskStatusOrLabel: string,
  mappings?: StatusMappingItem[] | null,
  currentSeekerStatus?: string | null
): string | null {
  if (!taskStatusOrLabel) return null;
  // mappings가 명시적으로 빈 배열([])로 전달된 경우(설정 미로딩 상태) 기본값으로 임의 계산하지 않음
  const activeMappings = mappings === undefined ? DEFAULT_STATUS_MAPPINGS : mappings;
  if (!activeMappings || activeMappings.length === 0) return null;

  const norm = taskStatusOrLabel.trim().toLowerCase();
  const normCanonical = normalizeTaskStatus(taskStatusOrLabel);

  const matched = activeMappings.find(
    (m) =>
      (m.statusId && m.statusId.trim().toLowerCase() === norm) ||
      (m.taskStatus && m.taskStatus.trim().toLowerCase() === norm) ||
      (m.taskStatusLabel && m.taskStatusLabel.trim().toLowerCase() === norm) ||
      (m.taskStatus && normalizeTaskStatus(m.taskStatus) === normCanonical) ||
      (m.taskStatusLabel && normalizeTaskStatus(m.taskStatusLabel) === normCanonical)
  );

  if (!matched || !matched.seekerStatuses || matched.seekerStatuses.length === 0) {
    return null;
  }

  if (currentSeekerStatus) {
    const normCurrent = currentSeekerStatus.trim().toLowerCase();
    const existingMatch = matched.seekerStatuses.find(
      (s) => s.trim().toLowerCase() === normCurrent
    );
    if (existingMatch) {
      return currentSeekerStatus;
    }
  }

  return matched.seekerStatuses[0];
}

/**
 * 구직자 유형(예: '진행', '면접', '등록', '보류', '서류', '완료(자사)' 등)에 매칭되는 업무 상태(TaskStatus) 반환
 *
 * - 관리자 설정(admin_settings/job_seeker_status_mapping)의 mappings가 유일한 기준
 * - mappings가 아직 로드되지 않았거나([]) 매칭되는 규칙이 없으면 null 반환
 * - currentTaskStatus가 이미 매칭되는 규칙 중 하나에 포함되면 현재 업무 상태 유지
 * - 포함되지 않으면 첫 번째 매칭 규칙의 업무 상태(Canonical TaskStatus) 반환
 */
export function getMatchedTaskStatus(
  seekerStatus: string | null | undefined,
  mappings?: StatusMappingItem[] | null,
  _taskStatuses: TaskStatusItem[] = DEFAULT_TASK_STATUSES,
  currentTaskStatus?: string | null
): TaskStatus | null {
  if (!seekerStatus) return null;
  // mappings가 명시적으로 빈 배열([])로 전달된 경우(설정 미로딩 상태) 기본값으로 임의 계산하지 않음
  const activeMappings = mappings === undefined ? DEFAULT_STATUS_MAPPINGS : mappings;
  if (!activeMappings || activeMappings.length === 0) return null;

  const normSeeker = seekerStatus.trim().toLowerCase();

  // Find all mapping rules that include this seeker status
  const matchedRules = activeMappings.filter((m) =>
    (m.seekerStatuses || []).some((s) => s.trim().toLowerCase() === normSeeker)
  );

  if (matchedRules.length === 0) {
    return null;
  }

  // If current task status is already valid under one of the matched rules, keep it
  if (currentTaskStatus) {
    const normCurrent = normalizeTaskStatus(currentTaskStatus);
    const isAlreadyMatched = matchedRules.some((m) => {
      const ruleTaskStatus = normalizeTaskStatus(m.taskStatus || m.taskStatusLabel || m.statusId);
      return ruleTaskStatus === normCurrent;
    });
    if (isAlreadyMatched) {
      return normCurrent;
    }
  }

  // Otherwise, select the primary matched rule's task status
  const primaryRule = matchedRules[0];
  const resolvedStatus = primaryRule.taskStatus || primaryRule.taskStatusLabel || primaryRule.statusId;
  return normalizeTaskStatus(resolvedStatus);
}



