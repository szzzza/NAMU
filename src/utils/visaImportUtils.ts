import { TaskChecklist, VisaType } from "../types";
import {
  detectBlockedChecklistConflicts,
  formatBlockedTaskContents,
  normalizeVisaCode,
  normalizeVisaCodeKey,
  parseBlockedTaskContents,
  validateVisaParentRelation,
} from "./visaHierarchyUtils";

export type VisaImportMode = "safe_merge" | "add_only";

export interface VisaColumnMapping {
  code: string;
  category: string;
  stayType: string;
  name: string;
  stayPeriod: string;
  description: string;
  parentCode: string;
  checklistFallbackBlockedTaskContents: string;
  activityScope: string;
  applicablePersons: string;
}

export const VISA_EXCEL_COLUMN_DEFS: Array<{
  key: keyof VisaColumnMapping;
  label: string;
  required: boolean;
  aliases: string[];
}> = [
  {
    key: "code",
    label: "신약호",
    required: true,
    aliases: ["신약호", "약호", "체류자격코드", "비자코드", "code", "visaCode"],
  },
  {
    key: "category",
    label: "분류",
    required: false,
    aliases: ["분류", "category"],
  },
  {
    key: "stayType",
    label: "유형",
    required: false,
    aliases: ["유형", "체류유형", "체류 유형", "stayType"],
  },
  {
    key: "name",
    label: "체류자격명",
    required: false,
    aliases: ["체류자격명", "자격명", "name"],
  },
  {
    key: "stayPeriod",
    label: "1회에 부여할 수 있는 체류기간 상한",
    required: false,
    aliases: [
      "1회에 부여할 수 있는 체류기간 상한",
      "체류기간 상한",
      "체류기간상한",
      "stayPeriod",
    ],
  },
  {
    key: "description",
    label: "설명",
    required: false,
    aliases: ["설명", "체류자격 설명", "체류자격설명", "description"],
  },
  {
    key: "parentCode",
    label: "상위약호",
    required: false,
    aliases: [
      "상위약호",
      "상위 약호",
      "상위체류자격",
      "상위 체류자격",
      "parentCode",
    ],
  },
  {
    key: "checklistFallbackBlockedTaskContents",
    label: "상위 체크리스트 적용 제외 업무",
    required: false,
    aliases: [
      "상위 체크리스트 적용 제외 업무",
      "상위체크리스트적용제외업무",
      "상위적용제외업무",
      "제외업무",
      "checklistFallbackBlockedTaskContents",
    ],
  },
  {
    key: "activityScope",
    label: "활동범위",
    required: false,
    aliases: ["활동범위", "활동 범위", "activityScope"],
  },
  {
    key: "applicablePersons",
    label: "해당자",
    required: false,
    aliases: ["해당자", "적용대상", "applicablePersons"],
  },
];

export const getAutoVisaColumnMapping = (
  headers: string[],
): VisaColumnMapping => {
  const normalizedHeaders = headers.map((h) => ({
    original: h,
    normalized: h.trim().toLowerCase().replace(/\s+/g, ""),
  }));

  const findHeader = (aliases: string[]): string => {
    for (const alias of aliases) {
      const target = alias.trim().toLowerCase().replace(/\s+/g, "");
      const exact = normalizedHeaders.find((h) => h.normalized === target);
      if (exact) return exact.original;
    }
    return "";
  };

  return {
    code: findHeader(VISA_EXCEL_COLUMN_DEFS[0].aliases),
    category: findHeader(VISA_EXCEL_COLUMN_DEFS[1].aliases),
    stayType: findHeader(VISA_EXCEL_COLUMN_DEFS[2].aliases),
    name: findHeader(VISA_EXCEL_COLUMN_DEFS[3].aliases),
    stayPeriod: findHeader(VISA_EXCEL_COLUMN_DEFS[4].aliases),
    description: findHeader(VISA_EXCEL_COLUMN_DEFS[5].aliases),
    parentCode: findHeader(VISA_EXCEL_COLUMN_DEFS[6].aliases),
    checklistFallbackBlockedTaskContents: findHeader(
      VISA_EXCEL_COLUMN_DEFS[7].aliases,
    ),
    activityScope: findHeader(VISA_EXCEL_COLUMN_DEFS[8].aliases),
    applicablePersons: findHeader(VISA_EXCEL_COLUMN_DEFS[9].aliases),
  };
};

