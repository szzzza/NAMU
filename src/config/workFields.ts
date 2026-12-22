import {
  Globe,
  FileCheck,
  Award,
  MapPin,
  Layers,
  FileText,
  Calculator,
  UserPlus,
  Briefcase,
  Users,
  type LucideIcon,
} from 'lucide-react';

export type WorkFieldId = 'visa' | 'permit' | 'cert' | 'land' | 'etc';

export interface WorkFieldTool {
  navId: string;
  label: string;
  icon: LucideIcon;
  children?: WorkFieldTool[];
}

export interface WorkField {
  id: WorkFieldId;
  label: string; // 메뉴·선택지·카드·브레드크럼에 보일 이름(화면 표시만). 저장값은 taskType 그대로
  shortLabel?: string; // 칩·"{shortLabel || label} 업무목록" 표시용 짧은 이름
  taskType: string; // task.type 저장값과 정확히 일치해야 함
  icon: LucideIcon;
  menuPermissionId?: string;
  guideNavId?: string;
  listTabs?: ('all' | 'jobSeeker')[];
  tools: WorkFieldTool[];
  showInMenu: boolean;
}

export const WORK_FIELDS: WorkField[] = [
  {
    id: 'visa',
    label: '출입국(VISA)',
    shortLabel: '출입국',
    taskType: '출입국(VISA)',
    icon: Globe,
    menuPermissionId: 'immigration-tasks',
    guideNavId: 'guide-visa',
    listTabs: ['all', 'jobSeeker'],
    tools: [
      {
        navId: 'immigration-tasks-requirements',
        label: '요건 및 제출서류',
        icon: FileText,
      },
      {
        navId: 'immigration-tasks-points-calculator',
        label: '점수제 계산기',
        icon: Calculator,
      },
      {
        navId: 'immigration-tasks-jobs-category',
        label: '구인구직',
        icon: UserPlus,
        children: [
          {
            navId: 'immigration-tasks-jobs',
            label: '채용정보',
            icon: Briefcase,
          },
          {
            navId: 'immigration-tasks-foreigners',
            label: '구직 외국인',
            icon: Users,
          },
        ],
      },
    ],
    showInMenu: true,
  },
  {
    id: 'permit',
    label: '인·허가',
    taskType: '인허가',
    icon: FileCheck,
    guideNavId: 'guide-permit',
    tools: [],
    showInMenu: true,
  },
  {
    id: 'cert',
    label: '조달·기업인증',
    taskType: '기업인증',
    icon: Award,
    guideNavId: 'guide-corp',
    tools: [],
    showInMenu: true,
  },
  {
    id: 'land',
    label: '토지보상',
    taskType: '토지보상',
    icon: MapPin,
    guideNavId: 'guide-land',
    tools: [],
    showInMenu: false,
  },
  {
    id: 'etc',
    label: '기타',
    taskType: '기타',
    icon: Layers,
    guideNavId: 'guide-etc',
    tools: [],
    showInMenu: false,
  },
];

export const TASK_TYPES: readonly string[] = WORK_FIELDS.map((field) => field.taskType);

export const getWorkFieldById = (
  id: WorkFieldId | string | null | undefined,
): WorkField | undefined => {
  if (!id) return undefined;
  return WORK_FIELDS.find((field) => field.id === id);
};

export const getWorkFieldByTaskType = (
  taskType: string | null | undefined,
): WorkField | undefined => {
  if (!taskType) return undefined;
  return WORK_FIELDS.find((field) => field.taskType === taskType);
};

export const getWorkFieldLabel = (taskType: string | null | undefined): string => {
  if (!taskType) return '';
  return getWorkFieldByTaskType(taskType)?.label ?? taskType;
};

export const getWorkFieldShortLabel = (field: WorkField): string =>
  field.shortLabel || field.label;

export const workFieldToolsContainNav = (
  tools: WorkFieldTool[],
  navId: string,
): boolean => {
  for (const tool of tools) {
    if (tool.navId === navId) return true;
    if (tool.children && workFieldToolsContainNav(tool.children, navId)) {
      return true;
    }
  }
  return false;
};

export const getWorkFieldByToolNavId = (navId: string): WorkField | undefined => {
  if (!navId) return undefined;
  return WORK_FIELDS.find(
    (field) =>
      field.menuPermissionId === navId ||
      workFieldToolsContainNav(field.tools, navId),
  );
};

export const getWorkFieldToolTrail = (
  tools: WorkFieldTool[],
  navId: string,
): string[] => {
  for (const tool of tools) {
    if (tool.navId === navId) {
      return [tool.label];
    }
    if (tool.children) {
      const childTrail = getWorkFieldToolTrail(tool.children, navId);
      if (childTrail.length > 0) {
        return [tool.label, ...childTrail];
      }
    }
  }
  return [];
};

export const getFirstWorkFieldToolNavId = (tools: WorkFieldTool[]): string | null => {
  for (const tool of tools) {
    if (tool.children && tool.children.length > 0) {
      const nested = getFirstWorkFieldToolNavId(tool.children);
      if (nested) return nested;
    } else {
      return tool.navId;
    }
  }
  return null;
};
