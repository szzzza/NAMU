import { auth } from "../firebase";
import {
  PdfTemplateMapping,
  PdfTemplateVersion,
  PdfSourceInfo,
  PdfTemplateVersionStatus
} from "../types/pdfMapping";
import { pdfTemplateRegistry } from "../config/pdfTemplateRegistry";
import { getPdfFormDataBindings, isBindingTypeCompatible } from "../config/pdfFormDataBindingCatalog";
import { PdfTemplateMappingRepository, FirestorePdfTemplateMappingRepository } from "./pdfTemplateMappingRepository";

const defaultRepository = new FirestorePdfTemplateMappingRepository();

/**
 * Validates a PdfTemplateMapping according to strict save rules.
 * Returns null if valid, or a string error message if invalid.
 */
export function validatePdfTemplateMapping(
  mapping: PdfTemplateMapping,
  expectedTemplateKey: string,
  pageCount?: number,
  pageDimensions?: { pageIndex: number; width: number; height: number }[]
): string | null {
  if (!mapping) {
    return "매핑 데이터가 존재하지 않습니다.";
  }
  if (!mapping.templateKey) {
    mapping.templateKey = expectedTemplateKey;
  }
  if (!Array.isArray(mapping.fields)) {
    return "매핑 필드 목록이 올바르지 않습니다.";
  }

  const fieldIds = new Set<string>();
  const fieldKeys = new Set<string>();
  const supportedTypes = ["text", "text-array", "table", "numbered-list", "erase", "check", "image", "IMAGE", undefined];

  const templateBindings = getPdfFormDataBindings(expectedTemplateKey);
  const allBindings = getPdfFormDataBindings("");
  const validBindingKeys = new Set([...templateBindings.map(b => b.key), ...allBindings.map(b => b.key)]);

  for (const field of mapping.fields) {
    // 1. Every field ID must be unique
    if (!field.id) {
      return "필드 ID가 누락되었습니다.";
    }
    if (fieldIds.has(field.id)) {
      return `중복된 필드 ID가 발견되었습니다: ${field.id}`;
    }
    fieldIds.add(field.id);

    // 1b. Every fieldKey must be unique
    if (!field.fieldKey) {
      field.fieldKey = field.id;
    }
    if (fieldKeys.has(field.fieldKey)) {
      // Auto-disambiguate duplicate fieldKey if needed
      field.fieldKey = `${field.fieldKey}_${Math.random().toString(36).substring(2, 6)}`;
    }
    fieldKeys.add(field.fieldKey);

    // Custom coordinate validation rules
    if (field.isCustom) {
      if (!field.bindingKey) {
        field.bindingKey = field.fieldKey;
      }
      if (field.type) {
        if (!supportedTypes.includes(field.type)) {
          field.type = "text";
        }
      } else {
        field.type = "text";
      }
    }

    // 2. Coordinates and font sizes must be finite numbers and non-negative
    if (typeof field.x !== "number" || !Number.isFinite(field.x) || field.x < 0) {
      return `필드 '${field.fieldKey || field.id}'의 X 좌표가 유효하지 않습니다 (0 이상의 숫자 필요).`;
    }
    if (typeof field.y !== "number" || !Number.isFinite(field.y) || field.y < 0) {
      return `필드 '${field.fieldKey || field.id}'의 Y 좌표가 유효하지 않습니다 (0 이상의 숫자 필요).`;
    }
    if (typeof field.fontSize !== "number" || !Number.isFinite(field.fontSize) || field.fontSize <= 0) {
      field.fontSize = 10;
    }

    // 3. pageIndex must be a non-negative integer and within valid page bounds
    if (typeof field.pageIndex !== "number" || !Number.isInteger(field.pageIndex) || field.pageIndex < 0) {
      return `필드 '${field.fieldKey || field.id}'의 페이지 인덱스가 유효하지 않습니다: ${field.pageIndex}`;
    }
    if (pageCount !== undefined && pageCount > 0 && field.pageIndex >= pageCount) {
      return `필드 '${field.fieldKey || field.id}'의 페이지 번호(${field.pageIndex + 1}페이지)가 서식 전체 페이지 수(${pageCount}페이지)를 초과합니다.`;
    }

    // Check page dimensions boundaries if provided
    if (pageDimensions && pageDimensions[field.pageIndex]) {
      const dim = pageDimensions[field.pageIndex];
      if (dim.width > 0 && field.x > dim.width) {
        return `필드 '${field.fieldKey || field.id}'의 X 좌표(${field.x}pt)가 페이지 너비(${dim.width}pt)를 초과합니다.`;
      }
      if (dim.height > 0 && field.y > dim.height) {
        return `필드 '${field.fieldKey || field.id}'의 Y 좌표(${field.y}pt)가 페이지 높이(${dim.height}pt)를 초과합니다.`;
      }
    }

    // 4. Mapping types must be supported
    if (field.type !== undefined && !supportedTypes.includes(field.type)) {
      return `필드 '${field.id}'의 타입이 지원되지 않습니다: ${field.type}`;
    }

    // 4a. Validate maxWidth, maxHeight, lineHeight, autoWrap if present
    if (field.maxWidth !== undefined) {
      if (typeof field.maxWidth !== "number" || !Number.isFinite(field.maxWidth) || field.maxWidth <= 0) {
        return `필드 '${field.id}'의 출력영역 너비가 올바르지 않습니다. (0보다 큰 유효한 수여야 합니다)`;
      }
    }
    if (field.maxHeight !== undefined) {
      if (typeof field.maxHeight !== "number" || !Number.isFinite(field.maxHeight) || field.maxHeight <= 0) {
        return `필드 '${field.id}'의 출력영역 높이가 올바르지 않습니다. (0보다 큰 유효한 수여야 합니다)`;
      }
    }
    if (field.lineHeight !== undefined) {
      if (typeof field.lineHeight !== "number" || !Number.isFinite(field.lineHeight) || field.lineHeight <= 0) {
        return `필드 '${field.id}'의 줄 간격이 올바르지 않습니다. (0보다 큰 유효한 수여야 합니다)`;
      }
    }
    if (field.autoWrap !== undefined && typeof field.autoWrap !== "boolean") {
      return `필드 '${field.id}'의 자동 줄바꿈 설정이 올바르지 않습니다.`;
    }
    if (field.verticalAlign !== undefined && !["top", "middle", "bottom"].includes(field.verticalAlign)) {
      return `필드 '${field.id}'의 세로 정렬 설정이 올바르지 않습니다. ('top', 'middle', 'bottom' 중 하나여야 합니다)`;
    }
  }

  // 5. Mapping must be JSON-serializable
  try {
    const serialized = JSON.stringify(mapping);
    JSON.parse(serialized);
  } catch (err) {
    return "매핑 데이터가 JSON 직렬화 및 역직렬화가 불가능합니다.";
  }

  return null;
}

