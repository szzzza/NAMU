import { ChecklistItem, ImmigrationTaskDraft, TaskChecklist } from "../types";

/**
 * Determines whether a task content uses the desired/target visa code
 * instead of the current visa code for checklist lookup and fee calculation.
 */
export const isTargetVisaTaskContent = (
  taskContent: string | undefined,
): boolean => {
  if (!taskContent) return false;
  return (
    taskContent.includes("체류자격 부여") ||
    taskContent.includes("체류자격 변경") ||
    taskContent.includes("체류자격 외 활동")
  );
};

/**
 * Resolves the visa code used for matching a TaskChecklist.
 */
export const resolveChecklistVisaCode = (
  taskContent: string | undefined,
  currentVisaType: string | undefined,
  targetVisaType: string | undefined,
): string | undefined => {
  return isTargetVisaTaskContent(taskContent) ? targetVisaType : currentVisaType;
};

/**
 * Finds a matching TaskChecklist by exact (taskContent, visaCode) match,
 * falling back one level up on hyphenated visa codes (e.g., E-7-1 -> E-7).
 */
export const findChecklistWithFallback = (
  taskChecklists: TaskChecklist[],
  content: string,
  visaCode: string | undefined,
): TaskChecklist | null => {
  if (!content) return null;

  if (!visaCode) {
    return (
      taskChecklists.find((c) => c.taskContent === content && !c.visaCode) ||
      null
    );
  }

  // 1. Try exact match (e.g., A-2-2)
  const exactMatch = taskChecklists.find(
    (c) => c.taskContent === content && c.visaCode === visaCode,
  );
  if (exactMatch) return exactMatch;

  // 2. Try one level up fallback (e.g., A-2-2 -> A-2)
  const lastHyphenIndex = visaCode.lastIndexOf("-");
  if (lastHyphenIndex !== -1) {
    const parentCode = visaCode.substring(0, lastHyphenIndex);
    const parentMatch = taskChecklists.find(
      (c) => c.taskContent === content && c.visaCode === parentCode,
    );
    if (parentMatch) return parentMatch;
  }

  // If no exact match and no one-level-up match, return null (do not load)
  return null;
};

/**
 * Normalizes checklist items, preserving existing ChecklistItem objects and IDs
 * while converting legacy string entries into ChecklistItem objects.
 */
export const normalizeChecklistItems = (items: any[] | undefined): ChecklistItem[] => {
  if (!items) return [];
  return items.map((item, idx) => {
    if (typeof item === "string") {
      return {
        id: `legacy_${idx}_${Date.now()}`,
        text: item,
        isMandatory: true,
      };
    }
    return item;
  });
};

/**
 * Returns cloned ChecklistItem copies without temporary UI rendering properties
 * so draft/form states do not mutate master taskChecklists in memory.
 */
export const cloneChecklistItems = (
  items: ChecklistItem[] | undefined,
): ChecklistItem[] => {
  return normalizeChecklistItems(items).map((item) => {
    const { _group, _isCommonInGroup, ...rest } = item;
    return { ...rest };
  });
};

/**
 * Evaluates a conditional expression against active requirement group/text IDs.
 * Supports OR (`@`), AND (`&`), and exclusion (`-` prefix) using existing NAMU semantics.
 */
export const checkVisibility = (
  requiredIfGroupId: string | undefined,
  activeGroupIds: string[],
): boolean => {
  if (!requiredIfGroupId) return true;

  const orConditions = requiredIfGroupId
    .split("@")
    .map((s) => s.trim())
    .filter(Boolean);
  if (orConditions.length === 0) return true;

  return orConditions.some((condition) => {
    const andConditions = condition
      .split("&")
      .map((s) => s.trim())
      .filter(Boolean);
    return (
      andConditions.length > 0 &&
      andConditions.every((id) => {
        if (id.startsWith("-")) {
          return !activeGroupIds.includes(id.substring(1).trim());
        }
        return activeGroupIds.includes(id);
      })
    );
  });
};

