import { findTemplateDocument } from "./pdfTemplateMappingService";
import { pdfTemplateRegistry } from "../config/pdfTemplateRegistry";
import { fetchAuthenticatedApi, isProtectedDriveUrl } from "../utils/apiAuthClient";
import { getStaffTemplatePdf, listStaffTemplatePdfs } from "./staffTemplatePdfService";
import { STAMP_NONE_VALUE } from "./staffStampService";

export type PdfSourceFileCategory = "staff_pdf" | "write_pdf" | "pdf" | "built_in";

export interface ResolvedPdfSource {
  bytes: Uint8Array;
  templateKey: string;
  sourceType: "writable_pdf" | "built_in";
  fileCategory?: PdfSourceFileCategory;
  fileName: string;
  fallbackReason?: string;
  isStaffCustomPdf?: boolean;
  staffUid?: string;
  staffName?: string;
}

const NON_PDF_MIME_FRAGMENTS = [
  "hwp",
  "msword",
  "wordprocessingml",
  "officedocument",
  "spreadsheet",
  "presentation",
];

function hasFileSource(file: any): boolean {
  return !!(
    file &&
    (file.driveFileId || file.fileData || file.fileUrl || file.url || file.originalPdfUrl)
  );
}

function isPdfMimeAndName(file: { fileName?: string; fileType?: string; mimeType?: string; fileData?: string }): boolean {
  const rawMime = String(file.fileType || file.mimeType || "").toLowerCase();
  if (rawMime && NON_PDF_MIME_FRAGMENTS.some((frag) => rawMime.includes(frag))) {
    return false;
  }

  const rawData = String(file.fileData || "");
  if (rawData.startsWith("data:") && !rawData.toLowerCase().startsWith("data:application/pdf")) {
    return false;
  }

  const rawName = String(file.fileName || "").trim().toLowerCase();
  if (rawName) {
    const lastDot = rawName.lastIndexOf(".");
    if (lastDot !== -1 && rawName.slice(lastDot) !== ".pdf") {
      return false;
    }
  }

  return true;
}

/**
 * Returns true only when a template file entry belongs to write_pdf or pdf slot
 * and is an actual PDF file (never HWP/Word).
 */
export function isPdfTemplateFile(file: any): boolean {
  if (!file || !hasFileSource(file)) return false;
  if (file.fileCategory !== "write_pdf" && file.fileCategory !== "pdf") {
    return false;
  }
  return isPdfMimeAndName(file);
}

/**
 * Picks the preferred usable PDF file from a template's files array:
 * write_pdf first, then pdf. HWP/Word files are ignored.
 */
export function pickPreferredPdfTemplateFile(
  files?: any[] | null
): { file: any; category: "write_pdf" | "pdf" } | null {
  if (!Array.isArray(files) || files.length === 0) return null;
  const writePdf = files.find((f) => f?.fileCategory === "write_pdf" && isPdfTemplateFile(f));
  if (writePdf) return { file: writePdf, category: "write_pdf" };
  const standardPdf = files.find((f) => f?.fileCategory === "pdf" && isPdfTemplateFile(f));
  if (standardPdf) return { file: standardPdf, category: "pdf" };
  return null;
}

/**
 * Returns true if the template document has a usable write_pdf or pdf file (never HWP/Word).
 */