/**
 * Finds a template document in the 'document_templates' collection by ID or templateKey.
 */
export async function findTemplateDocument(
  templateKey: string,
  repository: PdfTemplateMappingRepository = defaultRepository
) {
  return repository.load(templateKey);
}

/**
 * Loads the saved Firestore mapping draft for a templateKey.
 * Returns the mappingDraft if found and valid, otherwise null.
 */
export async function loadMappingDraft(
  templateKey: string,
  repository: PdfTemplateMappingRepository = defaultRepository
): Promise<PdfTemplateMapping | null> {
  const docInfo = await repository.load(templateKey);
  if (docInfo && docInfo.data && docInfo.data.mappingDraft) {
    const draft = docInfo.data.mappingDraft as PdfTemplateMapping;
    const validationError = validatePdfTemplateMapping(draft, templateKey);
    if (!validationError) {
      return draft;
    } else {
      console.warn(`Saved draft for template '${templateKey}' is invalid: ${validationError}`);
    }
  }
  return null;
}

/**
 * Saves a PdfTemplateMapping draft to Firestore.
 */
export async function saveMappingDraft(
  templateKey: string,
  mapping: PdfTemplateMapping,
  repository: PdfTemplateMappingRepository = defaultRepository
): Promise<{ success: boolean; error?: string; version?: number }> {
  // 1. Validate mapping before saving
  const validationError = validatePdfTemplateMapping(mapping, templateKey);
  if (validationError) {
    return { success: false, error: validationError };
  }

  try {
    const docInfo = await repository.load(templateKey);
    const currentVersion = docInfo?.data?.mappingDraftVersion || 0;
    const nextVersion = currentVersion + 1;
    const userId = auth.currentUser?.uid || "anonymous";

    const updateData = {
      templateKey,
      mappingDraft: mapping,
      mappingDraftVersion: nextVersion,
      mappingSchemaVersion: 1,
      mappingUpdatedAt: new Date().toISOString(),
      mappingUpdatedBy: userId,
    };

    const registryEntry = pdfTemplateRegistry.find((t) => t.templateKey === templateKey);
    const initialFields = {
      name: registryEntry?.displayName || templateKey,
      fileName: registryEntry?.pdfPath.split("/").pop() || `${templateKey}.pdf`,
      category: "출입국(VISA)",
      createdAt: new Date().toISOString(),
      order: 99,
    };

    await repository.saveDraft(templateKey, updateData, initialFields, docInfo?.ref);

    return { success: true, version: nextVersion };
  } catch (err: any) {
    console.error("Error saving mapping draft:", err);
    return { success: false, error: err.message || String(err) };
  }
}

export interface PublishedStatusInfo {
  mappingDraftVersion: number;
  mappingPublishedVersion: number;
  mappingPublishedAt: string | null;
  mappingPublishedBy: string | null;
  mappingPublishedFromDraftVersion: number | null;
  hasPreviousPublished: boolean;
  mappingPublished?: PdfTemplateMapping | null;
  needsCoordinateReview?: boolean;
  templateReplacedAt?: string | null;
  versionManagementEnabled?: boolean;
  activeVersionId?: string | null;
  activeVersionNumber?: number | null;
  latestVersionNumber?: number;
  hasPendingReviewVersion?: boolean;
}

export async function getTemplateStatusInfo(
  templateKey: string,
  repository: PdfTemplateMappingRepository = defaultRepository
): Promise<PublishedStatusInfo | null> {
  const docInfo = await repository.load(templateKey);
  if (!docInfo || !docInfo.data) return null;
  const d = docInfo.data;
  return {
    mappingDraftVersion: d.mappingDraftVersion || 0,
    mappingPublishedVersion: d.mappingPublishedVersion || 0,
    mappingPublishedAt: d.mappingPublishedAt || null,
    mappingPublishedBy: d.mappingPublishedBy || null,
    mappingPublishedFromDraftVersion: d.mappingPublishedFromDraftVersion || null,
    hasPreviousPublished: !!d.mappingPreviousPublished,
    mappingPublished: d.mappingPublished || null,
    needsCoordinateReview: !!d.needsCoordinateReview,
    templateReplacedAt: d.templateReplacedAt || null,
    versionManagementEnabled: !!d.versionManagementEnabled,
    activeVersionId: d.activeVersionId || null,
    activeVersionNumber: d.activeVersionNumber || null,
    latestVersionNumber: d.latestVersionNumber || null,
    hasPendingReviewVersion: !!d.hasPendingReviewVersion,
  };
}

/**
 * Publishes an approved coordinate draft.
 */