/**
 * Computes all active requirement identifiers (item text, alternative groupId,
 * and `+` all-required groupId when every visible member is checked) via fixed-point iteration.
 */
export const calculateActiveGroupIds = (
  requirements: ChecklistItem[],
  checkedReqIds: string[],
): string[] => {
  let activeGroupIds = new Set<string>();
  let changed = true;
  let iterations = 0;
  const maxIterations = requirements.length + 5;

  while (changed && iterations < maxIterations) {
    changed = false;
    iterations++;
    const nextActiveGroupIds = new Set<string>();

    for (const req of requirements) {
      if (checkedReqIds.includes(req.id)) {
        if (
          checkVisibility(req.requiredIfGroupId, Array.from(activeGroupIds))
        ) {
          if (req.text?.trim()) {
            nextActiveGroupIds.add(req.text.trim());
          }
          if (req.groupId && !req.groupId.startsWith("+")) {
            nextActiveGroupIds.add(req.groupId);
          }
        }
      }
    }

    const plusGroups = new Set<string>(
      requirements
        .map((r) => r.groupId)
        .filter((g) => g && g.startsWith("+")) as string[],
    );

    for (const pg of plusGroups) {
      const itemsInGroup = requirements.filter(
        (r) =>
          r.groupId === pg &&
          checkVisibility(r.requiredIfGroupId, Array.from(activeGroupIds)),
      );
      if (
        itemsInGroup.length > 0 &&
        itemsInGroup.every((r) => checkedReqIds.includes(r.id))
      ) {
        nextActiveGroupIds.add(pg);
      }
    }

    if (nextActiveGroupIds.size !== activeGroupIds.size) {
      changed = true;
    } else {
      for (const id of nextActiveGroupIds) {
        if (!activeGroupIds.has(id)) {
          changed = true;
          break;
        }
      }
    }
    activeGroupIds = nextActiveGroupIds;
  }
  return Array.from(activeGroupIds);
};

export const getRequirementPath = (
  requiredIfGroupId: string | undefined,
): string => {
  if (!requiredIfGroupId) return "";
  const parts = requiredIfGroupId
    .split("&")
    .map((s) => s.trim())
    .filter(Boolean);
  return parts.join(" > ");
};

/**
 * Creates an in-memory one-time draft for opening the New Task Registration modal
 * from the Immigration Task Guide. Always preserves the FULL requirements and
 * requiredDocuments arrays from the matched checklist, while passing only the
 * user's selected requirement IDs (never auto-completing requiredDocuments).
 */
