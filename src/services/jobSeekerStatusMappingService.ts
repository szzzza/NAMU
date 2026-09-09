import { doc, getDoc, setDoc, serverTimestamp } from 'firebase/firestore';
import { db } from '../firebase';
import { TaskStatus } from '../types';

export interface StatusMappingItem {
  id: string;
  taskStatus: TaskStatus | string;
  taskStatusLabel: string;
  seekerStatuses: string[];
}

export interface TaskStatusItem {
  id: string;
  key: string;
  label: string;
  color: string;
  description?: string;
  isDefault?: boolean;
}

export interface JobSeekerTypeItem {
  id: string;
  name: string;
  color: string;
  description?: string;
  isDefault?: boolean;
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
  { id: 'ts_consultation', key: 'consultation', label: '상담', color: COLOR_PRESETS[0].value, description: '초기 문의 및 상담 단계', isDefault: true },
  { id: 'ts_contract', key: 'contract', label: '계약', color: COLOR_PRESETS[1].value, description: '위임계약 체결 단계', isDefault: true },
  { id: 'ts_preparation', key: 'preparation', label: '서류준비', color: COLOR_PRESETS[2].value, description: '신청에 필요한 구비서류 작성 및 준비', isDefault: true },
  { id: 'ts_submission', key: 'submission', label: '접수', color: COLOR_PRESETS[3].value, description: '출입국관서 또는 기관에 서류 공식 접수', isDefault: true },
  { id: 'ts_supplement', key: 'supplement', label: '보완', color: COLOR_PRESETS[4].value, description: '보완 요구사항 대응 및 서류 추가 제출', isDefault: true },
  { id: 'ts_completion', key: 'completion', label: '완료', color: COLOR_PRESETS[5].value, description: '업무 승인 및 최종 처리 종결', isDefault: true },
];

export const DEFAULT_SEEKER_TYPES: JobSeekerTypeItem[] = [
  { id: 'st_reg', name: '등록', color: COLOR_PRESETS[0].value, description: '신규 구직자 등록', isDefault: true },
  { id: 'st_prog', name: '진행', color: COLOR_PRESETS[1].value, description: '구직 알선 및 취업 진행 중', isDefault: true },
  { id: 'st_interview', name: '면접', color: COLOR_PRESETS[3].value, description: '고용업체와 면접 일정 진행', isDefault: true },
  { id: 'st_doc', name: '서류', color: COLOR_PRESETS[2].value, description: '비자 및 고용 관련 서류 준비/제출', isDefault: true },
  { id: 'st_done_internal', name: '완료(자사)', color: COLOR_PRESETS[5].value, description: '자사를 통한 매칭 및 채용 완료', isDefault: true },
  { id: 'st_done_external', name: '완료(타사)', color: COLOR_PRESETS[6].value, description: '타사를 통한 채용 또는 개인 취업 완료', isDefault: true },
  { id: 'st_hold', name: '보류', color: COLOR_PRESETS[9].value, description: '구직 일시 보류 또는 대기', isDefault: true },
];