export async function publishMapping(
  templateKey: string,
  expectedDraftVersion: number,
  repository: PdfTemplateMappingRepository = defaultRepository
): Promise<{ success: boolean; error?: string; conflict?: boolean }> {
  try {
    const docInfo = await repository.load(templateKey);
    if (!docInfo || !docInfo.data) {
      return { success: false, error: "서식 템플릿 문서를 찾을 수 없습니다." };
    }

    const currentDraftVersion = docInfo.data.mappingDraftVersion || 0;
    if (currentDraftVersion !== expectedDraftVersion) {
      return {
        success: false,
        error: `충돌 발생: 로드된 임시 좌표 버전(${expectedDraftVersion})이 최신 저장된 버전(${currentDraftVersion})과 다릅니다. 최신 버전을 불러온 후 다시 시도해 주세요.`,
        conflict: true
      };
    }

    const draft = docInfo.data.mappingDraft;
    if (!draft) {
      return { success: false, error: "게시할 임시 좌표 데이터가 존재하지 않습니다." };
    }

    // Perform strict publishing validation
    const validationError = validatePdfTemplateMapping(draft, templateKey);
    if (validationError) {
      return { success: false, error: `좌표 유효성 검사 실패: ${validationError}` };
    }

    const currentPublished = docInfo.data.mappingPublished || null;
    const currentPublishedVersion = docInfo.data.mappingPublishedVersion || 0;
    const userId = auth.currentUser?.uid || "anonymous";

    const updateData: any = {
      mappingPreviousPublished: currentPublished,
      mappingPreviousPublishedVersion: currentPublishedVersion,
      mappingPublished: draft,
      mappingPublishedVersion: currentPublishedVersion + 1,
      mappingPublishedAt: new Date().toISOString(),
      mappingPublishedBy: userId,
      mappingPublishedFromDraftVersion: currentDraftVersion,
      needsCoordinateReview: false,
      templateReplacedAt: null,
    };

    await repository.publish(templateKey, updateData, docInfo.ref);

    // Invalidate cache
    invalidateProductionPdfMappingCache(templateKey);

    return { success: true };
  } catch (err: any) {
    console.error("Error publishing mapping:", err);
    return { success: false, error: err.message || String(err) };
  }
}

/**
 * Rolls back to the previous published mapping.
 */
export async function rollbackMapping(
  templateKey: string,
  repository: PdfTemplateMappingRepository = defaultRepository
): Promise<{ success: boolean; error?: string }> {
  try {
    const docInfo = await repository.load(templateKey);
    if (!docInfo || !docInfo.data) {
      return { success: false, error: "서식 템플릿 문서를 찾을 수 없습니다." };
    }

    const prevPublished = docInfo.data.mappingPreviousPublished;
    if (!prevPublished) {
      return { success: false, error: "이전 게시 버전이 존재하지 않습니다." };
    }

    const currentPublished = docInfo.data.mappingPublished || null;
    const currentPublishedVersion = docInfo.data.mappingPublishedVersion || 0;
    const userId = auth.currentUser?.uid || "anonymous";

    // Validate the previous published mapping just in case
    const validationError = validatePdfTemplateMapping(prevPublished, templateKey);
    if (validationError) {
      return { success: false, error: `이전 게시 데이터 유효성 검사 실패: ${validationError}` };
    }

    const updateData: any = {
      mappingPreviousPublished: currentPublished,
      mappingPreviousPublishedVersion: currentPublishedVersion,
      mappingPublished: prevPublished,
      mappingPublishedVersion: currentPublishedVersion + 1,
      mappingPublishedAt: new Date().toISOString(),
      mappingPublishedBy: userId,
      mappingPublishedFromDraftVersion: null,
    };

    await repository.rollback(templateKey, updateData, docInfo.ref);

    // Invalidate cache
    invalidateProductionPdfMappingCache(templateKey);

    return { success: true };
  } catch (err: any) {
    console.error("Error rolling back mapping:", err);
    return { success: false, error: err.message || String(err) };
  }
}

// ==========================================
// FORM VERSION MANAGEMENT SERVICE FUNCTIONS
// ==========================================

/**
 * Enables version management for a template.
 * Converted manually by an administrator without automatic forced migration.
 */
