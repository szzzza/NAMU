import { PDFDocument } from "pdf-lib";
import { findTemplateDocument } from "./pdfTemplateMappingService";

export interface ResolvedPdfSource {
  bytes: Uint8Array;
  templateKey: string;
  sourceType: "writable_pdf" | "built_in";
  fileName: string;
  fallbackReason?: string;
}

const BUILTIN_PDF_URLS: Record<string, string> = {
  warrant_general: "/contract/warrant.pdf",
  warrant_immigration: "/contract/warrant_immigration.pdf",
  agency_confirmation: "/contract/Agency Certificate.pdf",
  delegation_contract: "/contract/mandate.pdf",
  residence_provider: "/contract/Confirmation_of_Residence.pdf",
  integrated_application: "/contract/application.pdf",
};

/**
 * Resolves the production PDF source for a canonical templateKey.
 * First tries to load the uploaded '작성용 PDF' if available, otherwise falls back to the built-in PDF.
 */
export async function resolveProductionPdfSource(templateKey: string): Promise<ResolvedPdfSource> {
  const isCanonical = !!BUILTIN_PDF_URLS[templateKey];
  const builtInUrl = BUILTIN_PDF_URLS[templateKey] || `/contract/${templateKey}.pdf`;
  const builtInName = builtInUrl.split("/").pop() || `${templateKey}.pdf`;

  let fallbackReason: string | undefined;

  try {
    const docInfo = await findTemplateDocument(templateKey);
    if (docInfo && docInfo.data) {
      const data = docInfo.data;
      
      // 1. Check if version management is enabled and active version has custom PDF source
      let targetPdfSource = data.versionManagementEnabled && data.activeVersionPdfSource
        ? data.activeVersionPdfSource
        : null;

      if (!targetPdfSource) {
        const writePdfFile = data.files?.find((f: any) => f.fileCategory === "write_pdf");
        if (writePdfFile) {
          targetPdfSource = {
            fileName: writePdfFile.fileName || "uploaded_write.pdf",
            driveFileId: writePdfFile.driveFileId,
            fileData: writePdfFile.fileData,
            fileType: writePdfFile.driveFileId ? "drive" : "data_url",
          };
        }
      }

      if (targetPdfSource) {
        const writePdfName = targetPdfSource.fileName || "template.pdf";
        let primaryUrl = "";
        if (targetPdfSource.driveFileId) {
          primaryUrl = `/api/drive-action?action=GET_IMAGE&fileId=${targetPdfSource.driveFileId}`;
        } else if (targetPdfSource.fileData) {
          primaryUrl = targetPdfSource.fileData;
        }

        if (primaryUrl) {
          try {
            const response = await fetch(`${primaryUrl}${primaryUrl.includes('?') ? '&' : '?'}v=${Date.now()}`);
            if (!response.ok) {
              throw new Error(`HTTP status: ${response.status}`);
            }
            const buffer = await response.arrayBuffer();
            if (buffer.byteLength === 0) {
              throw new Error("Received empty file bytes");
            }
            const bytes = new Uint8Array(buffer);
            if (bytes.length > 0 && bytes[0] !== 0x25) {
              throw new Error("Invalid PDF header signature (must start with %PDF)");
            }
            return {
              bytes,
              templateKey,
              sourceType: "writable_pdf",
              fileName: writePdfName,
            };
          } catch (primaryErr: any) {
            console.warn(`[PDF Resolve] Failed to load primary Writable PDF for '${templateKey}':`, primaryErr);
            fallbackReason = primaryErr?.message || String(primaryErr);
          }
        }
      }
    }
  } catch (err: any) {
    console.warn(`[PDF Resolve] Firestore fetch error for template '${templateKey}':`, err);
    fallbackReason = err?.message || String(err);
  }

  // If canonical system template, load fallback built-in PDF from /contract/
  if (isCanonical) {
    try {
      const response = await fetch(`${builtInUrl}${builtInUrl.includes('?') ? '&' : '?'}v=${Date.now()}`);
      if (!response.ok) {
        throw new Error(`HTTP status: ${response.status}`);
      }
      const buffer = await response.arrayBuffer();
      if (buffer.byteLength === 0) {
        throw new Error("Received empty built-in file bytes");
      }
      const bytes = new Uint8Array(buffer);
      if (bytes.length > 0 && bytes[0] !== 0x25) {
        throw new Error("Invalid built-in PDF header (must start with %PDF)");
      }
      return {
        bytes,
        templateKey,
        sourceType: "built_in",
        fileName: builtInName,
        fallbackReason,
      };
    } catch (fallbackErr: any) {
      console.warn(`[PDF Resolve] Built-in fallback PDF fetch failed from '${builtInUrl}':`, fallbackErr);
    }
  }

  // Create a clean blank A4 fallback PDF if no uploaded PDF or built-in file exists
  try {
    const blankDoc = await PDFDocument.create();
    blankDoc.addPage([595.28, 841.89]);
    const blankBytes = await blankDoc.save();
    return {
      bytes: blankBytes,
      templateKey,
      sourceType: "built_in",
      fileName: `${templateKey}.pdf`,
      fallbackReason: fallbackReason || "기본 등록된 PDF가 없어 빈 A4 용지로 생성되었습니다.",
    };
  } catch (blankErr: any) {
    console.error(`[PDF Resolve] Failed to generate blank A4 fallback PDF:`, blankErr);
    throw new Error(`서식 PDF를 불러올 수 없습니다: ${blankErr?.message || blankErr}`);
  }
}

