import { PdfFieldMapping } from "../types/pdfMapping";
import { PdfFormDataBindingDefinition } from "../config/pdfFormDataBindingCatalog";
import { fetchAuthenticatedApi } from "../utils/apiAuthClient";

export type AiConfidenceLevel = "high" | "medium" | "low";

export interface AiFieldSuggestion {
  bindingKey: string;
  labelKo: string;
  fieldType: "text" | "check" | "image";
  box_2d: [number, number, number, number]; // [ymin, xmin, ymax, xmax] normalized 0..1000
  confidence: AiConfidenceLevel;
  reason?: string;
}

export interface RenderedBlankPdfPage {
  base64: string;
  mimeType: "image/png";
  pdfWidth: number;
  pdfHeight: number;
}

export interface AiAutoPlacePageResponse {
  status: "ok";
  pageIndex: number;
  suggestions: AiFieldSuggestion[];
}

export interface AvailableBindingPayload {
  key: string;
  labelKo: string;
  categoryKo: string;
  type: "text" | "check" | "image";
}

interface PdfRect {
  left: number;
  bottom: number;
  right: number;
  top: number;
}

const MAX_RENDER_DIMENSION_PX = 1400;

/**
 * Renders ONLY a single page of the blank template PDF loaded in the coordinate editor.
 * Never receives or renders customer data, task values, or preview text.
 */
export async function renderBlankPdfPageToPngBase64(
  pdfDoc: any,
  pageIndex: number
): Promise<RenderedBlankPdfPage> {
  const page = await pdfDoc.getPage(pageIndex + 1);
  const unscaledViewport = page.getViewport({ scale: 1.0 });
  const maxSide = Math.max(unscaledViewport.width, unscaledViewport.height, 1);
  const scale = Math.min(2.0, MAX_RENDER_DIMENSION_PX / maxSide);
  const scaledViewport = page.getViewport({ scale });

  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(scaledViewport.width));
  canvas.height = Math.max(1, Math.round(scaledViewport.height));

  const ctx = canvas.getContext("2d");
  if (!ctx) {
    throw new Error("PDF 페이지를 이미지로 변환할 수 없습니다.");
  }

  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  await page.render({ canvasContext: ctx, viewport: scaledViewport }).promise;

  const dataUrl = canvas.toDataURL("image/png");
  const base64 = dataUrl.replace(/^data:image\/png;base64,/, "");

  // Clean up canvas backing store promptly
  canvas.width = 0;
  canvas.height = 0;

  return {
    base64,
    mimeType: "image/png",
    pdfWidth: unscaledViewport.width,
    pdfHeight: unscaledViewport.height,
  };
}

export function buildAvailableBindingPayload(
  bindings: PdfFormDataBindingDefinition[]
): AvailableBindingPayload[] {
  return bindings.map((b) => {
    const isImage =
      b.supportedMappingTypes?.includes("image") ||
      b.supportedMappingTypes?.includes("IMAGE") ||
      b.defaultMappingType === "image" ||
      b.defaultMappingType === "IMAGE" ||
      b.key === "customerSignature" ||
      b.key === "assigneeStamp";
    const isCheck =
      !isImage &&
      (b.defaultMappingType === "check" ||
        b.valueType === "boolean" ||
        (b.supportedMappingTypes?.length === 1 && b.supportedMappingTypes[0] === "check"));

    return {
      key: b.key,
      labelKo: b.labelKo,
      categoryKo: b.categoryKo || "",
      type: isImage ? "image" : isCheck ? "check" : "text",
    };
  });
}

export async function detectPdfPageFieldsWithAI(params: {
  templateKey: string;
  pageIndex: number;
  totalPages: number;
  pdfWidth: number;
  pdfHeight: number;
  imageBase64: string;
  mimeType: "image/png";
  availableBindings: AvailableBindingPayload[];
  allowCustomInputs: boolean;
}): Promise<AiFieldSuggestion[]> {
  const response = await fetchAuthenticatedApi("/api/pdf/auto-place-fields", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(params),
  });

  if (!response.ok) {
    let errMsg = `AI 자동 배치 요청 실패 (${response.status})`;
    try {
      const data = await response.json();
      if (data?.error) errMsg = String(data.error);
      else if (data?.message) errMsg = String(data.message);
    } catch {
      // keep default message
    }
    throw new Error(errMsg);
  }

  const data = (await response.json()) as AiAutoPlacePageResponse;
  if (!data || !Array.isArray(data.suggestions)) {
    return [];
  }
  return data.suggestions;
}