export async function enableVersionManagementForTemplate(
  templateId: string,
  currentUser?: { uid: string; displayName?: string },
  repository: PdfTemplateMappingRepository = defaultRepository
): Promise<{ success: boolean; initialVersion?: PdfTemplateVersion; error?: string }> {
  try {
    const docInfo = await repository.load(templateId);
    const existingData = docInfo?.data || {};

    if (existingData.versionManagementEnabled && existingData.activeVersionId) {
      const activeVer = await repository.loadVersion(templateId, existingData.activeVersionId);
      if (activeVer) {
        return { success: true, initialVersion: activeVer };
      }
    }

    const registryEntry = pdfTemplateRegistry.find((t) => t.templateKey === templateId);

    // 1. Resolve initial base mapping
    let baseMapping: PdfTemplateMapping;
    if (existingData.mappingPublished) {
      baseMapping = JSON.parse(JSON.stringify(existingData.mappingPublished));
    } else if (existingData.mappingDraft) {
      baseMapping = JSON.parse(JSON.stringify(existingData.mappingDraft));
    } else if (registryEntry) {
      baseMapping = JSON.parse(JSON.stringify(registryEntry.mapping));
    } else {
      baseMapping = { templateKey: templateId, version: 1, fields: [] };
    }

    // 2. Resolve initial PDF Source (write_pdf first, then pdf; ignore HWP/Word)
    let initialPdfSource: PdfSourceInfo;
    const isPdfEntry = (f: any) => {
      if (!f || (f.fileCategory !== "write_pdf" && f.fileCategory !== "pdf")) return false;
      const name = String(f.fileName || "").trim().toLowerCase();
      if (name && name.includes(".") && !name.endsWith(".pdf")) return false;
      return !!(f.driveFileId || f.fileData);
    };
    const existingFiles = Array.isArray(existingData.files) ? existingData.files : [];
    const firstPdfFile =
      existingFiles.find((f: any) => f?.fileCategory === "write_pdf" && isPdfEntry(f)) ||
      existingFiles.find((f: any) => f?.fileCategory === "pdf" && isPdfEntry(f));
    const driveFileId = firstPdfFile?.driveFileId || existingData.driveFileId;
    const fileName = firstPdfFile?.fileName || existingData.fileName || registryEntry?.pdfPath.split("/").pop() || `${templateId}.pdf`;

    if (driveFileId) {
      initialPdfSource = {
        fileType: "drive",
        fileName,
        driveFileId,
        driveFolderId: firstPdfFile?.driveFolderId || existingData.driveFolderId || null,
        pageCount: registryEntry?.pageCount || 1,
        uploadedAt: existingData.createdAt || new Date().toISOString(),
        uploadedBy: currentUser?.uid || "admin",
        uploadedByName: currentUser?.displayName || "관리자",
      };
    } else {
      initialPdfSource = {
        fileType: "builtin",
        fileName,
        pageCount: registryEntry?.pageCount || 1,
        uploadedAt: existingData.createdAt || new Date().toISOString(),
        uploadedBy: currentUser?.uid || "system",
        uploadedByName: currentUser?.displayName || "기본 시스템",
      };
    }

    const now = new Date().toISOString();
    const userId = currentUser?.uid || auth.currentUser?.uid || "admin";
    const userName = currentUser?.displayName || "관리자";

    const isBuiltInWithPreset = !!registryEntry && Array.isArray(registryEntry.mapping?.fields) && registryEntry.mapping.fields.length > 0;
    const initialStatus = isBuiltInWithPreset ? "active" : "needs_review";
    const isConfirmed = isBuiltInWithPreset;

    const initialVersion: PdfTemplateVersion = {
      id: "v1",
      templateId,
      versionNumber: 1,
      status: initialStatus,
      isMappingConfirmed: isConfirmed,
      confirmedAt: isConfirmed ? now : null,
      confirmedBy: isConfirmed ? userId : null,
      confirmedByName: isConfirmed ? userName : null,
      activatedAt: isConfirmed ? now : null,
      activatedBy: isConfirmed ? userId : null,
      activatedByName: isConfirmed ? userName : null,
      pdfSource: initialPdfSource,
      mapping: baseMapping,
      pageCount: initialPdfSource.pageCount,
      memo: isBuiltInWithPreset ? "초기 버전 (버전 관리 전환)" : "초기 초안 (매핑 확인 필요)",
      changeSummary: isBuiltInWithPreset ? "기존 서식 매핑 및 원본 파일을 v1으로 전환 등록" : "등록된 PDF 기반 초기 초안 생성 (매핑 확인 필요)",
      baseVersionId: null,
      baseVersionNumber: null,
      isProtected: isBuiltInWithPreset,
      createdAt: now,
      createdBy: userId,
      createdByName: userName,
      updatedAt: now,
      updatedBy: userId,
    };

    const parentMeta = {
      templateKey: templateId,
      name: existingData.name || registryEntry?.displayName || templateId,
      fileName: initialPdfSource.fileName,
      category: existingData.category || "출입국(VISA)",
      order: existingData.order ?? 99,
      versionManagementEnabled: true,
      activeVersionId: isBuiltInWithPreset ? "v1" : null,
      activeVersionNumber: isBuiltInWithPreset ? 1 : null,
      latestVersionNumber: 1,
      versionCount: 1,
      hasPendingReviewVersion: !isBuiltInWithPreset,
      activeVersionMapping: isBuiltInWithPreset ? baseMapping : null,
      activeVersionPdfSource: isBuiltInWithPreset ? initialPdfSource : null,
      updatedAt: now,
      updatedBy: userId,
    };

    await repository.enableVersionManagement(templateId, initialVersion, parentMeta);
    invalidateProductionPdfMappingCache(templateId);

    return { success: true, initialVersion };
  } catch (err: any) {
    console.error(`Failed to enable version management for ${templateId}:`, err);
    return { success: false, error: err.message || String(err) };
  }
}

/**
 * Uploads a new PDF version for a template.
 * Copies the active version's field mapping, sets status to 'needs_review' (매핑 확인 필요).
 * Keeps current active version untouched and active.
 */