export function hasUsableTemplatePdf(templateDoc: any): boolean {
  if (!templateDoc) return false;
  if (pickPreferredPdfTemplateFile(templateDoc.files)) return true;
  if (
    !Array.isArray(templateDoc.files) &&
    hasFileSource(templateDoc) &&
    isPdfMimeAndName(templateDoc)
  ) {
    return true;
  }
  return false;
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
 * Resolves the production PDF source for a templateKey.
 * Priority:
 * 1. Selected staff's individual PDF (document_templates/{id}/staff_pdfs/{staffUid})
 * 2. Uploaded write_pdf file
 * 3. Uploaded pdf file (HWP/Word excluded)
 * 4. Built-in fallback PDF
 * Never creates or returns a blank PDF. Throws an explicit error if original PDF bytes cannot be loaded.
 */
export async function resolveProductionPdfSource(
  templateKey: string,
  options?: { staffUid?: string | null; allowAnyStaffPdfFallback?: boolean }
): Promise<ResolvedPdfSource> {
  const isCanonical = !!BUILTIN_PDF_URLS[templateKey];
  const builtInUrl = BUILTIN_PDF_URLS[templateKey] || `/contract/${templateKey}.pdf`;
  const requestedStaffUid = (options?.staffUid || "").trim();
  const hasRequestedStaff =
    !!requestedStaffUid && requestedStaffUid !== STAMP_NONE_VALUE;

  let fallbackReason: string | undefined;

  try {
    const docInfo = await findTemplateDocument(templateKey);
    if (docInfo && docInfo.data) {
      const data = docInfo.data;
      const files: any[] = Array.isArray(data.files) ? data.files : [];

      const sourcesToTry: {
        url?: string;
        dataUrl?: string;
        fileName: string;
        fileCategory: "staff_pdf" | "write_pdf" | "pdf";
        staffUid?: string;
        staffName?: string;
      }[] = [];

      const pushCandidate = (
        src: any,
        category: "staff_pdf" | "write_pdf" | "pdf",
        fallbackName?: string,
        meta?: { staffUid?: string; staffName?: string }
      ) => {
        if (!src || !isPdfMimeAndName(src)) return;
        const fileName = src.fileName || fallbackName || `${templateKey}.pdf`;
        if (src.driveFileId) {
          sourcesToTry.push({
            url: `/api/drive-action?action=GET_IMAGE&fileId=${src.driveFileId}`,
            fileName,
            fileCategory: category,
            ...meta,
          });
        }
        if (src.fileData) {
          sourcesToTry.push({
            dataUrl: src.fileData,
            fileName,
            fileCategory: category,
            ...meta,
          });
        }
        const extraUrl = src.url || src.fileUrl || src.originalPdfUrl;
        if (extraUrl) {
          sourcesToTry.push({
            url: extraUrl,
            fileName,
            fileCategory: category,
            ...meta,
          });
        }
      };

      // 1. Selected staff's individual pre-printed PDF (highest priority)
      if (hasRequestedStaff) {
        const staffPdf = await getStaffTemplatePdf(templateKey, requestedStaffUid, {
          knownTemplateDocId: docInfo.id,
        });
        if (staffPdf) {
          pushCandidate(
            staffPdf,
            "staff_pdf",
            staffPdf.fileName || `${templateKey}_${requestedStaffUid}.pdf`,
            { staffUid: staffPdf.staffUid, staffName: staffPdf.staffName }
          );
        }
      }

      // 2. Currently uploaded write_pdf files
      for (const f of files) {
        if (f?.fileCategory === "write_pdf" && isPdfTemplateFile(f)) {
          pushCandidate(f, "write_pdf", f.fileName || "uploaded_write.pdf");
        }
      }

      // 3. Currently uploaded pdf slot files (fallback when write_pdf is absent or fails; HWP/Word excluded)
      for (const f of files) {
        if (f?.fileCategory === "pdf" && isPdfTemplateFile(f)) {
          pushCandidate(f, "pdf", f.fileName || "uploaded.pdf");
        }
      }

      // 4. Legacy top-level single-file PDF fields only when no files array exists (never HWP/Word)
      if (files.length === 0 && hasFileSource(data) && isPdfMimeAndName(data)) {
        pushCandidate(data, "pdf", data.fileName || `${templateKey}.pdf`);
      }

      // 5. Non-canonical template with staff-only PDFs (ONLY when explicitly opted in, e.g. coordinate editor)
      if (options?.allowAnyStaffPdfFallback && !hasRequestedStaff && !isCanonical && sourcesToTry.length === 0) {
        try {
          const staffPdfMap = await listStaffTemplatePdfs(docInfo.id);
          const firstStaffPdf = staffPdfMap ? Object.values(staffPdfMap)[0] : undefined;
          if (firstStaffPdf) {
            pushCandidate(
              firstStaffPdf,
              "staff_pdf",
              firstStaffPdf.fileName || `${templateKey}.pdf`,
              { staffUid: firstStaffPdf.staffUid, staffName: firstStaffPdf.staffName }
            );
          }
        } catch {
          // ignore
        }
      }

      // Deduplicate candidate sources while preserving priority order
      const seen = new Set<string>();
      const uniqueSourcesToTry = sourcesToTry.filter((s) => {
        const key = s.dataUrl
          ? `data:${s.dataUrl.slice(0, 80)}_${s.dataUrl.length}`
          : `url:${s.url}`;
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      });

      for (const src of uniqueSourcesToTry) {
        try {
          let bytes: Uint8Array | null = null;
          if (src.dataUrl) {
            const rawData = src.dataUrl;
            if (rawData.startsWith("data:")) {
              const base64Idx = rawData.indexOf(";base64,");
              const base64Str =
                base64Idx !== -1
                  ? rawData.substring(base64Idx + 8)
                  : rawData.replace(/^data:[^;]*;?/, "");
              const binaryStr = atob(base64Str);
              const len = binaryStr.length;
              bytes = new Uint8Array(len);
              for (let i = 0; i < len; i++) {
                bytes[i] = binaryStr.charCodeAt(i);
              }
            } else if (rawData.startsWith("http") || rawData.startsWith("/")) {
              const res = isProtectedDriveUrl(rawData)
                ? await fetchAuthenticatedApi(rawData, { cache: "no-store" })
                : await fetch(rawData, { cache: "no-store" });
              if (!res.ok) throw new Error(`HTTP status: ${res.status}`);
              const buf = await res.arrayBuffer();
              bytes = new Uint8Array(buf);
            }
          } else if (src.url) {
            const fetchUrl = src.url.startsWith("data:")
              ? src.url
              : `${src.url}${src.url.includes("?") ? "&" : "?"}v=${Date.now()}`;

            if (fetchUrl.startsWith("data:")) {
              const base64Idx = fetchUrl.indexOf(";base64,");
              const base64Str =
                base64Idx !== -1
                  ? fetchUrl.substring(base64Idx + 8)
                  : fetchUrl.replace(/^data:[^;]*;?/, "");
              const binaryStr = atob(base64Str);
              const len = binaryStr.length;
              bytes = new Uint8Array(len);
              for (let i = 0; i < len; i++) {
                bytes[i] = binaryStr.charCodeAt(i);
              }
            } else {
              const response = isProtectedDriveUrl(fetchUrl)
                ? await fetchAuthenticatedApi(fetchUrl, { cache: "no-store" })
                : await fetch(fetchUrl, { cache: "no-store" });
              if (!response.ok) {
                throw new Error(`HTTP status: ${response.status}`);
              }
              const contentType = response.headers.get("content-type") || "";
              if (contentType.includes("text/html")) {
                throw new Error("HTML response received instead of PDF");
              }
              const buffer = await response.arrayBuffer();
              if (buffer.byteLength === 0) {
                throw new Error("Received empty file bytes");
              }
              bytes = new Uint8Array(buffer);
            }
          }

          if (bytes && bytes.length >= 4) {
            if (
              bytes[0] === 0x25 &&
              bytes[1] === 0x50 &&
              bytes[2] === 0x44 &&
              bytes[3] === 0x46
            ) {
              return {
                bytes,
                templateKey,
                sourceType: "writable_pdf",
                fileCategory: src.fileCategory,
                fileName: src.fileName,
                isStaffCustomPdf: src.fileCategory === "staff_pdf",
                ...(src.staffUid ? { staffUid: src.staffUid } : {}),
                ...(src.staffName ? { staffName: src.staffName } : {}),
              };
            } else {
              throw new Error("Invalid PDF header (must start with %PDF)");
            }
          }
        } catch (primaryErr: any) {
          console.warn(
            `[PDF Resolve] Candidate PDF source failed for '${templateKey}':`,
            primaryErr
          );
          fallbackReason = primaryErr?.message || String(primaryErr);
        }
      }
    }
  } catch (err: any) {
    console.warn(`[PDF Resolve] Firestore fetch error for template '${templateKey}':`, err);
    fallbackReason = err?.message || String(err);
  }

  // 2. Try built-in fallback PDF if canonical key or present in pdfTemplateRegistry
  const registryEntry = pdfTemplateRegistry.find((t) => t.templateKey === templateKey);
  const candidateBuiltInUrls: string[] = [];
  if (isCanonical && builtInUrl) candidateBuiltInUrls.push(builtInUrl);
  if (registryEntry?.pdfPath && !candidateBuiltInUrls.includes(registryEntry.pdfPath)) {
    candidateBuiltInUrls.push(registryEntry.pdfPath);
  }

  for (const bUrl of candidateBuiltInUrls) {
    try {
      const response = await fetch(`${bUrl}${bUrl.includes('?') ? '&' : '?'}v=${Date.now()}`, { cache: "no-store" });
      if (response.ok) {
        const buffer = await response.arrayBuffer();
        if (buffer.byteLength >= 4) {
          const bytes = new Uint8Array(buffer);
          if (bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46) {
            return {
              bytes,
              templateKey,
              sourceType: "built_in",
              fileName: bUrl.split("/").pop() || `${templateKey}.pdf`,
              fallbackReason,
            };
          }
        }
      }
    } catch (fallbackErr: any) {
      console.warn(`[PDF Resolve] Built-in fallback fetch failed from '${bUrl}':`, fallbackErr);
    }
  }

  // 3. Do not create blank PDF! Throw explicit error as required.
  console.error(`[PDF Resolve] Failed to resolve any valid PDF bytes for '${templateKey}'`);
  throw new Error("원본 서식 PDF를 불러오지 못했습니다.");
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

  // 4. Exact unambiguous legacy alias & pdfTemplateRegistry displayName/titleKo match
  const namesToCheck = [item.text, item.name, matchedTemplate?.name, matchedTemplate?.displayName, matchedTemplate?.titleKo].filter(Boolean) as string[];
  for (const rawName of namesToCheck) {
    const cleanName = rawName.replace(/\s+/g, "").toLowerCase();
    if (cleanName === "일반위임장" || cleanName === "위임장(일반)" || cleanName === "위임장(일반행정용)") return "warrant_general";
    if (
      cleanName === "출입국민원대행위임장" ||
      cleanName === "출입국위임장" ||
      cleanName === "위임장(출입국)" ||
      cleanName === "위임장(출입국민원대행용)" ||
      cleanName === "출입국민원대행위임장(출입국)"
    ) return "warrant_immigration";
    if (
      cleanName === "대행업무확인서" ||
      cleanName === "대행업무수행확인서" ||
      cleanName === "대행업무수행확인"
    ) return "agency_confirmation";
    if (cleanName === "위임계약서" || cleanName === "행정업무위임계약서") return "delegation_contract";
    if (
      cleanName === "거주숙소제공확인서" ||
      cleanName === "거주·숙소제공확인서" ||
      cleanName === "거주/숙소제공확인서" ||
      cleanName === "거주숙소제공확인" ||
      cleanName === "거주·숙소제공확인" ||
      cleanName === "거주/숙소제공확인"
    ) return "residence_provider";
    if (
      cleanName === "통합신청서" ||
      cleanName === "통합신청서(신고서)"
    ) return "integrated_application";
  }

  return null;
}