function getFieldPdfRect(field: PdfFieldMapping): PdfRect {
  const isImage =
    field.type === "IMAGE" ||
    field.type === "image" ||
    field.bindingKey === "customerSignature" ||
    field.fieldKey === "customerSignature" ||
    field.bindingKey === "assigneeStamp" ||
    field.fieldKey === "assigneeStamp";

  if (isImage) {
    const isStamp = field.bindingKey === "assigneeStamp" || field.fieldKey === "assigneeStamp";
    const w = field.width || field.imageRect?.width || field.maxWidth || (isStamp ? 42 : 120);
    const h = field.height || field.imageRect?.height || field.maxHeight || (isStamp ? 42 : 50);
    return {
      left: field.x,
      bottom: field.y,
      right: field.x + w,
      top: field.y + h,
    };
  }

  if (field.type === "check") {
    const size = Math.max(12, field.fontSize || 12);
    return {
      left: field.x - 2,
      bottom: field.y - 2,
      right: field.x + size + 2,
      top: field.y + size + 2,
    };
  }

  const fontSize = field.fontSize || 10;
  const w = field.maxWidth && field.maxWidth > 0 ? field.maxWidth : 80;
  const h = field.maxHeight && field.maxHeight > 0 ? field.maxHeight : Math.max(14, fontSize * 1.4);
  return {
    left: field.x,
    bottom: field.y + fontSize - h,
    right: field.x + w,
    top: field.y + fontSize,
  };
}

function rectsOverlap(a: PdfRect, b: PdfRect): boolean {
  const interLeft = Math.max(a.left, b.left);
  const interRight = Math.min(a.right, b.right);
  const interBottom = Math.max(a.bottom, b.bottom);
  const interTop = Math.min(a.top, b.top);

  if (interRight <= interLeft || interTop <= interBottom) {
    return false;
  }

  const interArea = (interRight - interLeft) * (interTop - interBottom);
  const areaA = Math.max(1, (a.right - a.left) * (a.top - a.bottom));
  const areaB = Math.max(1, (b.right - b.left) * (b.top - b.bottom));
  const minArea = Math.min(areaA, areaB);

  // Consider overlapping if intersection covers >25% of the smaller box or center point falls inside
  if (interArea / minArea > 0.25) return true;

  const cxA = (a.left + a.right) / 2;
  const cyA = (a.bottom + a.top) / 2;
  if (cxA >= b.left && cxA <= b.right && cyA >= b.bottom && cyA <= b.top) return true;

  const cxB = (b.left + b.right) / 2;
  const cyB = (b.bottom + b.top) / 2;
  if (cxB >= a.left && cxB <= a.right && cyB >= a.bottom && cyB <= a.top) return true;

  return false;
}

function makeShortId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID().replace(/-/g, "").slice(0, 8);
  }
  return Math.random().toString(36).slice(2, 10);
}

/**
 * Converts AI-suggested normalized bounding boxes (0..1000, top-left origin) into
 * draft PdfFieldMapping entries in PDF coordinates (bottom-left origin).
 * Strictly skips any suggestion that overlaps an existing field or an already-accepted suggestion.
 */