export const buildImmigrationTaskDraft = (params: {
  checklist: TaskChecklist;
  visaType: string;
  targetVisaType: string;
  taskContent: string;
  checkedReqIds: string[];
  draftId?: string;
}): ImmigrationTaskDraft => {
  const { checklist, visaType, targetVisaType, taskContent, checkedReqIds } =
    params;

  const fullRequirements = cloneChecklistItems(checklist.requirements);
  const fullDocuments = cloneChecklistItems(checklist.requiredDocuments);
  const validReqIds = new Set(fullRequirements.map((r) => r.id));

  const selectedRequirementIds = Array.from(
    new Set(checkedReqIds.filter((id) => validReqIds.has(id))),
  );

  return {
    draftId:
      params.draftId ||
      `imm_draft_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
    type: "출입국(VISA)",
    visaType: visaType || "",
    targetVisaType: isTargetVisaTaskContent(taskContent)
      ? targetVisaType || ""
      : "",
    taskContent: taskContent || checklist.taskContent || "",
    sourceChecklistId: checklist.id,
    requirements: fullRequirements,
    requiredDocuments: fullDocuments,
    selectedRequirementIds,
    createdAt: new Date().toISOString(),
  };
};

/**
 * Compares two visa codes ignoring case, whitespace, and hyphens.
 */
export const areVisaCodesEquivalent = (
  a: string | undefined | null,
  b: string | undefined | null,
): boolean => {
  const norm = (v: string | undefined | null) =>
    String(v ?? "")
      .trim()
      .toLowerCase()
      .replace(/[\s-]+/g, "");
  return norm(a) === norm(b);
};

export interface VisaChecklistTransitionInput {
  taskChecklists: TaskChecklist[];
  taskContent: string | undefined;
  prevVisaType: string | undefined;
  prevTargetVisaType: string | undefined;
  nextVisaType: string | undefined;
  nextTargetVisaType: string | undefined;
  currentRequirements?: ChecklistItem[];
  currentRequiredDocuments?: ChecklistItem[];
  currentProgress?: {
    requirements?: string[];
    requiredDocuments?: string[];
  };
  isExistingTask: boolean;
}

export interface VisaChecklistTransitionResult {
  prevEffectiveVisa: string | undefined;
  nextEffectiveVisa: string | undefined;
  prevChecklist: TaskChecklist | null;
  nextChecklist: TaskChecklist | null;
  isTargetVisaTask: boolean;
  isSameChecklist: boolean;
  checklistChanged: boolean;
  checkedReqCount: number;
  checkedDocCount: number;
  hasExistingChecklistData: boolean;
  needsConfirmation: boolean;
}

/**
 * Evaluates whether changing current or target visa actually alters the applicable
 * checklist and whether existing checklist/progress requires user confirmation.
 */
export const evaluateVisaChecklistTransition = (
  input: VisaChecklistTransitionInput,
): VisaChecklistTransitionResult => {
  const isTargetVisaTask = isTargetVisaTaskContent(input.taskContent);
  const prevEffectiveVisa = resolveChecklistVisaCode(
    input.taskContent,
    input.prevVisaType,
    input.prevTargetVisaType,
  );
  const nextEffectiveVisa = resolveChecklistVisaCode(
    input.taskContent,
    input.nextVisaType,
    input.nextTargetVisaType,
  );

  const prevChecklist = findChecklistWithFallback(
    input.taskChecklists,
    input.taskContent || "",
    prevEffectiveVisa,
  );
  const nextChecklist = findChecklistWithFallback(
    input.taskChecklists,
    input.taskContent || "",
    nextEffectiveVisa,
  );

  const isEffectiveVisaUnchanged = areVisaCodesEquivalent(
    prevEffectiveVisa,
    nextEffectiveVisa,
  );
  const isSameChecklist =
    isEffectiveVisaUnchanged ||
    Boolean(
      prevChecklist?.id &&
        nextChecklist?.id &&
        prevChecklist.id === nextChecklist.id,
    );
  const checklistChanged = !isSameChecklist;

  const checkedReqCount = input.currentProgress?.requirements?.length || 0;
  const checkedDocCount = input.currentProgress?.requiredDocuments?.length || 0;
  const hasExistingChecklistData =
    (input.currentRequirements?.length || 0) > 0 ||
    (input.currentRequiredDocuments?.length || 0) > 0 ||
    checkedReqCount > 0 ||
    checkedDocCount > 0;

  const needsConfirmation =
    checklistChanged && (input.isExistingTask || hasExistingChecklistData);

  return {
    prevEffectiveVisa,
    nextEffectiveVisa,
    prevChecklist,
    nextChecklist,
    isTargetVisaTask,
    isSameChecklist,
    checklistChanged,
    checkedReqCount,
    checkedDocCount,
    hasExistingChecklistData,
    needsConfirmation,
  };
};

/**
 * Returns true if a draft-origin new task already has a selected current visaType
 * and an incoming customer/job-seeker record has a different non-empty visaType.
 */
export const hasDraftCustomerVisaMismatch = (params: {
  isDraftOrigin: boolean;
  isExistingTask: boolean;
  currentVisaType: string | undefined;
  incomingVisaType: string | undefined;
}): boolean => {
  if (!params.isDraftOrigin || params.isExistingTask) return false;
  const current = (params.currentVisaType || "").trim();
  const incoming = (params.incomingVisaType || "").trim();
  if (!current || !incoming) return false;
  return !areVisaCodesEquivalent(current, incoming);
};

export interface AdditionalTaskChecklistLike {
  type?: string;
  taskContent?: string;
  targetVisaType?: string;
  requirements?: ChecklistItem[];
  requiredDocuments?: ChecklistItem[];
  checklistProgress?: {
    requirements?: string[];
    requiredDocuments?: string[];
  };
}

export interface TaskChecklistEvaluationItem {
  key: "main" | `sub:${number}`;
  label: string;
  taskContent: string;
  subTaskIndex?: number;
  transition: VisaChecklistTransitionResult;
  isBlockedUnregistered: boolean;
}

export interface VisaChangePlanInput {
  scope: "current" | "target" | "subTaskTarget";
  subTaskIndex?: number;
  taskChecklists: TaskChecklist[];
  mainTaskType?: string;
  mainTaskContent: string | undefined;
  prevVisaType: string | undefined;
  prevTargetVisaType: string | undefined;
  nextVisa: string;
  mainRequirements?: ChecklistItem[];
  mainRequiredDocuments?: ChecklistItem[];
  mainProgress?: {
    requirements?: string[];
    requiredDocuments?: string[];
  };
  additionalTasks?: AdditionalTaskChecklistLike[];
  isExistingTask: boolean;
}

export interface VisaChangePlan {
  scope: "current" | "target" | "subTaskTarget";
  subTaskIndex?: number;
  prevVisa: string;
  nextVisa: string;
  mainEvaluation: TaskChecklistEvaluationItem | null;
  subEvaluations: TaskChecklistEvaluationItem[];
  affectedItems: TaskChecklistEvaluationItem[];
  blockedItems: TaskChecklistEvaluationItem[];
  isBlocked: boolean;
  totalCheckedReqCount: number;
  totalCheckedDocCount: number;
  needsConfirmation: boolean;
}

const isImmigrationTaskType = (type: string | undefined): boolean => {
  return !type || type === "출입국(VISA)";
};

/**
 * Evaluates a visa change across the main task and all applicable additional tasks
 * as a single atomic plan, detecting unregistered checklist data-loss risks.
 */
export const evaluateVisaChangePlan = (
  input: VisaChangePlanInput,
): VisaChangePlan => {
  const nextVisa = (input.nextVisa || "").trim();
  const additionalTasks = input.additionalTasks || [];

  let prevVisa = "";
  let mainEvaluation: TaskChecklistEvaluationItem | null = null;
  const subEvaluations: TaskChecklistEvaluationItem[] = [];

  if (input.scope === "current") {
    prevVisa = (input.prevVisaType || "").trim();

    if (isImmigrationTaskType(input.mainTaskType)) {
      const mainTransition = evaluateVisaChecklistTransition({
        taskChecklists: input.taskChecklists,
        taskContent: input.mainTaskContent,
        prevVisaType: prevVisa,
        prevTargetVisaType: input.prevTargetVisaType,
        nextVisaType: nextVisa,
        nextTargetVisaType: input.prevTargetVisaType,
        currentRequirements: input.mainRequirements,
        currentRequiredDocuments: input.mainRequiredDocuments,
        currentProgress: input.mainProgress,
        isExistingTask: input.isExistingTask,
      });

      mainEvaluation = {
        key: "main",
        label: input.mainTaskContent
          ? `주 업무 (${input.mainTaskContent})`
          : "주 업무",
        taskContent: input.mainTaskContent || "",
        transition: mainTransition,
        isBlockedUnregistered:
          mainTransition.checklistChanged &&
          !mainTransition.nextChecklist &&
          mainTransition.hasExistingChecklistData,
      };
    }

    additionalTasks.forEach((subTask, idx) => {
      if (!isImmigrationTaskType(subTask.type)) return;
      const subTransition = evaluateVisaChecklistTransition({
        taskChecklists: input.taskChecklists,
        taskContent: subTask.taskContent,
        prevVisaType: prevVisa,
        prevTargetVisaType: subTask.targetVisaType,
        nextVisaType: nextVisa,
        nextTargetVisaType: subTask.targetVisaType,
        currentRequirements: subTask.requirements,
        currentRequiredDocuments: subTask.requiredDocuments,
        currentProgress: subTask.checklistProgress,
        isExistingTask: input.isExistingTask,
      });

      subEvaluations.push({
        key: `sub:${idx}`,
        label: subTask.taskContent
          ? `추가 업무 #${idx + 1} (${subTask.taskContent})`
          : `추가 업무 #${idx + 1}`,
        taskContent: subTask.taskContent || "",
        subTaskIndex: idx,
        transition: subTransition,
        isBlockedUnregistered:
          subTransition.checklistChanged &&
          !subTransition.nextChecklist &&
          subTransition.hasExistingChecklistData,
      });
    });
  } else if (input.scope === "target") {
    prevVisa = (input.prevTargetVisaType || "").trim();

    if (isImmigrationTaskType(input.mainTaskType)) {
      const mainTransition = evaluateVisaChecklistTransition({
        taskChecklists: input.taskChecklists,
        taskContent: input.mainTaskContent,
        prevVisaType: input.prevVisaType,
        prevTargetVisaType: prevVisa,
        nextVisaType: input.prevVisaType,
        nextTargetVisaType: nextVisa,
        currentRequirements: input.mainRequirements,
        currentRequiredDocuments: input.mainRequiredDocuments,
        currentProgress: input.mainProgress,
        isExistingTask: input.isExistingTask,
      });

      mainEvaluation = {
        key: "main",
        label: input.mainTaskContent
          ? `주 업무 (${input.mainTaskContent})`
          : "주 업무",
        taskContent: input.mainTaskContent || "",
        transition: mainTransition,
        isBlockedUnregistered:
          mainTransition.checklistChanged &&
          !mainTransition.nextChecklist &&
          mainTransition.hasExistingChecklistData,
      };
    }
  } else {
    const idx = input.subTaskIndex ?? -1;
    const subTask = additionalTasks[idx];
    prevVisa = (subTask?.targetVisaType || "").trim();

    if (subTask && isImmigrationTaskType(subTask.type)) {
      const subTransition = evaluateVisaChecklistTransition({
        taskChecklists: input.taskChecklists,
        taskContent: subTask.taskContent,
        prevVisaType: input.prevVisaType,
        prevTargetVisaType: prevVisa,
        nextVisaType: input.prevVisaType,
        nextTargetVisaType: nextVisa,
        currentRequirements: subTask.requirements,
        currentRequiredDocuments: subTask.requiredDocuments,
        currentProgress: subTask.checklistProgress,
        isExistingTask: input.isExistingTask,
      });

      subEvaluations.push({
        key: `sub:${idx}`,
        label: subTask.taskContent
          ? `추가 업무 #${idx + 1} (${subTask.taskContent})`
          : `추가 업무 #${idx + 1}`,
        taskContent: subTask.taskContent || "",
        subTaskIndex: idx,
        transition: subTransition,
        isBlockedUnregistered:
          subTransition.checklistChanged &&
          !subTransition.nextChecklist &&
          subTransition.hasExistingChecklistData,
      });
    }
  }

  const allEvaluations = [
    ...(mainEvaluation ? [mainEvaluation] : []),
    ...subEvaluations,
  ];
  const affectedItems = allEvaluations.filter(
    (item) => item.transition.checklistChanged,
  );
  const blockedItems = allEvaluations.filter(
    (item) => item.isBlockedUnregistered,
  );
  const isBlocked = blockedItems.length > 0;

  const totalCheckedReqCount = affectedItems.reduce(
    (sum, item) => sum + item.transition.checkedReqCount,
    0,
  );
  const totalCheckedDocCount = affectedItems.reduce(
    (sum, item) => sum + item.transition.checkedDocCount,
    0,
  );
  const needsConfirmation =
    !isBlocked &&
    affectedItems.some((item) => item.transition.needsConfirmation);

  return {
    scope: input.scope,
    subTaskIndex: input.subTaskIndex,
    prevVisa,
    nextVisa,
    mainEvaluation,
    subEvaluations,
    affectedItems,
    blockedItems,
    isBlocked,
    totalCheckedReqCount,
    totalCheckedDocCount,
    needsConfirmation,
  };
};