export async function uploadNewTemplateVersion(
  templateId: string,
  pdfSource: PdfSourceInfo,
  options?: {
    memo?: string;
    changeSummary?: string;
    currentUser?: { uid: string; displayName?: string };
  },
  repository: PdfTemplateMappingRepository = defaultRepository
): Promise<{ success: boolean; newVersion?: PdfTemplateVersion; error?: string }> {
  try {
    const docInfo = await repository.load(templateId);
    let parentData = docInfo?.data;

    // If version management was not enabled, enable it with v1 first
    if (!parentData || !parentData.versionManagementEnabled) {
      const initRes = await enableVersionManagementForTemplate(templateId, options?.currentUser, repository);
      if (!initRes.success) {
        return { success: false, error: `버전 관리 초기화 실패: ${initRes.error}` };
      }
      const refreshedDoc = await repository.load(templateId);
      parentData = refreshedDoc?.data;
    }

    // 1. Resolve base mapping from current active version
    let baseMapping: PdfTemplateMapping | null = null;
    let baseVersionId: string | null = parentData?.activeVersionId || null;
    let baseVersionNumber: number | null = parentData?.activeVersionNumber || null;

    if (baseVersionId) {
      const activeVer = await repository.loadVersion(templateId, baseVersionId);
      if (activeVer && activeVer.mapping) {
        baseMapping = JSON.parse(JSON.stringify(activeVer.mapping));
      }
    }

    if (!baseMapping) {
      if (parentData?.activeVersionMapping) {
        baseMapping = JSON.parse(JSON.stringify(parentData.activeVersionMapping));
      } else if (parentData?.mappingPublished) {
        baseMapping = JSON.parse(JSON.stringify(parentData.mappingPublished));
      } else {
        const registryEntry = pdfTemplateRegistry.find((t) => t.templateKey === templateId);
        baseMapping = registryEntry ? JSON.parse(JSON.stringify(registryEntry.mapping)) : { templateKey: templateId, version: 1, fields: [] };
      }
    }

    // 2. Clone mapping fields
    const clonedFields = (baseMapping?.fields || []).map((f) => ({
      ...f,
      id: `f_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
    }));

    const currentLatest = parentData?.latestVersionNumber || parentData?.activeVersionNumber || 1;
    const nextVersionNumber = currentLatest + 1;
    const newVersionId = `v${nextVersionNumber}`;

    const newMapping: PdfTemplateMapping = {
      templateKey: templateId,
      version: nextVersionNumber,
      fields: clonedFields,
    };

    const now = new Date().toISOString();
    const userId = options?.currentUser?.uid || auth.currentUser?.uid || "admin";
    const userName = options?.currentUser?.displayName || "관리자";

    const newVersion: PdfTemplateVersion = {
      id: newVersionId,
      templateId,
      versionNumber: nextVersionNumber,
      status: "needs_review", // 매핑 확인 필요
      isMappingConfirmed: false,
      confirmedAt: null,
      confirmedBy: null,
      confirmedByName: null,
      activatedAt: null,
      activatedBy: null,
      activatedByName: null,
      pdfSource: {
        ...pdfSource,
        uploadedAt: now,
        uploadedBy: userId,
        uploadedByName: userName,
      },
      mapping: newMapping,
      pageCount: pdfSource.pageCount || 1,
      memo: options?.memo || `새 버전 업로드 (${pdfSource.fileName})`,
      changeSummary: options?.changeSummary || `v${baseVersionNumber || 1}의 매핑 복사 및 매핑 확인 필요 상태로 생성`,
      baseVersionId,
      baseVersionNumber,
      isProtected: true,
      createdAt: now,
      createdBy: userId,
      createdByName: userName,
      updatedAt: now,
      updatedBy: userId,
    };

    // Save version
    await repository.saveVersion(templateId, newVersion);

    // Update parent doc with new latest version and pending review flag
    const currentCount = parentData?.versionCount || (nextVersionNumber - 1);
    await repository.saveDraft(
      templateId,
      {
        latestVersionNumber: nextVersionNumber,
        hasPendingReviewVersion: true,
        versionCount: currentCount + 1,
        updatedAt: now,
        updatedBy: userId,
      },
      undefined,
      docInfo?.ref
    );

    return { success: true, newVersion };
  } catch (err: any) {
    console.error(`Failed to upload new version for ${templateId}:`, err);
    return { success: false, error: err.message || String(err) };
  }
}

/**
 * Creates a new draft version copied from an existing version (active or archived).
 * Leaves the source version completely immutable and untouched.
 */
export async function createDraftVersionFromVersion(
  templateId: string,
  baseVersionId: string,
  options?: {
    memo?: string;
    changeSummary?: string;
    currentUser?: { uid: string; displayName?: string };
    mappingOverride?: PdfTemplateMapping;
  },
  repository: PdfTemplateMappingRepository = defaultRepository
): Promise<{ success: boolean; newVersion?: PdfTemplateVersion; error?: string }> {
  try {
    const docInfo = await repository.load(templateId);
    let parentData = docInfo?.data;

    // If version management was not enabled, enable it first
    if (!parentData || !parentData.versionManagementEnabled) {
      const initRes = await enableVersionManagementForTemplate(templateId, options?.currentUser, repository);
      if (!initRes.success) {
        return { success: false, error: `버전 관리 초기화 실패: ${initRes.error}` };
      }
      const refreshedDoc = await repository.load(templateId);
      parentData = refreshedDoc?.data;
    }

    const baseVersion = await repository.loadVersion(templateId, baseVersionId);
    if (!baseVersion) {
      return { success: false, error: `기준 버전(${baseVersionId})을 찾을 수 없습니다.` };
    }

    const baseMapping = options?.mappingOverride || baseVersion.mapping;
    const clonedFields = (baseMapping?.fields || []).map((f) => ({
      ...f,
      id: f.id.startsWith("f_") ? f.id : `f_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
    }));

    const currentLatest = parentData?.latestVersionNumber || parentData?.activeVersionNumber || baseVersion.versionNumber || 1;
    const nextVersionNumber = currentLatest + 1;
    const newVersionId = `v${nextVersionNumber}`;

    const newMapping: PdfTemplateMapping = {
      templateKey: templateId,
      version: nextVersionNumber,
      fields: clonedFields,
    };

    const now = new Date().toISOString();
    const userId = options?.currentUser?.uid || auth.currentUser?.uid || "admin";
    const userName = options?.currentUser?.displayName || "관리자";

    const newVersion: PdfTemplateVersion = {
      id: newVersionId,
      templateId,
      versionNumber: nextVersionNumber,
      status: "needs_review", // 새 초안 버전은 반드시 매핑 확인 필요
      isMappingConfirmed: false,
      confirmedAt: null,
      confirmedBy: null,
      confirmedByName: null,
      activatedAt: null,
      activatedBy: null,
      activatedByName: null,
      pdfSource: {
        ...baseVersion.pdfSource,
        uploadedAt: now,
        uploadedBy: userId,
        uploadedByName: userName,
      },
      mapping: newMapping,
      pageCount: baseVersion.pageCount || 1,
      memo: options?.memo || `v${baseVersion.versionNumber} 기반 새 초안 버전`,
      changeSummary: options?.changeSummary || `v${baseVersion.versionNumber}의 서식 및 매핑을 기반으로 초안 생성`,
      baseVersionId: baseVersion.id,
      baseVersionNumber: baseVersion.versionNumber,
      isProtected: true,
      createdAt: now,
      createdBy: userId,
      createdByName: userName,
      updatedAt: now,
      updatedBy: userId,
    };

    // Save new draft version
    await repository.saveVersion(templateId, newVersion);

    // Update parent document
    const currentCount = parentData?.versionCount || (nextVersionNumber - 1);
    await repository.saveDraft(
      templateId,
      {
        latestVersionNumber: nextVersionNumber,
        hasPendingReviewVersion: true,
        versionCount: currentCount + 1,
        updatedAt: now,
        updatedBy: userId,
      },
      undefined,
      docInfo?.ref
    );

    return { success: true, newVersion };
  } catch (err: any) {
    console.error(`Failed to create draft version from ${baseVersionId} for ${templateId}:`, err);
    return { success: false, error: err.message || String(err) };
  }
}

/**
 * Updates mapping for a specific draft version.
 * Active and archived versions are completely immutable and cannot be directly modified.
 * Checks for concurrent modification conflicts using expectedUpdatedAt.
 */
