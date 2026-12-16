import { TaskChecklist, VisaType } from "../types";

export const normalizeVisaCode = (code: string | undefined | null): string => {
  return String(code ?? "").trim();
};

export const normalizeVisaCodeKey = (
  code: string | undefined | null,
): string => {
  return normalizeVisaCode(code).toUpperCase();
};

/**
 * Parses newline-separated (or array) blocked task content names into a clean,
 * deduplicated array preserving input order.
 */
export const parseBlockedTaskContents = (
  raw: string | string[] | undefined | null,
): string[] => {
  if (!raw) return [];
  const list = Array.isArray(raw) ? raw : String(raw).split(/\r?\n/);
  const seen = new Set<string>();
  const result: string[] = [];
  for (const item of list) {
    const trimmed = String(item ?? "").trim();
    if (!trimmed || seen.has(trimmed)) continue;
    seen.add(trimmed);
    result.push(trimmed);
  }
  return result;
};

/**
 * Formats blocked task contents as a newline-separated string for Excel export.
 */
export const formatBlockedTaskContents = (
  items: string[] | undefined | null,
): string => {
  return parseBlockedTaskContents(items).join("\n");
};

export const isTaskFallbackBlockedForVisa = (
  visa: Pick<VisaType, "checklistFallbackBlockedTaskContents"> | undefined | null,
  taskContent: string | undefined | null,
): boolean => {
  const target = String(taskContent ?? "").trim();
  if (!target || !visa?.checklistFallbackBlockedTaskContents?.length) {
    return false;
  }
  return visa.checklistFallbackBlockedTaskContents.some(
    (entry) => String(entry ?? "").trim() === target,
  );
};

export interface ParentValidationResult {
  valid: boolean;
  reason?: "self_reference" | "cycle" | "missing_parent";
  message?: string;
  cyclePath?: string[];
}

/**
 * Validates that assigning `parentCode` to `code` does not cause self-reference,
 * missing-parent reference, or a circular hierarchy chain.
 */
export const validateVisaParentRelation = (params: {
  code: string;
  parentCode?: string;
  visaTypes: Array<Pick<VisaType, "id" | "code" | "parentCode">>;
  editingVisaId?: string;
  additionalParentMap?: Map<string, string>; // normalized code -> normalized parentCode
}): ParentValidationResult => {
  const code = normalizeVisaCode(params.code);
  const codeKey = normalizeVisaCodeKey(code);
  const parentCode = normalizeVisaCode(params.parentCode);
  const parentKey = normalizeVisaCodeKey(parentCode);

  if (!parentKey) {
    return { valid: true };
  }

  if (codeKey && codeKey === parentKey) {
    return {
      valid: false,
      reason: "self_reference",
      message: `자기 자신(${code})을 상위 체류자격으로 설정할 수 없습니다.`,
      cyclePath: [code, parentCode],
    };
  }

  // Build effective parent map combining existing DB records and any batch overrides
  const effectiveParentMap = new Map<string, string>();
  const displayCodeMap = new Map<string, string>();

  for (const v of params.visaTypes) {
    if (params.editingVisaId && v.id === params.editingVisaId) continue;
    const k = normalizeVisaCodeKey(v.code);
    if (!k) continue;
    displayCodeMap.set(k, normalizeVisaCode(v.code));
    effectiveParentMap.set(k, normalizeVisaCodeKey(v.parentCode));
  }

  if (params.additionalParentMap) {
    params.additionalParentMap.forEach((pKey, k) => {
      effectiveParentMap.set(k, pKey);
      if (!displayCodeMap.has(k)) {
        displayCodeMap.set(k, k);
      }
    });
  }

  if (codeKey) {
    displayCodeMap.set(codeKey, code);
    effectiveParentMap.set(codeKey, parentKey);
  }

  if (!effectiveParentMap.has(parentKey)) {
    return {
      valid: false,
      reason: "missing_parent",
      message: `상위 체류자격 '${parentCode}'이(가) 등록되어 있지 않습니다.`,
    };
  }

  // Walk upward from parentKey checking for cycles
  const visited = new Set<string>();
  const path: string[] = [];
  if (codeKey) {
    visited.add(codeKey);
    path.push(code);
  }

  let cursor = parentKey;
  while (cursor) {
    const cursorDisplay = displayCodeMap.get(cursor) || cursor;
    path.push(cursorDisplay);
    if (visited.has(cursor)) {
      return {
        valid: false,
        reason: "cycle",
        message: `상위 체류자격 순환 참조가 감지되었습니다 (${path.join(" → ")}).`,
        cyclePath: path,
      };
    }
    visited.add(cursor);
    cursor = effectiveParentMap.get(cursor) || "";
  }

  return { valid: true };
};

/**
 * Detects task contents that are simultaneously marked as fallback-excluded
 * on a visa type AND have an individual checklist registered directly for that visa.
 */
export const detectBlockedChecklistConflicts = (params: {
  visaCode: string;
  blockedTaskContents?: string[];
  taskChecklists: Array<Pick<TaskChecklist, "id" | "visaCode" | "taskContent">>;
}): string[] => {
  const codeKey = normalizeVisaCodeKey(params.visaCode);
  const blocked = parseBlockedTaskContents(params.blockedTaskContents);
  if (!codeKey || blocked.length === 0) return [];

  const individualTaskSet = new Set(
    params.taskChecklists
      .filter((c) => normalizeVisaCodeKey(c.visaCode) === codeKey)
      .map((c) => String(c.taskContent ?? "").trim())
      .filter(Boolean),
  );

  return blocked.filter((taskContent) => individualTaskSet.has(taskContent));
};