export const formatVisaTypesForExcelExport = (
  visaTypes: VisaType[],
): Array<Record<string, string>> => {
  return visaTypes.map((v) => ({
    신약호: v.code || "",
    분류: v.category || "",
    유형: v.stayType === "short" ? "단기" : "장기",
    체류자격명: v.name || "",
    "1회에 부여할 수 있는 체류기간 상한": v.stayPeriod || "",
    설명: v.description || "",
    상위약호: v.parentCode || "",
    "상위 체크리스트 적용 제외 업무": formatBlockedTaskContents(
      v.checklistFallbackBlockedTaskContents,
    ),
    활동범위: v.activityScope || "",
    해당자: v.applicablePersons || "",
  }));
};

const EXPLICIT_NONE_TOKENS = new Set(["없음", "-", "none", "null", "n/a", "x"]);

/**
 * Parses a parentCode cell when the parentCode column IS present/mapped.
 * Explicit empty or "없음"/"-" returns "" (explicitly cleared), distinct from
 * omitted column (undefined).
 */
export const parseExplicitParentCodeCell = (rawValue: unknown): string => {
  const trimmed = String(rawValue ?? "").trim();
  if (!trimmed) return "";
  if (EXPLICIT_NONE_TOKENS.has(trimmed.toLowerCase())) return "";
  return trimmed;
};

const parseStayTypeCell = (
  rawValue: unknown,
  fallback: "long" | "short",
): "long" | "short" => {
  const s = String(rawValue ?? "")
    .trim()
    .toLowerCase();
  if (!s) return fallback;
  if (s.includes("단기") || s.includes("short")) return "short";
  if (s.includes("장기") || s.includes("long")) return "long";
  return fallback;
};

export interface VisaFieldDiff {
  field: string;
  label: string;
  before: string;
  after: string;
}

export type VisaImportRowStatus =
  | "new"
  | "update"
  | "unchanged"
  | "duplicate_code"
  | "invalid_parent"
  | "error";

export interface VisaImportPreviewRow {
  rowNumber: number;
  code: string;
  name: string;
  parentCodeDisplay: string;
  status: VisaImportRowStatus;
  existingDocId?: string;
  changes: VisaFieldDiff[];
  messages: string[];
  warnings: string[];
  /** Payload ready to persist to Firestore (only present for "new" or "update") */
  writePayload?: Partial<VisaType>;
}

export interface VisaImportPreviewResult {
  mode: VisaImportMode;
  rows: VisaImportPreviewRow[];
  summary: {
    totalRows: number;
    newCount: number;
    updateCount: number;
    unchangedCount: number;
    keptExistingCount: number;
    duplicateCount: number;
    invalidParentCount: number;
    errorCount: number;
    warningCount: number;
  };
  keptExistingCodes: string[];
  hasBlockingIssues: boolean;
  hasWarnings: boolean;
}

const normalizeStringValue = (v: string | undefined | null): string =>
  String(v ?? "").trim();

const areStringArraysEqual = (
  a: string[] | undefined,
  b: string[] | undefined,
): boolean => {
  const normA = parseBlockedTaskContents(a);
  const normB = parseBlockedTaskContents(b);
  if (normA.length !== normB.length) return false;
  return normA.every((item, idx) => item === normB[idx]);
};

