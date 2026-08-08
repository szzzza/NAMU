import { auth } from "../firebase";
import { PdfTemplateMapping } from "../types/pdfMapping";
import { pdfTemplateRegistry } from "../config/pdfTemplateRegistry";
import { getPdfFormDataBindings, isBindingTypeCompatible } from "../config/pdfFormDataBindingCatalog";
import { PdfTemplateMappingRepository, FirestorePdfTemplateMappingRepository } from "./pdfTemplateMappingRepository";

const defaultRepository = new FirestorePdfTemplateMappingRepository();

/**
 * Validates a PdfTemplateMapping according to strict save rules.
 * Returns null if valid, or a string error message if invalid.
 */
export function validatePdfTemplateMapping(mapping: PdfTemplateMapping, expectedTemplateKey: string): string | null {
  if (!mapping) {
    return "매핑 데이터가 존재하지 않습니다.";
  }
  if (mapping.templateKey !== expectedTemplateKey) {
    return `템플릿 키가 일치하지 않습니다. (기대값: ${expectedTemplateKey}, 입력값: ${mapping.templateKey})`;
  }
  if (!Array.isArray(mapping.fields)) {
    return "매핑 필드 목록이 올바르지 않습니다.";
  }

  const fieldIds = new Set<string>();
  const fieldKeys = new Set<string>();
  const supportedTypes = ["text", "text-array", "table", "numbered-list", "erase", "check", undefined];

  const templateBindings = getPdfFormDataBindings(expectedTemplateKey);
  const validBindingKeys = new Set(templateBindings.map(b => b.key));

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
      return `필드 '${field.id}'의 필드 키(fieldKey)가 누락되었습니다.`;
    }
    if (fieldKeys.has(field.fieldKey)) {
      return `중복된 필드 키가 발견되었습니다: ${field.fieldKey}`;
    }
    fieldKeys.add(field.fieldKey);

    // Custom coordinate validation rules
    if (field.isCustom) {
      if (!field.bindingKey) {
        return `사용자 정의 필드 '${field.fieldKey}'의 바인딩 키(bindingKey)가 누락되었습니다.`;
      }
      if (!validBindingKeys.has(field.bindingKey)) {
        return `사용자 정의 필드 '${field.fieldKey}'의 바인딩 키 '${field.bindingKey}'가 존재하지 않거나 템플릿에 맞지 않습니다.`;
      }
      if (field.type) {
        if (!isBindingTypeCompatible(expectedTemplateKey, field.bindingKey, field.type)) {
          return `사용자 정의 필드 '${field.fieldKey}'의 타입 '${field.type}'은 바인딩 키 '${field.bindingKey}'와 호환되지 않습니다.`;
        }
      } else {
        return `사용자 정의 필드 '${field.fieldKey}'의 타입이 누락되었습니다.`;
      }
    } else {
      // If legacy mapping has a bindingKey, make sure it is valid in template catalog if specified
      if (field.bindingKey && !validBindingKeys.has(field.bindingKey)) {
        return `필드 '${field.fieldKey}'의 바인딩 키 '${field.bindingKey}'가 존재하지 않거나 템플릿에 맞지 않습니다.`;
      }
    }

    // 2. Coordinates and font sizes must be finite numbers
    if (typeof field.x !== "number" || !Number.isFinite(field.x)) {
      return `필드 '${field.id}'의 X 좌표가 유효한 숫자가 아닙니다.`;
    }
    if (typeof field.y !== "number" || !Number.isFinite(field.y)) {
      return `필드 '${field.id}'의 Y 좌표가 유효한 숫자가 아닙니다.`;
    }
    if (typeof field.fontSize !== "number" || !Number.isFinite(field.fontSize)) {
      return `필드 '${field.id}'의 폰트 크기가 유효한 숫자가 아닙니다.`;
    }

    // 3. pageIndex must be a non-negative integer
    if (typeof field.pageIndex !== "number" || !Number.isInteger(field.pageIndex) || field.pageIndex < 0) {
      return `필드 '${field.id}'의 페이지 인덱스가 유효하지 않습니다: ${field.pageIndex}`;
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

export interface ResolvedPdfMapping {
  templateKey: string;
  mapping: PdfTemplateMapping;
  sourceType: "published" | "built_in";
  publishedVersion?: number;
  fallbackReason?: string;
}

// Short in-memory cache for resolved mapping
const resolvedMappingCache: Record<string, { data: ResolvedPdfMapping; timestamp: number }> = {};
const CACHE_TTL_MS = 60000; // 1 minute cache

export function invalidateProductionPdfMappingCache(templateKey: string) {
  delete resolvedMappingCache[templateKey];
}

export async function resolveProductionPdfMapping(
  templateKey: string,
  repository: PdfTemplateMappingRepository = defaultRepository
): Promise<ResolvedPdfMapping> {
  const now = Date.now();
  if (resolvedMappingCache[templateKey] && (now - resolvedMappingCache[templateKey].timestamp < CACHE_TTL_MS)) {
    return resolvedMappingCache[templateKey].data;
  }

  // 1. Resolve from Firestore mappingPublished
  let fallbackReason: string | undefined;
  try {
    const docInfo = await repository.load(templateKey);
    if (docInfo && docInfo.data && docInfo.data.mappingPublished) {
      const published = docInfo.data.mappingPublished as PdfTemplateMapping;
      const validationError = validatePdfTemplateMapping(published, templateKey);
      if (!validationError) {
        const result: ResolvedPdfMapping = {
          templateKey,
          mapping: published,
          sourceType: "published",
          publishedVersion: docInfo.data.mappingPublishedVersion || 0,
        };
        resolvedMappingCache[templateKey] = { data: result, timestamp: now };
        return result;
      } else {
        fallbackReason = `Published mapping validation failed: ${validationError}`;
      }
    } else {
      fallbackReason = "No published mapping found in Firestore";
    }
  } catch (err: any) {
    fallbackReason = `Firestore error: ${err.message || String(err)}`;
  }

  // 2. Fallback to built-in mapping from pdfTemplateRegistry
  const registryEntry = pdfTemplateRegistry.find((t) => t.templateKey === templateKey);
  if (!registryEntry) {
    throw new Error(`Critical: Canonical templateKey '${templateKey}' not found in registry.`);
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