export async function updateVersionMapping(
  templateId: string,
  versionId: string,
  mapping: PdfTemplateMapping,
  currentUser?: { uid: string; displayName?: string },
  repository: PdfTemplateMappingRepository = defaultRepository,
  expectedUpdatedAt?: string
): Promise<{ success: boolean; error?: string; conflict?: boolean; currentVersion?: PdfTemplateVersion }> {
  const validationError = validatePdfTemplateMapping(mapping, templateId);
  if (validationError) {
    return { success: false, error: validationError };
  }

  try {
    const version = await repository.loadVersion(templateId, versionId);
    if (!version) {
      return { success: false, error: `버전(${versionId}) 문서를 찾을 수 없습니다.` };
    }

    // Enforce Immutability: Archived versions cannot be directly modified
    if (version.status === "archived") {
      return {
        success: false,
        error: "보관된 이전 버전은 불변성이 보장되어 직접 수정할 수 없습니다. 새 초안 버전을 생성해 주세요."
      };
    }

    // Optimistic Concurrency Control: Check if another admin saved changes concurrently
    if (expectedUpdatedAt && version.updatedAt && version.updatedAt !== expectedUpdatedAt) {
      return {
        success: false,
        conflict: true,
        currentVersion: version,
        error: "다른 관리자가 매핑을 먼저 수정하여 저장했습니다. 최신 변경사항을 다시 불러온 후 편집해 주세요."
      };
    }

    const now = new Date().toISOString();
    const userId = currentUser?.uid || auth.currentUser?.uid || "admin";

    const isMappingModified = JSON.stringify(version.mapping) !== JSON.stringify(mapping);
    const updates: Partial<PdfTemplateVersion> = {
      mapping,
      updatedAt: now,
      updatedBy: userId,
    };

    // If confirmed previously and mapping was modified, reset confirmation so re-verification is required (only for draft/review status)
    if (isMappingModified && version.isMappingConfirmed && version.status !== "active") {
      updates.isMappingConfirmed = false;
      updates.confirmedAt = null;
      updates.confirmedBy = null;
      updates.confirmedByName = null;
      updates.status = "needs_review";
    }

    await repository.updateVersion(templateId, versionId, updates);

    // If this is the active version, also sync parent document's activeVersionMapping, mappingDraft, and invalidate cache
    if (version.status === "active") {
      try {
        const docInfo = await repository.load(templateId);
        const currentDraftVer = (docInfo?.data?.mappingDraftVersion || 0) + 1;
        await repository.saveDraft(
          templateId,
          {
            activeVersionMapping: mapping,
            mappingDraft: mapping,
            mappingDraftVersion: currentDraftVer,
            mappingPublished: mapping,
            mappingUpdatedAt: now,
            mappingUpdatedBy: userId,
            updatedAt: now,
            updatedBy: userId,
          },
          undefined,
          docInfo?.ref
        );
      } catch (parentErr) {
        console.warn(`[pdfTemplateMappingService] Parent doc sync warning for ${templateId}:`, parentErr);
      }
      invalidateProductionPdfMappingCache(templateId);
    }

    return { success: true };
  } catch (err: any) {
    console.error(`Failed to update version mapping for ${templateId} ${versionId}:`, err);
    return { success: false, error: err.message || String(err) };
  }
}

/**
 * Confirms mapping verification for a version.
 */
export async function confirmVersionMapping(
  templateId: string,
  versionId: string,
  currentUser?: { uid: string; displayName?: string },
  repository: PdfTemplateMappingRepository = defaultRepository
): Promise<{ success: boolean; error?: string }> {
  try {
    const version = await repository.loadVersion(templateId, versionId);
    if (!version) {
      return { success: false, error: `버전(${versionId}) 문서를 찾을 수 없습니다.` };
    }

    const validationError = validatePdfTemplateMapping(
      version.mapping,
      templateId,
      version.pageCount,
      version.pdfSource?.pageDimensions
    );
    if (validationError) {
      return { success: false, error: `매핑 검증 실패: ${validationError}` };
    }

    const now = new Date().toISOString();
    const userId = currentUser?.uid || auth.currentUser?.uid || "admin";
    const userName = currentUser?.displayName || "관리자";

    await repository.updateVersion(templateId, versionId, {
      isMappingConfirmed: true,
      confirmedAt: now,
      confirmedBy: userId,
      confirmedByName: userName,
      updatedAt: now,
      updatedBy: userId,
    });

    return { success: true };
  } catch (err: any) {
    console.error(`Failed to confirm version mapping for ${templateId} ${versionId}:`, err);
    return { success: false, error: err.message || String(err) };
  }
}

/**
 * Activates a verified version as the current production version.
 * Uses atomic transactions to prevent concurrent activation conflicts.
 */
export async function activateTemplateVersion(
  templateId: string,
  versionId: string,
  currentUser?: { uid: string; displayName?: string },
  repository: PdfTemplateMappingRepository = defaultRepository
): Promise<{ success: boolean; error?: string; activeVersion?: PdfTemplateVersion }> {
  try {
    const version = await repository.loadVersion(templateId, versionId);
    if (!version) {
      return { success: false, error: `버전(${versionId}) 문서를 찾을 수 없습니다.` };
    }

    // 1. Strict validation of coordinates and page bounds
    const validationError = validatePdfTemplateMapping(
      version.mapping,
      templateId,
      version.pageCount,
      version.pdfSource?.pageDimensions
    );
    if (validationError) {
      return { success: false, error: `활성화 차단 - 잘못된 좌표 또는 페이지 번호: ${validationError}` };
    }

    // 2. Must be confirmed before activation
    if (!version.isMappingConfirmed) {
      return {
        success: false,
        error: "매핑 확인이 완료되지 않았습니다. 먼저 '확인 완료' 절차를 진행해 주세요."
      };
    }

    const userId = currentUser?.uid || auth.currentUser?.uid || "admin";
    const userName = currentUser?.displayName || "관리자";

    const result = await repository.activateVersionTransaction(templateId, versionId, userId, userName);
    if (result.success) {
      invalidateProductionPdfMappingCache(templateId);
    }
    return result;
  } catch (err: any) {
    console.error(`Failed to activate version for ${templateId} ${versionId}:`, err);
    return { success: false, error: err.message || String(err) };
  }
}