/**
 * Builds a deterministic, read-only preview & safe write plan for VisaType Excel imports.
 * - Preserves existing Firestore document IDs on updates
 * - Preserves existing fields whose columns are not present/mapped in legacy Excel files
 * - Distinguishes explicit "없음"/empty parentCode (when column exists) from omitted column
 * - Detects duplicate codes (in file or existing DB), self-reference, missing parent, and cycles
 * - Detects conflicts between fallback-blocked tasks and existing individual checklists
 */
export const buildVisaImportPreview = (params: {
  rawRows: Array<Record<string, any>>;
  columnMapping: VisaColumnMapping;
  mode: VisaImportMode;
  existingVisaTypes: VisaType[];
  taskChecklists?: TaskChecklist[];
}): VisaImportPreviewResult => {
  const { rawRows, columnMapping, mode, existingVisaTypes } = params;
  const taskChecklists = params.taskChecklists || [];

  // Map existing DB records by normalized code key (detect existing DB duplicates too)
  const existingByCode = new Map<string, VisaType[]>();
  for (const v of existingVisaTypes) {
    const key = normalizeVisaCodeKey(v.code);
    if (!key) continue;
    const list = existingByCode.get(key) || [];
    list.push(v);
    existingByCode.set(key, list);
  }

  // Count occurrences of each code inside the uploaded file
  const fileCodeRows = new Map<string, number[]>();
  rawRows.forEach((raw, idx) => {
    const code = columnMapping.code
      ? normalizeVisaCode(raw[columnMapping.code])
      : "";
    const key = normalizeVisaCodeKey(code);
    if (!key) return;
    const list = fileCodeRows.get(key) || [];
    list.push(idx + 2);
    fileCodeRows.set(key, list);
  });

  // First pass: construct prospective parent graph for cycle & existence validation
  const prospectiveParentMap = new Map<string, string>();
  for (const v of existingVisaTypes) {
    const k = normalizeVisaCodeKey(v.code);
    if (k) {
      prospectiveParentMap.set(k, normalizeVisaCodeKey(v.parentCode));
    }
  }

  rawRows.forEach((raw) => {
    const code = columnMapping.code
      ? normalizeVisaCode(raw[columnMapping.code])
      : "";
    const key = normalizeVisaCodeKey(code);
    if (!key) return;
    if ((fileCodeRows.get(key)?.length || 0) > 1) return;

    const existingList = existingByCode.get(key) || [];
    if (existingList.length > 1) return;
    const existing = existingList[0];

    if (mode === "add_only" && existing) {
      // Existing record will not be changed in add_only mode
      return;
    }

    if (columnMapping.parentCode) {
      const parsedParent = parseExplicitParentCodeCell(
        raw[columnMapping.parentCode],
      );
      prospectiveParentMap.set(key, normalizeVisaCodeKey(parsedParent));
    } else if (!existing) {
      prospectiveParentMap.set(key, "");
    }
  });

  const matchedExistingKeys = new Set<string>();
  const previewRows: VisaImportPreviewRow[] = [];

  rawRows.forEach((raw, idx) => {
    const rowNumber = idx + 2;
    const code = columnMapping.code
      ? normalizeVisaCode(raw[columnMapping.code])
      : "";
    const codeKey = normalizeVisaCodeKey(code);

    const messages: string[] = [];
    const warnings: string[] = [];

    if (!code) {
      previewRows.push({
        rowNumber,
        code: "",
        name: columnMapping.name
          ? normalizeStringValue(raw[columnMapping.name])
          : "",
        parentCodeDisplay: "",
        status: "error",
        changes: [],
        messages: ["신약호가 비어 있습니다."],
        warnings: [],
      });
      return;
    }

    const existingMatches = existingByCode.get(codeKey) || [];
    const fileOccurrences = fileCodeRows.get(codeKey) || [];

    if (fileOccurrences.length > 1) {
      previewRows.push({
        rowNumber,
        code,
        name: columnMapping.name
          ? normalizeStringValue(raw[columnMapping.name])
          : "",
        parentCodeDisplay: columnMapping.parentCode
          ? parseExplicitParentCodeCell(raw[columnMapping.parentCode])
          : "",
        status: "duplicate_code",
        changes: [],
        messages: [
          `엑셀 파일 내 중복 신약호입니다 (중복 행: ${fileOccurrences.join(", ")}). 자동 덮어쓰기를 차단했습니다.`,
        ],
        warnings: [],
      });
      return;
    }

    if (existingMatches.length > 1) {
      matchedExistingKeys.add(codeKey);
      previewRows.push({
        rowNumber,
        code,
        name: columnMapping.name
          ? normalizeStringValue(raw[columnMapping.name])
          : existingMatches[0].name || "",
        parentCodeDisplay: columnMapping.parentCode
          ? parseExplicitParentCodeCell(raw[columnMapping.parentCode])
          : existingMatches[0].parentCode || "",
        status: "duplicate_code",
        changes: [],
        messages: [
          `기존 DB에 동일 신약호('${code}') 문서가 ${existingMatches.length}건 존재하여 자동 병합을 차단했습니다. 관리자 설정에서 중복 문서를 먼저 정리해주세요.`,
        ],
        warnings: [],
      });
      return;
    }

    const existing = existingMatches[0];
    if (existing) {
      matchedExistingKeys.add(codeKey);
    }

    // Parse mapped fields only
    const hasCategory = Boolean(columnMapping.category);
    const hasStayType = Boolean(columnMapping.stayType);
    const hasName = Boolean(columnMapping.name);
    const hasStayPeriod = Boolean(columnMapping.stayPeriod);
    const hasDescription = Boolean(columnMapping.description);
    const hasParentCode = Boolean(columnMapping.parentCode);
    const hasBlockedTasks = Boolean(
      columnMapping.checklistFallbackBlockedTaskContents,
    );
    const hasActivityScope = Boolean(columnMapping.activityScope);
    const hasApplicablePersons = Boolean(columnMapping.applicablePersons);

    const parsedCategory = hasCategory
      ? normalizeStringValue(raw[columnMapping.category])
      : undefined;
    const parsedStayType = hasStayType
      ? parseStayTypeCell(
          raw[columnMapping.stayType],
          existing?.stayType || "long",
        )
      : undefined;
    const parsedName = hasName
      ? normalizeStringValue(raw[columnMapping.name])
      : undefined;
    const parsedStayPeriod = hasStayPeriod
      ? normalizeStringValue(raw[columnMapping.stayPeriod])
      : undefined;
    const parsedDescription = hasDescription
      ? normalizeStringValue(raw[columnMapping.description])
      : undefined;
    const parsedParentCode = hasParentCode
      ? parseExplicitParentCodeCell(raw[columnMapping.parentCode])
      : undefined;
    const parsedBlockedTasks = hasBlockedTasks
      ? parseBlockedTaskContents(
          raw[columnMapping.checklistFallbackBlockedTaskContents],
        )
      : undefined;
    const parsedActivityScope = hasActivityScope
      ? normalizeStringValue(raw[columnMapping.activityScope])
      : undefined;
    const parsedApplicablePersons = hasApplicablePersons
      ? normalizeStringValue(raw[columnMapping.applicablePersons])
      : undefined;

    const effectiveParentCode = hasParentCode
      ? parsedParentCode
      : existing?.parentCode;
    const effectiveBlockedTasks = hasBlockedTasks
      ? parsedBlockedTasks
      : existing?.checklistFallbackBlockedTaskContents;
    const displayName = parsedName ?? existing?.name ?? "";

    // In add_only mode, existing records are skipped untouched
    if (existing && mode === "add_only") {
      previewRows.push({
        rowNumber,
        code,
        name: existing.name || displayName,
        parentCodeDisplay: existing.parentCode || "",
        status: "unchanged",
        existingDocId: existing.id,
        changes: [],
        messages: ["기존 신약호 유지 (신규 추가만 모드)"],
        warnings: [],
      });
      return;
    }

    // Validate parent relation (self-ref, missing parent, cycle)
    if (hasParentCode && parsedParentCode) {
      const parentCheck = validateVisaParentRelation({
        code,
        parentCode: parsedParentCode,
        visaTypes: existingVisaTypes,
        editingVisaId: existing?.id,
        additionalParentMap: prospectiveParentMap,
      });
      if (!parentCheck.valid) {
        previewRows.push({
          rowNumber,
          code,
          name: displayName,
          parentCodeDisplay: parsedParentCode,
          status: "invalid_parent",
          existingDocId: existing?.id,
          changes: [],
          messages: [parentCheck.message || "잘못된 상위 체류자격 설정입니다."],
          warnings: [],
        });
        return;
      }
    }

    // Detect conflict between fallback-blocked tasks and existing individual checklists
    const conflicts = detectBlockedChecklistConflicts({
      visaCode: code,
      blockedTaskContents: effectiveBlockedTasks,
      taskChecklists,
    });
    if (conflicts.length > 0) {
      warnings.push(
        `상위 체크리스트 적용 제외 업무와 개별 체크리스트 충돌: ${conflicts.join(", ")} (개별 체크리스트가 우선 적용됩니다)`,
      );
    }

    if (!existing) {
      // New record
      const payload: Partial<VisaType> = {
        code,
        category: parsedCategory ?? "",
        stayType: parsedStayType ?? "long",
        name: parsedName ?? "",
        stayPeriod: parsedStayPeriod ?? "",
        description: parsedDescription ?? "",
      };
      if (hasParentCode) {
        payload.parentCode = parsedParentCode;
      }
      if (hasBlockedTasks) {
        payload.checklistFallbackBlockedTaskContents = parsedBlockedTasks;
      }
      if (hasActivityScope) {
        payload.activityScope = parsedActivityScope;
      }
      if (hasApplicablePersons) {
        payload.applicablePersons = parsedApplicablePersons;
      }

      previewRows.push({
        rowNumber,
        code,
        name: payload.name || "",
        parentCodeDisplay: hasParentCode ? parsedParentCode || "없음(명시)" : "미설정",
        status: "new",
        changes: [],
        messages: ["신규 체류자격 등록"],
        warnings,
        writePayload: payload,
      });
      return;
    }

    // Safe merge against existing record: compare ONLY mapped columns to preserve omitted fields
    const changes: VisaFieldDiff[] = [];
    const updatePayload: Partial<VisaType> = {};

    const checkStringField = (
      field: keyof VisaType,
      label: string,
      isMapped: boolean,
      nextVal: string | undefined,
    ) => {
      if (!isMapped || nextVal === undefined) return;
      const prevVal = normalizeStringValue((existing as any)[field]);
      if (prevVal !== nextVal) {
        changes.push({
          field: String(field),
          label,
          before: prevVal || "(비어 있음)",
          after: nextVal || "(비어 있음)",
        });
        (updatePayload as any)[field] = nextVal;
      }
    };

    if (existing.code !== code) {
      changes.push({
        field: "code",
        label: "신약호",
        before: existing.code || "",
        after: code,
      });
      updatePayload.code = code;
    }

    checkStringField("category", "분류", hasCategory, parsedCategory);
    if (hasStayType && parsedStayType !== undefined) {
      const prevStay = existing.stayType || "long";
      if (prevStay !== parsedStayType) {
        changes.push({
          field: "stayType",
          label: "유형",
          before: prevStay === "short" ? "단기" : "장기",
          after: parsedStayType === "short" ? "단기" : "장기",
        });
        updatePayload.stayType = parsedStayType;
      }
    }
    checkStringField("name", "체류자격명", hasName, parsedName);
    checkStringField("stayPeriod", "체류기간 상한", hasStayPeriod, parsedStayPeriod);
    checkStringField("description", "설명", hasDescription, parsedDescription);
    checkStringField("activityScope", "활동범위", hasActivityScope, parsedActivityScope);
    checkStringField("applicablePersons", "해당자", hasApplicablePersons, parsedApplicablePersons);

    // Explicit parentCode handling: distinguish absent column vs explicit empty/"없음"
    if (hasParentCode && parsedParentCode !== undefined) {
      const prevParent = existing.parentCode;
      const prevNormalized = prevParent === undefined ? undefined : normalizeVisaCode(prevParent);
      if (prevNormalized !== parsedParentCode) {
        const beforeLabel =
          prevNormalized === undefined
            ? "(미설정)"
            : prevNormalized === ""
              ? "(없음)"
              : prevNormalized;
        const afterLabel = parsedParentCode === "" ? "(없음 - 명시)" : parsedParentCode;
        changes.push({
          field: "parentCode",
          label: "상위약호",
          before: beforeLabel,
          after: afterLabel,
        });
        updatePayload.parentCode = parsedParentCode;
        if (prevNormalized && parsedParentCode === "") {
          warnings.push(
            `기존 상위약호('${prevNormalized}')가 명시적으로 없음으로 변경됩니다.`,
          );
        }
      }
    }

    if (hasBlockedTasks && parsedBlockedTasks !== undefined) {
      if (
        !areStringArraysEqual(
          existing.checklistFallbackBlockedTaskContents,
          parsedBlockedTasks,
        )
      ) {
        changes.push({
          field: "checklistFallbackBlockedTaskContents",
          label: "상위 적용 제외 업무",
          before:
            formatBlockedTaskContents(
              existing.checklistFallbackBlockedTaskContents,
            ) || "(없음)",
          after: formatBlockedTaskContents(parsedBlockedTasks) || "(없음)",
        });
        updatePayload.checklistFallbackBlockedTaskContents = parsedBlockedTasks;
      }
    }

    if (changes.length === 0) {
      previewRows.push({
        rowNumber,
        code,
        name: existing.name || "",
        parentCodeDisplay:
          effectiveParentCode === undefined
            ? "미설정"
            : effectiveParentCode === ""
              ? "없음"
              : effectiveParentCode,
        status: "unchanged",
        existingDocId: existing.id,
        changes: [],
        messages: ["변경 사항 없음 (저장 생략)"],
        warnings,
      });
      return;
    }

    previewRows.push({
      rowNumber,
      code,
      name: parsedName ?? existing.name ?? "",
      parentCodeDisplay:
        effectiveParentCode === undefined
          ? "미설정"
          : effectiveParentCode === ""
            ? "없음(명시)"
            : effectiveParentCode,
      status: "update",
      existingDocId: existing.id,
      changes,
      messages: [`${changes.length}개 항목 수정 (기존 문서 ID 유지)`],
      warnings,
      writePayload: updatePayload,
    });
  });

  // Compute kept existing records (in DB, not in Excel)
  const keptExistingCodes = existingVisaTypes
    .filter((v) => !matchedExistingKeys.has(normalizeVisaCodeKey(v.code)))
    .map((v) => v.code);

  const summary = {
    totalRows: previewRows.length,
    newCount: previewRows.filter((r) => r.status === "new").length,
    updateCount: previewRows.filter((r) => r.status === "update").length,
    unchangedCount: previewRows.filter((r) => r.status === "unchanged").length,
    keptExistingCount: keptExistingCodes.length,
    duplicateCount: previewRows.filter((r) => r.status === "duplicate_code")
      .length,
    invalidParentCount: previewRows.filter((r) => r.status === "invalid_parent")
      .length,
    errorCount: previewRows.filter((r) => r.status === "error").length,
    warningCount: previewRows.filter((r) => r.warnings.length > 0).length,
  };

  return {
    mode,
    rows: previewRows,
    summary,
    keptExistingCodes,
    hasBlockingIssues:
      summary.duplicateCount > 0 ||
      summary.invalidParentCount > 0 ||
      summary.errorCount > 0,
    hasWarnings: summary.warningCount > 0,
  };
};