export const DEFAULT_STATUS_MAPPINGS: StatusMappingItem[] = [
  {
    id: 'mapping_consultation',
    taskStatus: 'consultation',
    taskStatusLabel: '상담',
    seekerStatuses: ['등록'],
  },
  {
    id: 'mapping_contract',
    taskStatus: 'contract',
    taskStatusLabel: '계약',
    seekerStatuses: ['진행', '면접'],
  },
  {
    id: 'mapping_preparation',
    taskStatus: 'preparation',
    taskStatusLabel: '서류준비',
    seekerStatuses: ['서류'],
  },
  {
    id: 'mapping_submission',
    taskStatus: 'submission',
    taskStatusLabel: '접수',
    seekerStatuses: ['서류'],
  },
  {
    id: 'mapping_supplement',
    taskStatus: 'supplement',
    taskStatusLabel: '보완',
    seekerStatuses: ['서류'],
  },
  {
    id: 'mapping_completion',
    taskStatus: 'completion',
    taskStatusLabel: '완료',
    seekerStatuses: ['완료(자사)', '완료(타사)', '보류'],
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
 * Firestore 및 localStorage에서 전체 매칭 및 상태/유형 설정 불러오기
 */
export async function getFullStatusConfig(): Promise<FullStatusConfig> {
  let mappings = DEFAULT_STATUS_MAPPINGS;
  let taskStatuses = DEFAULT_TASK_STATUSES;
  let seekerTypes = DEFAULT_SEEKER_TYPES;

  try {
    const docRef = doc(db, 'admin_settings', 'job_seeker_status_mapping');
    const snap = await getDoc(docRef);

    if (snap.exists()) {
      const data = snap.data();
      if (Array.isArray(data?.items) && data.items.length > 0) {
        mappings = data.items;
      }
      if (Array.isArray(data?.taskStatuses) && data.taskStatuses.length > 0) {
        taskStatuses = data.taskStatuses;
      }
      if (Array.isArray(data?.seekerTypes) && data.seekerTypes.length > 0) {
        seekerTypes = data.seekerTypes;
      }

      // localStorage 캐시 업데이트
      try {
        localStorage.setItem(LOCAL_STORAGE_MAPPINGS_KEY, JSON.stringify(mappings));
        localStorage.setItem(LOCAL_STORAGE_TASK_STATUSES_KEY, JSON.stringify(taskStatuses));
        localStorage.setItem(LOCAL_STORAGE_SEEKER_TYPES_KEY, JSON.stringify(seekerTypes));
      } catch {
        // ignore
      }

      return { mappings, taskStatuses, seekerTypes };
    }
  } catch (error) {
    console.warn('[StatusMapping] Firestore 조회 실패, 로컬 캐시 조회 시도:', error);
  }

  // Local fallback
  try {
    const savedMappings = localStorage.getItem(LOCAL_STORAGE_MAPPINGS_KEY);
    if (savedMappings) {
      const parsed = JSON.parse(savedMappings);
      if (Array.isArray(parsed) && parsed.length > 0) mappings = parsed;
    }
    const savedTaskStatuses = localStorage.getItem(LOCAL_STORAGE_TASK_STATUSES_KEY);
    if (savedTaskStatuses) {
      const parsed = JSON.parse(savedTaskStatuses);
      if (Array.isArray(parsed) && parsed.length > 0) taskStatuses = parsed;
    }
    const savedSeekerTypes = localStorage.getItem(LOCAL_STORAGE_SEEKER_TYPES_KEY);
    if (savedSeekerTypes) {
      const parsed = JSON.parse(savedSeekerTypes);
      if (Array.isArray(parsed) && parsed.length > 0) seekerTypes = parsed;
    }
  } catch {
    // ignore
  }

  return { mappings, taskStatuses, seekerTypes };
}

/**
 * 하위 호환용 매칭 목록 조회 함수
 */
export async function getJobSeekerStatusMappings(): Promise<StatusMappingItem[]> {
  const config = await getFullStatusConfig();
  return config.mappings;
}

/**
 * 구직외국인 유형 목록 조회 함수
 */
export async function getJobSeekerTypes(): Promise<JobSeekerTypeItem[]> {
  const config = await getFullStatusConfig();
  return config.seekerTypes;
}

/**
 * 전체 매칭 및 상태/유형 설정 저장하기
 */
export async function saveFullStatusConfig(config: FullStatusConfig): Promise<void> {
  // 1. localStorage 캐시
  try {
    localStorage.setItem(LOCAL_STORAGE_MAPPINGS_KEY, JSON.stringify(config.mappings));
    localStorage.setItem(LOCAL_STORAGE_TASK_STATUSES_KEY, JSON.stringify(config.taskStatuses));
    localStorage.setItem(LOCAL_STORAGE_SEEKER_TYPES_KEY, JSON.stringify(config.seekerTypes));
  } catch {
    // ignore
  }

  // 2. Firestore 저장
  const docRef = doc(db, 'admin_settings', 'job_seeker_status_mapping');
  await setDoc(
    docRef,
    {
      items: config.mappings,
      taskStatuses: config.taskStatuses,
      seekerTypes: config.seekerTypes,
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
 * 특정 업무 상태에 매칭되는 기본 구직자 상태 반환 (첫 번째 매칭 상태)
 */
export function getMatchedSeekerStatus(
  taskStatusOrLabel: string,
  mappings: StatusMappingItem[] = DEFAULT_STATUS_MAPPINGS
): string | null {
  const norm = (taskStatusOrLabel || '').trim();
  const matched = mappings.find(
    (m) =>
      m.taskStatus.toLowerCase() === norm.toLowerCase() ||
      m.taskStatusLabel === norm
  );

  if (matched && matched.seekerStatuses && matched.seekerStatuses.length > 0) {
    return matched.seekerStatuses[0];
  }

  return null;
}