export function convertAiSuggestionsToMappings(params: {
  suggestions: AiFieldSuggestion[];
  pageIndex: number;
  pdfWidth: number;
  pdfHeight: number;
  existingFields: PdfFieldMapping[];
  availableBindings: PdfFormDataBindingDefinition[];
  allowCustomInputs: boolean;
}): {
  addedFields: PdfFieldMapping[];
  skippedOverlapCount: number;
} {
  const {
    suggestions,
    pageIndex,
    pdfWidth,
    pdfHeight,
    existingFields,
    availableBindings,
    allowCustomInputs,
  } = params;

  const bindingMap = new Map<string, PdfFormDataBindingDefinition>();
  for (const b of availableBindings) {
    bindingMap.set(b.key, b);
  }

  // Track occupied rects on this page (existing fields are NEVER overwritten)
  const occupiedRects: PdfRect[] = existingFields
    .filter((f) => f.pageIndex === pageIndex)
    .map(getFieldPdfRect);

  const existingFieldKeys = new Set(existingFields.map((f) => f.fieldKey));
  const addedFields: PdfFieldMapping[] = [];
  let skippedOverlapCount = 0;

  for (const suggestion of suggestions) {
    const [rawYmin, rawXmin, rawYmax, rawXmax] = suggestion.box_2d;
    const ymin = Math.max(0, Math.min(999, Number(rawYmin)));
    const xmin = Math.max(0, Math.min(999, Number(rawXmin)));
    const ymax = Math.max(ymin + 2, Math.min(1000, Number(rawYmax)));
    const xmax = Math.max(xmin + 2, Math.min(1000, Number(rawXmax)));

    const pdfLeft = Math.max(0, Math.min(pdfWidth - 6, (xmin / 1000) * pdfWidth));
    const pdfRight = Math.max(pdfLeft + 6, Math.min(pdfWidth, (xmax / 1000) * pdfWidth));
    const pdfTop = Math.max(6, Math.min(pdfHeight, pdfHeight - (ymin / 1000) * pdfHeight));
    const pdfBottom = Math.max(0, Math.min(pdfTop - 6, pdfHeight - (ymax / 1000) * pdfHeight));

    const maxWidth = Math.max(12, Math.round((pdfRight - pdfLeft) * 10) / 10);
    const maxHeight = Math.max(10, Math.round((pdfTop - pdfBottom) * 10) / 10);

    const candidateRect: PdfRect = {
      left: pdfLeft,
      bottom: pdfBottom,
      right: pdfLeft + maxWidth,
      top: pdfBottom + maxHeight,
    };

    if (occupiedRects.some((r) => rectsOverlap(candidateRect, r))) {
      skippedOverlapCount++;
      continue;
    }

    const isCustomText = suggestion.bindingKey === "custom_input";
    const isCustomCheck = suggestion.bindingKey === "custom_check";

    let bindingKey = suggestion.bindingKey;
    let isCustomInput = false;
    let labelKo = (suggestion.labelKo || "").trim();
    let resolvedType: "text" | "check" | "IMAGE" = "text";

    if (isCustomText || isCustomCheck) {
      if (!allowCustomInputs) {
        continue;
      }
      const uid = makeShortId();
      bindingKey = isCustomCheck ? `custom_check_${uid}` : `custom_input_${uid}`;
      isCustomInput = true;
      labelKo = labelKo || (isCustomCheck ? "체크 항목" : "직접 입력 항목");
      resolvedType = isCustomCheck ? "check" : "text";
    } else {
      const def = bindingMap.get(bindingKey);
      if (!def) continue;
      labelKo = labelKo || def.labelKo;
      const isImageDef =
        def.supportedMappingTypes?.includes("image") ||
        def.supportedMappingTypes?.includes("IMAGE") ||
        def.defaultMappingType === "image" ||
        def.defaultMappingType === "IMAGE" ||
        bindingKey === "customerSignature" ||
        bindingKey === "assigneeStamp";
      const isCheckDef =
        !isImageDef &&
        (def.defaultMappingType === "check" ||
          def.valueType === "boolean" ||
          suggestion.fieldType === "check");

      resolvedType = isImageDef ? "IMAGE" : isCheckDef ? "check" : "text";
    }

    const isStamp = bindingKey === "assigneeStamp";
    const baseFieldKey = `ai_${bindingKey}`;
    let uniqueFieldKey = baseFieldKey;
    let suffix = 2;
    while (existingFieldKeys.has(uniqueFieldKey)) {
      uniqueFieldKey = `${baseFieldKey}_${suffix++}`;
    }
    existingFieldKeys.add(uniqueFieldKey);

    const confidence: AiConfidenceLevel =
      suggestion.confidence === "high" || suggestion.confidence === "medium" || suggestion.confidence === "low"
        ? suggestion.confidence
        : "low";

    const reasonText = typeof suggestion.reason === "string" ? suggestion.reason.trim().slice(0, 160) : "";
    const optionalMeta: Partial<PdfFieldMapping> = {
      ...(labelKo ? { labelKo } : {}),
      ...(isCustomInput ? { isCustomInput: true } : {}),
      ...(reasonText ? { aiReason: reasonText } : {}),
    };

    let newField: PdfFieldMapping;

    if (resolvedType === "IMAGE") {
      const imgW = isStamp ? Math.max(24, Math.min(maxWidth, 64)) : Math.max(36, maxWidth);
      const imgH = isStamp ? Math.max(24, Math.min(maxHeight, 64)) : Math.max(20, maxHeight);
      const imgX = Math.max(0, Math.min(pdfWidth, isStamp ? pdfLeft + (maxWidth - imgW) / 2 : pdfLeft));
      const imgY = Math.max(0, Math.min(pdfHeight, isStamp ? pdfBottom + (maxHeight - imgH) / 2 : pdfBottom));

      newField = {
        id: `ai_${pageIndex}_${makeShortId()}`,
        fieldKey: uniqueFieldKey,
        bindingKey,
        pageIndex,
        x: Math.round(imgX * 10) / 10,
        y: Math.round(imgY * 10) / 10,
        width: Math.round(imgW * 10) / 10,
        height: Math.round(imgH * 10) / 10,
        maxWidth: Math.round(imgW * 10) / 10,
        maxHeight: Math.round(imgH * 10) / 10,
        imageRect: {
          width: Math.round(imgW * 10) / 10,
          height: Math.round(imgH * 10) / 10,
        },
        fontSize: 10,
        enabled: true,
        type: "IMAGE",
        align: "center",
        verticalAlign: "middle",
        autoWrap: false,
        isCustom: true,
        aiSuggested: true,
        aiConfidence: confidence,
        ...optionalMeta,
      };
    } else if (resolvedType === "check") {
      const checkX = Math.max(0, Math.min(pdfWidth, pdfLeft));
      const checkY = Math.max(0, Math.min(pdfHeight, pdfBottom));
      newField = {
        id: `ai_${pageIndex}_${makeShortId()}`,
        fieldKey: uniqueFieldKey,
        bindingKey,
        pageIndex,
        x: Math.round(checkX * 10) / 10,
        y: Math.round(checkY * 10) / 10,
        fontSize: 12,
        enabled: true,
        type: "check",
        checkStyle: "check",
        align: "center",
        verticalAlign: "middle",
        autoWrap: false,
        isCustom: true,
        aiSuggested: true,
        aiConfidence: confidence,
        ...optionalMeta,
      };
    } else {
      const fontSize = Math.min(11, Math.max(8, Math.round(maxHeight * 0.55)));
      const lineHeight = Math.round(fontSize * 1.25 * 10) / 10;
      const textX = Math.max(0, Math.min(pdfWidth, pdfLeft));
      const textY = Math.max(0, Math.min(pdfHeight, pdfTop - fontSize));
      newField = {
        id: `ai_${pageIndex}_${makeShortId()}`,
        fieldKey: uniqueFieldKey,
        bindingKey,
        pageIndex,
        x: Math.round(textX * 10) / 10,
        y: Math.round(textY * 10) / 10,
        maxWidth,
        maxHeight,
        fontSize,
        lineHeight,
        enabled: true,
        type: "text",
        align: "left",
        verticalAlign: "middle",
        autoWrap: true,
        isCustom: true,
        aiSuggested: true,
        aiConfidence: confidence,
        ...optionalMeta,
      };
    }

    addedFields.push(newField);
    occupiedRects.push(getFieldPdfRect(newField));
  }

  return { addedFields, skippedOverlapCount };
}