/**
 * Lists all versions for a template (loaded strictly on-demand).
 */
export async function listTemplateVersions(
  templateId: string,
  repository: PdfTemplateMappingRepository = defaultRepository
): Promise<PdfTemplateVersion[]> {
  return repository.listVersions(templateId);
}

/**
 * Loads a single version for a template.
 */
export async function getTemplateVersion(
  templateId: string,
  versionId: string,
  repository: PdfTemplateMappingRepository = defaultRepository
): Promise<PdfTemplateVersion | null> {
  return repository.loadVersion(templateId, versionId);
}

// ==========================================
// RESOLVE PRODUCTION MAPPINGS & SOURCES
// ==========================================

export interface ResolvedPdfMapping {
  templateKey: string;
  mapping: PdfTemplateMapping;
  sourceType: "version" | "published" | "built_in";
  publishedVersion?: number;
  activeVersionId?: string;
  activeVersionNumber?: number;
  fallbackReason?: string;
}

// Short in-memory cache for resolved mapping
const resolvedMappingCache: Record<string, { data: ResolvedPdfMapping; timestamp: number }> = {};
const CACHE_TTL_MS = 60000; // 1 minute cache

export function invalidateProductionPdfMappingCache(templateKey: string) {
  if (!templateKey) return;
  delete resolvedMappingCache[templateKey];
  try {
    if (typeof window !== "undefined" && window.localStorage) {
      localStorage.removeItem(`cached_pdf_draft_${templateKey}`);
      localStorage.removeItem(`cached_pdf_published_${templateKey}`);
      localStorage.removeItem(`cached_pdf_versions_${templateKey}`);
    }
  } catch (e) {}
}

export interface LoadedSingleTemplateMapping {
  mapping: PdfTemplateMapping;
  needsCoordinateReview: boolean;
  templateReplacedAt: string | null;
  draftVersion: number;
  migrated: boolean;
}

/**
 * Loads the single coordinate mapping for a template in the editor.
 * If the template previously used version management and does not yet have
 * mappingDraft/mappingPublished on the parent doc, copies the active version's
 * coordinates onto the parent doc WITHOUT deleting the versions subcollection.
 */
export async function loadSingleTemplateMappingForEditor(
  templateKey: string,
  fallbackMapping?: PdfTemplateMapping,
  repository: PdfTemplateMappingRepository = defaultRepository
): Promise<LoadedSingleTemplateMapping> {
  const docInfo = await repository.load(templateKey);
  const docData = docInfo?.data || null;
  const needsCoordinateReview = !!docData?.needsCoordinateReview;
  const templateReplacedAt = docData?.templateReplacedAt || null;
  const draftVersion = docData?.mappingDraftVersion || 0;

  const isValid = (m: any): m is PdfTemplateMapping => {
    if (!m || !Array.isArray(m.fields)) return false;
    return !validatePdfTemplateMapping(JSON.parse(JSON.stringify(m)), templateKey);
  };

  // 1. Existing draft on parent document (latest editable single coordinate set)
  if (docData?.mappingDraft && isValid(docData.mappingDraft)) {
    return {
      mapping: JSON.parse(JSON.stringify(docData.mappingDraft)),
      needsCoordinateReview,
      templateReplacedAt,
      draftVersion,
      migrated: false,
    };
  }

  // 2. Existing published mapping on parent document
  if (docData?.mappingPublished && isValid(docData.mappingPublished)) {
    return {
      mapping: JSON.parse(JSON.stringify(docData.mappingPublished)),
      needsCoordinateReview,
      templateReplacedAt,
      draftVersion,
      migrated: false,
    };
  }

  // 3. Migrate legacy active version coordinates (read-only from versions, never delete!)
  let legacyMapping: PdfTemplateMapping | null = null;
  if (docData?.activeVersionMapping && isValid(docData.activeVersionMapping)) {
    legacyMapping = JSON.parse(JSON.stringify(docData.activeVersionMapping));
  } else if (docData?.activeVersionId) {
    try {
      const verDoc = await repository.loadVersion(templateKey, docData.activeVersionId);
      if (verDoc?.mapping && isValid(verDoc.mapping)) {
        legacyMapping = JSON.parse(JSON.stringify(verDoc.mapping));
      }
    } catch (err) {
      console.warn(`[Mapping Migration] Failed to read legacy active version ${docData.activeVersionId}:`, err);
    }
  }

  if (legacyMapping) {
    legacyMapping.templateKey = templateKey;
    try {
      const now = new Date().toISOString();
      const userId = auth.currentUser?.uid || "system";
      await repository.saveDraft(
        templateKey,
        {
          templateKey,
          mappingDraft: legacyMapping,
          mappingDraftVersion: draftVersion + 1,
          mappingPublished: legacyMapping,
          mappingPublishedVersion: (docData?.mappingPublishedVersion || 0) + 1,
          mappingPublishedAt: docData?.mappingPublishedAt || now,
          mappingPublishedBy: docData?.mappingPublishedBy || userId,
          mappingSchemaVersion: 1,
          mappingUpdatedAt: now,
          mappingUpdatedBy: userId,
        },
        undefined,
        docInfo?.ref
      );
      invalidateProductionPdfMappingCache(templateKey);
    } catch (migrateErr) {
      console.warn("[Mapping Migration] Failed to persist migrated mapping to parent doc:", migrateErr);
    }
    return {
      mapping: legacyMapping,
      needsCoordinateReview,
      templateReplacedAt,
      draftVersion: draftVersion + 1,
      migrated: true,
    };
  }

  // 4. Fallback to provided mapping or built-in registry mapping
  const registryEntry = pdfTemplateRegistry.find((t) => t.templateKey === templateKey);
  const baseMapping = fallbackMapping || registryEntry?.mapping || {
    templateKey,
    version: 1,
    fields: [],
  };

  return {
    mapping: JSON.parse(JSON.stringify(baseMapping)),
    needsCoordinateReview,
    templateReplacedAt,
    draftVersion,
    migrated: false,
  };
}

