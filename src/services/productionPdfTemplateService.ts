import { findTemplateDocument, getTemplateVersion } from "./pdfTemplateMappingService";
import { pdfTemplateRegistry } from "../config/pdfTemplateRegistry";
import { fetchAuthenticatedApi, isProtectedDriveUrl } from "../utils/apiAuthClient";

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
 * Resolves the production PDF source for a templateKey.
 * First tries to load the active version's or uploaded '작성용 PDF' if available, otherwise falls back to built-in PDF.
 * Never creates or returns a blank PDF. Throws an explicit error if original PDF bytes cannot be loaded.
 */
export async function resolveProductionPdfSource(
  templateKey: string,
  targetVersionId?: string
): Promise<ResolvedPdfSource> {
  const isCanonical = !!BUILTIN_PDF_URLS[templateKey];
  const builtInUrl = BUILTIN_PDF_URLS[templateKey] || `/contract/${templateKey}.pdf`;
  const builtInName = builtInUrl.split("/").pop() || `${templateKey}.pdf`;

  let fallbackReason: string | undefined;

  try {
    const docInfo = await findTemplateDocument(templateKey);
    if (docInfo && docInfo.data) {
      const data = docInfo.data;

      // 1. Determine target/active version PDF source
      let targetPdfSource: any = null;
      const versionIdToLoad = targetVersionId || (data.versionManagementEnabled ? data.activeVersionId : null);

      if (versionIdToLoad) {
        try {
          const verDoc = await getTemplateVersion(templateKey, versionIdToLoad);
          if (verDoc && verDoc.pdfSource) {
            targetPdfSource = verDoc.pdfSource;
          }
        } catch (verErr) {
          console.warn(`[PDF Resolve] Failed to load version ${versionIdToLoad} for template '${templateKey}':`, verErr);
        }
      }

      if (!targetPdfSource && data.activeVersionPdfSource) {
        targetPdfSource = data.activeVersionPdfSource;
      }

      if (!targetPdfSource) {
        const writePdfFile = data.files?.find((f: any) => f.fileCategory === "write_pdf");
        const standardPdfFile = data.files?.find((f: any) => f.fileCategory === "pdf");
        const fileToUse = writePdfFile || standardPdfFile || data.files?.[0];
        if (fileToUse) {
          targetPdfSource = {
            fileName: fileToUse.fileName || "uploaded_write.pdf",
            driveFileId: fileToUse.driveFileId,
            fileData: fileToUse.fileData,
            fileType: fileToUse.driveFileId ? "drive" : "data_url",
          };
        } else if (data.fileData || data.driveFileId) {
          targetPdfSource = {
            fileName: data.fileName || "uploaded.pdf",
            driveFileId: data.driveFileId,
            fileData: data.fileData,
            fileType: data.driveFileId ? "drive" : "data_url",
          };
        }
      }

      const sourcesToTry: { url?: string; dataUrl?: string }[] = [];
      const writePdfName = targetPdfSource?.fileName || data.fileName || `${templateKey}.pdf`;

      if (targetPdfSource) {
        if (targetPdfSource.driveFileId) {
          sourcesToTry.push({ url: `/api/drive-action?action=GET_IMAGE&fileId=${targetPdfSource.driveFileId}` });
        }
        if (targetPdfSource.fileData) {
          sourcesToTry.push({ dataUrl: targetPdfSource.fileData });
        }
        if (targetPdfSource.url || targetPdfSource.fileUrl || targetPdfSource.originalPdfUrl) {
          sourcesToTry.push({ url: targetPdfSource.url || targetPdfSource.fileUrl || targetPdfSource.originalPdfUrl });
        }
      }

      if (data.files && Array.isArray(data.files)) {
        for (const f of data.files) {
          if (f.driveFileId) sourcesToTry.push({ url: `/api/drive-action?action=GET_IMAGE&fileId=${f.driveFileId}` });
          if (f.fileData) sourcesToTry.push({ dataUrl: f.fileData });
          if (f.fileUrl || f.url || f.originalPdfUrl) sourcesToTry.push({ url: f.fileUrl || f.url || f.originalPdfUrl });
        }
      }
      if (data.driveFileId) sourcesToTry.push({ url: `/api/drive-action?action=GET_IMAGE&fileId=${data.driveFileId}` });
      if (data.fileData) sourcesToTry.push({ dataUrl: data.fileData });
      if (data.fileUrl || data.originalPdfUrl) sourcesToTry.push({ url: data.fileUrl || data.originalPdfUrl });

      // Deduplicate candidate sources
      const seen = new Set<string>();
      const uniqueSourcesToTry = sourcesToTry.filter(s => {
        const key = s.dataUrl ? `data:${s.dataUrl.slice(0, 80)}_${s.dataUrl.length}` : `url:${s.url}`;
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
              const base64Str = base64Idx !== -1 ? rawData.substring(base64Idx + 8) : rawData.replace(/^data:[^;]*;?/, "");
              const binaryStr = atob(base64Str);
              const len = binaryStr.length;
              bytes = new Uint8Array(len);
              for (let i = 0; i < len; i++) {
                bytes[i] = binaryStr.charCodeAt(i);
              }
            } else if (rawData.startsWith("http") || rawData.startsWith("/")) {
              const res = isProtectedDriveUrl(rawData)
                ? await fetchAuthenticatedApi(rawData)
                : await fetch(rawData);
              if (!res.ok) throw new Error(`HTTP status: ${res.status}`);
              const buf = await res.arrayBuffer();
              bytes = new Uint8Array(buf);
            }
          } else if (src.url) {
            const fetchUrl = src.url.startsWith("data:")
              ? src.url
              : `${src.url}${src.url.includes('?') ? '&' : '?'}v=${Date.now()}`;

            if (fetchUrl.startsWith("data:")) {
              const base64Idx = fetchUrl.indexOf(";base64,");
              const base64Str = base64Idx !== -1 ? fetchUrl.substring(base64Idx + 8) : fetchUrl.replace(/^data:[^;]*;?/, "");
              const binaryStr = atob(base64Str);
              const len = binaryStr.length;
              bytes = new Uint8Array(len);
              for (let i = 0; i < len; i++) {
                bytes[i] = binaryStr.charCodeAt(i);
              }
            } else {
              const response = isProtectedDriveUrl(fetchUrl)
                ? await fetchAuthenticatedApi(fetchUrl)
                : await fetch(fetchUrl);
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
            if (bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46) {
              return {
                bytes,
                templateKey,
                sourceType: "writable_pdf",
                fileName: writePdfName,
              };
            } else {
              throw new Error("Invalid PDF header (must start with %PDF)");
            }
          }
        } catch (primaryErr: any) {
          console.warn(`[PDF Resolve] Candidate PDF source failed for '${templateKey}':`, primaryErr);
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
      const response = await fetch(`${bUrl}${bUrl.includes('?') ? '&' : '?'}v=${Date.now()}`);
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