const CANONICAL_KEYS = [
  "warrant_general",
  "warrant_immigration",
  "agency_confirmation",
  "delegation_contract",
  "residence_provider",
  "integrated_application"
];

/**
 * Resolves a required-document item or linked template metadata to one of the six canonical template keys.
 * Priorities:
 * 1. Explicit templateKey or linkedTemplateKey on the item or matched template
 * 2. Exact match of registry ID
 * 3. Exact known filename
 * 4. Exact unambiguous legacy alias
 */
export function resolveRequiredDocToTemplateKey(item: any, matchedTemplate?: any): string | null {
  if (!item) return null;

  // 1. Explicit templateKey or linkedTemplateKey on the required-document definition or matched template
  const explicitKey = item.templateKey || item.linkedTemplateKey || matchedTemplate?.templateKey || matchedTemplate?.linkedTemplateKey;
  if (explicitKey && CANONICAL_KEYS.includes(explicitKey.trim())) {
    return explicitKey.trim();
  }

  // 2. Exact registry ID
  const exactId = item.id || item.templateId || matchedTemplate?.id;
  if (exactId && CANONICAL_KEYS.includes(exactId.trim().toLowerCase())) {
    return exactId.trim().toLowerCase();
  }

  // 3. Exact known filename
  const filenamesToCheck: string[] = [];
  if (item.fileName) filenamesToCheck.push(item.fileName.toLowerCase().trim());
  if (matchedTemplate?.fileName) filenamesToCheck.push(matchedTemplate.fileName.toLowerCase().trim());
  if (matchedTemplate?.files && Array.isArray(matchedTemplate.files)) {
    matchedTemplate.files.forEach((f: any) => {
      if (f && f.fileName) filenamesToCheck.push(f.fileName.toLowerCase().trim());
    });
  }
  for (const fn of filenamesToCheck) {
    if (fn === "warrant.pdf") return "warrant_general";
    if (fn === "warrant_immigration.pdf" || fn === "위임장(출입국).pdf" || fn === "위임장(출입국).hwpx") return "warrant_immigration";
    if (fn === "agency certificate.pdf" || fn === "대행업무수행확인서.pdf" || fn === "대행업무 수행확인서.pdf" || fn === "대행업무 수행확인서.hwp" || fn === "대행업무수행확인서.hwp") return "agency_confirmation";
    if (fn === "mandate.pdf") return "delegation_contract";
    if (fn === "confirmation_of_residence.pdf" || fn === "거주숙소제공확인서.pdf" || fn === "거주·숙소제공확인서.pdf") return "residence_provider";
    if (fn === "application.pdf" || fn === "통합신청서.pdf" || fn === "통합신청서(신고서).pdf" || fn === "통합신청서(신고서).hwp") return "integrated_application";
  }

  // 4. Exact unambiguous legacy alias
  const namesToCheck = [item.text, item.name, matchedTemplate?.name].filter(Boolean) as string[];
  for (const rawName of namesToCheck) {
    const cleanName = rawName.replace(/\s+/g, "").toLowerCase();
    if (cleanName === "일반위임장" || cleanName === "위임장(일반)") return "warrant_general";
    if (
      cleanName === "출입국민원대행위임장" || 
      cleanName === "출입국위임장" || 
      cleanName === "위임장(출입국)" ||
      cleanName === "출입국민원대행위임장(출입국)"
    ) return "warrant_immigration";
    if (
      cleanName === "대행업무확인서" || 
      cleanName === "대행업무수행확인서" || 
      cleanName === "대행업무수행확인"
    ) return "agency_confirmation";
    if (cleanName === "위임계약서") return "delegation_contract";
    if (
      cleanName === "거주숙소제공확인서" || 
      cleanName === "거주·숙소제공확인서" || 
      cleanName === "거주숙소제공확인" || 
      cleanName === "거주·숙소제공확인"
    ) return "residence_provider";
    if (
      cleanName === "통합신청서" || 
      cleanName === "통합신청서(신고서)"
    ) return "integrated_application";
  }

  return null;
}
