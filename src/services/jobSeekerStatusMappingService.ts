import { doc, getDoc, setDoc, serverTimestamp } from 'firebase/firestore';
import { db } from '../firebase';
import { TaskStatus } from '../types';

export type TaskStageType = 'CONSULTATION' | 'ACTIVE' | 'COMPLETED';

export interface StatusMappingItem {
  id: string;
  statusId: string; // 고유 업무상태 ID (TaskStatusItem.id) 기준 매칭
  taskStatus: TaskStatus | string;
  taskStatusLabel: string;
  seekerStatuses: string[];
  jobSeekerTypeIds?: string[];
}

export interface TaskStatusItem {
  id: string;
  key: string;
  label: string;
  color: string;
  description?: string;
  isDefault?: boolean;
  sortOrder: number;
  stageType: TaskStageType;
}

export interface JobSeekerTypeItem {
  id: string;
  name: string;
  color: string;
  description?: string;
  isDefault?: boolean;
  sortOrder: number;
}

export const COLOR_PRESETS = [
  { label: '파랑', value: 'bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-950/40 dark:text-blue-300 dark:border-blue-800' },
  { label: '주황', value: 'bg-orange-50 text-orange-700 border-orange-200 dark:bg-orange-950/40 dark:text-orange-300 dark:border-orange-800' },
  { label: '하늘', value: 'bg-sky-50 text-sky-700 border-sky-200 dark:bg-sky-950/40 dark:text-sky-300 dark:border-sky-800' },
  { label: '보라', value: 'bg-purple-50 text-purple-700 border-purple-200 dark:bg-purple-950/40 dark:text-purple-300 dark:border-purple-800' },
  { label: '호박', value: 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800' },
  { label: '초록', value: 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800' },
  { label: '청록', value: 'bg-teal-50 text-teal-700 border-teal-200 dark:bg-teal-950/40 dark:text-teal-300 dark:border-teal-800' },
  { label: '인디고', value: 'bg-indigo-50 text-indigo-700 border-indigo-200 dark:bg-indigo-950/40 dark:text-indigo-300 dark:border-indigo-800' },
  { label: '로즈', value: 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/40 dark:text-rose-300 dark:border-rose-800' },
  { label: '회색', value: 'bg-neutral-100 text-neutral-600 border-neutral-200 dark:bg-neutral-800 dark:text-neutral-400 dark:border-neutral-700' },
];

export const DEFAULT_TASK_STATUSES: TaskStatusItem[] = [
  { id: 'ts_consultation', key: 'consultation', label: '상담', color: COLOR_PRESETS[0].value, description: '초기 문의 및 상담 단계', isDefault: true, sortOrder: 0, stageType: 'CONSULTATION' },
  { id: 'ts_contract', key: 'contract', label: '계약', color: COLOR_PRESETS[1].value, description: '위임계약 체결 단계', isDefault: true, sortOrder: 1, stageType: 'ACTIVE' },
  { id: 'ts_preparation', key: 'preparation', label: '서류준비', color: COLOR_PRESETS[2].value, description: '신청에 필요한 구비서류 작성 및 준비', isDefault: true, sortOrder: 2, stageType: 'ACTIVE' },
  { id: 'ts_submission', key: 'submission', label: '접수', color: COLOR_PRESETS[3].value, description: '출입국관서 또는 기관에 서류 공식 접수', isDefault: true, sortOrder: 3, stageType: 'ACTIVE' },
  { id: 'ts_supplement', key: 'supplement', label: '보완', color: COLOR_PRESETS[4].value, description: '보완 요구사항 대응 및 서류 추가 제출', isDefault: true, sortOrder: 4, stageType: 'ACTIVE' },
  { id: 'ts_completion', key: 'completion', label: '완료', color: COLOR_PRESETS[5].value, description: '업무 승인 및 최종 처리 종결', isDefault: true, sortOrder: 5, stageType: 'COMPLETED' },
];

export const DEFAULT_SEEKER_TYPES: JobSeekerTypeItem[] = [
  { id: 'st_reg', name: '등록', color: COLOR_PRESETS[0].value, description: '신규 구직자 등록', isDefault: true, sortOrder: 0 },
  { id: 'st_prog', name: '진행', color: COLOR_PRESETS[1].value, description: '구직 알선 및 취업 진행 중', isDefault: true, sortOrder: 1 },
  { id: 'st_interview', name: '면접', color: COLOR_PRESETS[3].value, description: '고용업체와 면접 일정 진행', isDefault: true, sortOrder: 2 },
  { id: 'st_doc', name: '서류', color: COLOR_PRESETS[2].value, description: '비자 및 고용 관련 서류 준비/제출', isDefault: true, sortOrder: 3 },
  { id: 'st_done_internal', name: '완료(자사)', color: COLOR_PRESETS[5].value, description: '자사를 통한 매칭 및 채용 완료', isDefault: true, sortOrder: 4 },
  { id: 'st_done_external', name: '완료(타사)', color: COLOR_PRESETS[6].value, description: '타사를 통한 채용 또는 개인 취업 완료', isDefault: true, sortOrder: 5 },
  { id: 'st_hold', name: '보류', color: COLOR_PRESETS[9].value, description: '구직 일시 보류 또는 대기', isDefault: true, sortOrder: 6 },
];

export const DEFAULT_STATUS_MAPPINGS: StatusMappingItem[] = [
  {
    id: 'mapping_ts_consultation',
    statusId: 'ts_consultation',
    taskStatus: 'consultation',
    taskStatusLabel: '상담',
    seekerStatuses: ['등록'],
    jobSeekerTypeIds: ['st_reg'],
  },
  {
    id: 'mapping_ts_contract',
    statusId: 'ts_contract',
    taskStatus: 'contract',
    taskStatusLabel: '계약',
    seekerStatuses: ['진행', '면접'],
    jobSeekerTypeIds: ['st_prog', 'st_interview'],
  },
  {
    id: 'mapping_ts_preparation',
    statusId: 'ts_preparation',
    taskStatus: 'preparation',
    taskStatusLabel: '서류준비',
    seekerStatuses: ['서류'],
    jobSeekerTypeIds: ['st_doc'],
  },
  {
    id: 'mapping_ts_submission',
    statusId: 'ts_submission',
    taskStatus: 'submission',
    taskStatusLabel: '접수',
    seekerStatuses: ['서류'],
    jobSeekerTypeIds: ['st_doc'],
  },
  {
    id: 'mapping_ts_supplement',
    statusId: 'ts_supplement',
    taskStatus: 'supplement',
    taskStatusLabel: '보완',
    seekerStatuses: ['서류'],
    jobSeekerTypeIds: ['st_doc'],
  },
  {
    id: 'mapping_ts_completion',
    statusId: 'ts_completion',
    taskStatus: 'completion',
    taskStatusLabel: '완료',
    seekerStatuses: ['완료(자사)'],
    jobSeekerTypeIds: ['st_done_internal'],
  },
];

const LOCAL_STORAGE_MAPPINGS_KEY = 'namu_job_seeker_status_mappings';
const LOCAL_STORAGE_TASK_STATUSES_KEY = 'namu_task_statuses_list';
const LOCAL_STORAGE_SEEKER_TYPES_KEY = 'namu_job_seeker_types_list';

export interface FullStatusConfig {
  mappings: StatusMappingItem[];
  taskStatuses: TaskStatusItem[];
  seekerTypes: JobSeekerTypeItem[];
}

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
      return result;
    }
  } catch (error) {
    console.warn('[StatusMapping] Firestore 조회 실패, 로컬 캐시 조회 시도:', error);
  }

  // Local fallback
  try {
    const savedMappings = localStorage.getItem(LOCAL_STORAGE_MAPPINGS_KEY);
    const savedTaskStatuses = localStorage.getItem(LOCAL_STORAGE_TASK_STATUSES_KEY);
    const savedSeekerTypes = localStorage.getItem(LOCAL_STORAGE_SEEKER_TYPES_KEY);
    
    const fallbackResult = normalizeStatusConfig(
      savedMappings ? JSON.parse(savedMappings) : undefined,
      savedTaskStatuses ? JSON.parse(savedTaskStatuses) : undefined,
      savedSeekerTypes ? JSON.parse(savedSeekerTypes) : undefined
    );
    cachedStatusConfig = fallbackResult;
    return fallbackResult;
  } catch {
    // ignore
  }

  const defaultResult = normalizeStatusConfig(mappings, taskStatuses, seekerTypes);
  cachedStatusConfig = defaultResult;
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
  try {
    localStorage.setItem(LOCAL_STORAGE_MAPPINGS_KEY, JSON.stringify(normalized.mappings));
    localStorage.setItem(LOCAL_STORAGE_TASK_STATUSES_KEY, JSON.stringify(normalized.taskStatuses));
    localStorage.setItem(LOCAL_STORAGE_SEEKER_TYPES_KEY, JSON.stringify(normalized.seekerTypes));
  } catch {
    // ignore
  }

  // 2. Firestore 저장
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
 * 특정 업무 상태의 stageType 반환 (CONSULTATION | ACTIVE | COMPLETED)
 */
export function getStageType(
  statusKeyOrLabel: string,
  taskStatuses: TaskStatusItem[] = DEFAULT_TASK_STATUSES
): TaskStageType {
  const norm = (statusKeyOrLabel || '').trim().toLowerCase();
  const matched = taskStatuses.find(
    (ts) => ts.key.toLowerCase() === norm || ts.label.toLowerCase() === norm || ts.id.toLowerCase() === norm
  );
  if (matched?.stageType) {
    return matched.stageType;
  }
  // 기본 폴백 매핑
  if (norm === 'consultation' || norm === '상담') return 'CONSULTATION';
  if (norm === 'completion' || norm === '완료') return 'COMPLETED';
  return 'ACTIVE';
}

/**
 * 진행 중(Active) 업무인지 여부 확인 (계약, 서류준비, 접수, 보완 등)
 */
export function isTaskActive(
  statusKeyOrLabel: string,
  taskStatuses: TaskStatusItem[] = DEFAULT_TASK_STATUSES
): boolean {
  return getStageType(statusKeyOrLabel, taskStatuses) === 'ACTIVE';
}

/**
 * 완료(Completed) 업무인지 여부 확인
 */
export function isTaskCompleted(
  statusKeyOrLabel: string,
  taskStatuses: TaskStatusItem[] = DEFAULT_TASK_STATUSES
): boolean {
  return getStageType(statusKeyOrLabel, taskStatuses) === 'COMPLETED';
}

/**
 * 상담(Consultation) 업무인지 여부 확인
 */
export function isTaskConsultation(
  statusKeyOrLabel: string,
  taskStatuses: TaskStatusItem[] = DEFAULT_TASK_STATUSES
): boolean {
  return getStageType(statusKeyOrLabel, taskStatuses) === 'CONSULTATION';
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

/**
 * 업무 상태 값을 영문 Canonical Key로 정규화
 * 기존 한글 상태값 호환:
 * - 상담 → consultation
 * - 계약 → contract
 * - 서류준비 → preparation
 * - 접수 → submission
 * - 보완 → supplement
 * - 완료 → completion
 */
export function normalizeTaskStatus(
  status: string | null | undefined,
  fallback: TaskStatus = 'consultation'
): TaskStatus {
  if (!status) return fallback;
  const norm = status.trim().toLowerCase();

  switch (norm) {
    case 'consultation':
    case '상담':
    case 'ts_consultation':
      return 'consultation';

    case 'contract':
    case '계약':
    case 'ts_contract':
      return 'contract';

    case 'preparation':
    case '서류준비':
    case '서류 준비':
    case 'ts_preparation':
      return 'preparation';

    case 'submission':
    case '접수':
    case 'ts_submission':
      return 'submission';

    case 'supplement':
    case '보완':
    case 'ts_supplement':
      return 'supplement';

    case 'completion':
    case '완료':
    case 'ts_completion':
      return 'completion';

    default:
      // Canonical set check
      if (['consultation', 'contract', 'preparation', 'submission', 'supplement', 'completion'].includes(norm)) {
        return norm as TaskStatus;
      }
      return fallback;
  }
}

