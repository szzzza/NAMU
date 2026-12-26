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

export interface FullStatusConfig {
  mappings: StatusMappingItem[];
  taskStatuses: TaskStatusItem[];
  seekerTypes: JobSeekerTypeItem[];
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
 * 업무 상태 값을 영문 Canonical Key로 정규화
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
      if (['consultation', 'contract', 'preparation', 'submission', 'supplement', 'completion'].includes(norm)) {
        return norm as TaskStatus;
      }
      return fallback;
  }
}
