import { TaskStatus } from '../types';
import {
  DEFAULT_STATUS_MAPPINGS,
  JobSeekerTypeItem,
  StatusMappingItem,
  normalizeTaskStatus,
} from './taskStatusRules';

/**
 * 업무 상태별 공통 뱃지 색상 (단일 기준 표)
 * 업무카드, 구직자 카드, 구직자 상세, 업무 연결 목록, 관리자 설정이 모두 이 표를 공유합니다.
 */
export const STATUS_COLORS: Record<TaskStatus, string> = {
  consultation:
    'bg-neutral-100 text-neutral-700 dark:bg-neutral-800 dark:text-neutral-400',
  contract:
    'bg-blue-100 text-blue-700 dark:bg-blue-900/30 dark:text-blue-400',
  preparation:
    'bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-400',
  submission:
    'bg-purple-100 text-purple-700 dark:bg-purple-900/30 dark:text-purple-400',
  supplement:
    'bg-rose-100 text-rose-700 dark:bg-rose-900/30 dark:text-rose-400',
  completion:
    'bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-400',
};

/**
 * 테두리가 있는 뱃지/드롭다운용 상태별 테두리 색상
 */
export const STATUS_BORDER_COLORS: Record<TaskStatus, string> = {
  consultation: 'border-neutral-200 dark:border-neutral-700',
  contract: 'border-blue-200 dark:border-blue-800',
  preparation: 'border-amber-200 dark:border-amber-800',
  submission: 'border-purple-200 dark:border-purple-800',
  supplement: 'border-rose-200 dark:border-rose-800',
  completion: 'border-green-200 dark:border-green-800',
};

/**
 * 설정에 연결이 없는 상태용 기본 회색
 */
export const UNMAPPED_STATUS_COLOR = STATUS_COLORS.consultation;
export const UNMAPPED_STATUS_BORDER = STATUS_BORDER_COLORS.consultation;

const KNOWN_TASK_STATUSES = new Set<TaskStatus>([
  'consultation',
  'contract',
  'preparation',
  'submission',
  'supplement',
  'completion',
]);

function resolveStrictTaskStatus(value?: string | null): TaskStatus | null {
  if (!value) return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  const norm = trimmed.toLowerCase();
  if (
    norm === 'consultation' ||
    norm === '상담' ||
    norm === 'ts_consultation'
  ) {
    return 'consultation';
  }
  const normalized = normalizeTaskStatus(trimmed, 'consultation');
  // normalizeTaskStatus falls back to 'consultation' for unknown strings,
  // so return null if the input wasn't explicitly consultation and still fell back.
  if (normalized === 'consultation') {
    return null;
  }
  return KNOWN_TASK_STATUSES.has(normalized) ? normalized : null;
}

/**
 * 업무 상태 뱃지 색상 반환 (단일 기준 표 사용)
 */
export function getTaskStatusBadgeColor(
  taskStatus: string | null | undefined,
  options?: { withBorder?: boolean }
): string {
  const resolved = resolveStrictTaskStatus(taskStatus);
  const bgText = resolved ? STATUS_COLORS[resolved] : UNMAPPED_STATUS_COLOR;
  if (!options?.withBorder) return bgText;
  const border = resolved ? STATUS_BORDER_COLORS[resolved] : UNMAPPED_STATUS_BORDER;
  return `${bgText} ${border}`;
}

/**
 * 관리자 설정(mappings)을 기준으로 구직자 상태에 연결된 업무 상태(TaskStatus)를 찾습니다.
 * - 상태 이름으로 색상을 고정하지 않고 오직 관리자 설정 매핑만 기준으로 판단합니다.
 * - 매핑이 없으면 null을 반환합니다.
 */
export function resolveMappedTaskStatusForSeeker(
  seekerStatus: string | null | undefined,
  mappings?: StatusMappingItem[] | null,
  seekerTypes?: JobSeekerTypeItem[] | null
): TaskStatus | null {
  if (!seekerStatus) return null;
  const trimmed = seekerStatus.trim();
  if (!trimmed) return null;

  // 레거시 표기 '진행 중' -> '진행' 정규화
  const normalizedName = (trimmed === '진행 중' ? '진행' : trimmed).toLowerCase();

  // mappings가 명시적으로 빈 배열([])로 전달된 경우 매핑 없음으로 처리
  const activeMappings = mappings === undefined ? DEFAULT_STATUS_MAPPINGS : mappings;
  if (!activeMappings || activeMappings.length === 0) return null;

  // jobSeekerTypeIds 매칭을 위해 seekerTypes에서 해당 이름의 id 조회
  const matchedTypeId =
    seekerTypes?.find((t) => t.name.trim().toLowerCase() === normalizedName)?.id ||
    null;

  const matchedRule = activeMappings.find((m) => {
    const byName = (m.seekerStatuses || []).some(
      (s) => s.trim().toLowerCase() === normalizedName
    );
    if (byName) return true;
    if (matchedTypeId && Array.isArray(m.jobSeekerTypeIds)) {
      return m.jobSeekerTypeIds.includes(matchedTypeId);
    }
    return false;
  });

  if (!matchedRule) return null;

  return (
    resolveStrictTaskStatus(matchedRule.taskStatus) ||
    resolveStrictTaskStatus(matchedRule.taskStatusLabel) ||
    resolveStrictTaskStatus(matchedRule.statusId)
  );
}

/**
 * 구직자 상태 뱃지 색상 반환
 * - 오직 관리자 설정(mappings)에서 연결된 업무 상태의 STATUS_COLORS를 사용합니다.
 * - 상태 항목(JobSeekerTypeItem)에 따로 저장된 color가 있어도 이 규칙이 우선합니다.
 * - 설정에 연결이 없는 상태는 회색(UNMAPPED_STATUS_COLOR)을 반환합니다.
 */
export function getJobSeekerStatusBadgeColor(
  seekerStatus: string | null | undefined,
  mappings?: StatusMappingItem[] | null,
  seekerTypes?: JobSeekerTypeItem[] | null,
  options?: { withBorder?: boolean }
): string {
  const mappedTaskStatus = resolveMappedTaskStatusForSeeker(
    seekerStatus,
    mappings,
    seekerTypes
  );
  if (!mappedTaskStatus) {
    return options?.withBorder
      ? `${UNMAPPED_STATUS_COLOR} ${UNMAPPED_STATUS_BORDER}`
      : UNMAPPED_STATUS_COLOR;
  }
  return getTaskStatusBadgeColor(mappedTaskStatus, options);
}