export async function resolveProductionPdfMapping(
  templateKey: string,
  repository: PdfTemplateMappingRepository = defaultRepository
): Promise<ResolvedPdfMapping> {
  const now = Date.now();
  if (resolvedMappingCache[templateKey] && (now - resolvedMappingCache[templateKey].timestamp < CACHE_TTL_MS)) {
    return resolvedMappingCache[templateKey].data;
  }

  let fallbackReason: string | undefined;
  let loadedDocData: any = null;

  try {
    const docInfo = await repository.load(templateKey);
    const docData = docInfo?.data;
    loadedDocData = docData;

    // 1. Primary single coordinate mapping: mappingPublished on parent document
    if (docData && docData.mappingPublished) {
      const published = docData.mappingPublished as PdfTemplateMapping;
      const validationError = validatePdfTemplateMapping(published, templateKey);
      if (!validationError) {
        const result: ResolvedPdfMapping = {
          templateKey,
          mapping: published,
          sourceType: "published",
          publishedVersion: docData.mappingPublishedVersion || 1,
        };
        resolvedMappingCache[templateKey] = { data: result, timestamp: now };
        return result;
      } else {
        fallbackReason = `Published mapping validation failed: ${validationError}`;
      }
    }

    // 2. Non-destructive legacy migration fallback: activeVersionMapping or active version subdoc
    // (never deletes versions subcollection data)
    if (docData && (docData.activeVersionMapping || docData.activeVersionId)) {
      let activeMapping = docData.activeVersionMapping as PdfTemplateMapping | undefined;

      if (!activeMapping && docData.activeVersionId) {
        try {
          const verDoc = await repository.loadVersion(templateKey, docData.activeVersionId);
          if (verDoc && verDoc.mapping) {
            activeMapping = verDoc.mapping;
          }
        } catch (verErr) {
          console.warn(`[Mapping Resolve] Legacy active version read failed for '${templateKey}':`, verErr);
        }
      }

      if (activeMapping) {
        const validationError = validatePdfTemplateMapping(activeMapping, templateKey);
        if (!validationError) {
          const result: ResolvedPdfMapping = {
            templateKey,
            mapping: activeMapping,
            sourceType: "published",
            publishedVersion: docData.activeVersionNumber || 1,
          };
          resolvedMappingCache[templateKey] = { data: result, timestamp: now };
          return result;
        } else {
          fallbackReason = `Legacy active version mapping validation failed: ${validationError}`;
        }
      }
    }

    if (!fallbackReason) {
      fallbackReason = "No published mapping found in Firestore";
    }
  } catch (err: any) {
    fallbackReason = `Firestore error: ${err.message || String(err)}`;
  }

  // 3. Fallback to built-in mapping from pdfTemplateRegistry
  const registryEntry = pdfTemplateRegistry.find((t) => t.templateKey === templateKey);
  if (!registryEntry) {
    if (loadedDocData) {
      throw new Error(`서식 '${loadedDocData.name || templateKey}'의 활성 매핑 좌표가 설정되지 않았습니다. 관리자 [서식 관리]에서 좌표 설정을 완료해주세요.`);
    }
    throw new Error(`등록된 서식을 찾을 수 없습니다 (${templateKey}). 관리자 서식 관리에서 서식을 확인해주세요.`);
  }

  const result: ResolvedPdfMapping = {
    templateKey,
    mapping: registryEntry.mapping,
    sourceType: "built_in",
    fallbackReason,
  };
  resolvedMappingCache[templateKey] = { data: result, timestamp: now };
  return result;
}

/**
 * Resolves the active PDF source info for a template strictly from current files
 * (write_pdf first, then pdf; HWP/Word excluded). Never reads activeVersionPdfSource or versions.
 */
export async function resolveProductionPdfSource(
  templateKey: string,
  repository: PdfTemplateMappingRepository = defaultRepository
): Promise<PdfSourceInfo | null> {
  try {
    const docInfo = await repository.load(templateKey);
    const docData = docInfo?.data;
    const files = Array.isArray(docData?.files) ? docData.files : [];

    const isPdfFile = (f: any) => {
      if (!f || (f.fileCategory !== "write_pdf" && f.fileCategory !== "pdf")) return false;
      const name = String(f.fileName || "").trim().toLowerCase();
      if (name && name.includes(".") && !name.endsWith(".pdf")) return false;
      return !!(f.driveFileId || f.fileData || f.fileUrl || f.url);
    };

    const preferred =
      files.find((f: any) => f?.fileCategory === "write_pdf" && isPdfFile(f)) ||
      files.find((f: any) => f?.fileCategory === "pdf" && isPdfFile(f));

    if (preferred) {
      const registryEntry = pdfTemplateRegistry.find((t) => t.templateKey === templateKey);
      return {
        fileType: preferred.driveFileId ? "drive" : "data_url",
        fileName: preferred.fileName || `${templateKey}.pdf`,
        driveFileId: preferred.driveFileId || undefined,
        driveFolderId: preferred.driveFolderId || undefined,
        pageCount: registryEntry?.pageCount || 1,
        uploadedAt: docData?.updatedAt || new Date().toISOString(),
        uploadedBy: docData?.updatedBy || "admin",
      };
    }

    const registryEntry = pdfTemplateRegistry.find((t) => t.templateKey === templateKey);
    if (registryEntry) {
      return {
        fileType: "builtin",
        fileName: registryEntry.pdfPath.split("/").pop() || `${templateKey}.pdf`,
        pageCount: registryEntry.pageCount || 1,
        uploadedAt: new Date().toISOString(),
        uploadedBy: "system",
      };
    }
  } catch (err) {
    console.error(`Error resolving PDF source for ${templateKey}:`, err);
  }
  return null;
}

