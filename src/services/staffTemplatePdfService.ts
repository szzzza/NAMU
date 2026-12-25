import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  setDoc,
} from "firebase/firestore";
import { db } from "../firebase";
import { findTemplateDocument } from "./pdfTemplateMappingService";
import { deleteFileFromDrive, uploadTemplateToDrive } from "./googleApiService";
import { STAMP_NONE_VALUE } from "./staffStampService";

export const STAFF_PDFS_SUBCOLLECTION = "staff_pdfs";

export interface StaffTemplatePdfRecord {
  staffUid: string;
  staffName?: string;
  fileName: string;
  mimeType: "application/pdf";
  driveFileId: string;
  driveFolderId?: string;
  fileData?: string;
  fileSize?: number;
  updatedAt: string;
  updatedBy: string;
  updatedByName?: string;
}

export type StaffTemplatePdfMap = Record<string, StaffTemplatePdfRecord>;

/**
 * Office / administrative agent / representative binding keys that must NOT be
 * written on top of a staff member's individual pre-printed PDF.
 * Customer data, dates, amounts, delegated matters, stamps, and customer signatures
 * remain untouched.
 */
export const OFFICE_AGENT_BINDING_KEYS_BY_TEMPLATE: Record<string, ReadonlySet<string>> = {
  warrant_general: new Set([
    "std_delegateeName",
    "std_delegateeBirthDate",
    "std_relationToDelegator",
    "std_delegateeAddress_multi",
    "std_delegateeAddress_single",
    "std_delegateePhone",
  ]),
  warrant_immigration: new Set([
    "imm_delegateeName1",
    "imm_delegateeName2",
    "imm_delegateeBirthDate",
    "imm_delegateePhone",
    "imm_delegateeAddress",
    "imm_relationToDelegator",
  ]),
  delegation_contract: new Set([
    "eulName",
    "eulRepresentative",
    "eulName_sign_withRep",
    "eulRepresentative_sign",
    "eulName_erase_sign_noRep",
    "eulName_sign_noRep",
    "eulAddress",
  ]),
};

/**
 * Keys that represent boolean whiteout/erase rectangles over pre-printed office text
 * (must be false when using an individual PDF so nothing is erased).
 */
const OFFICE_AGENT_BOOLEAN_KEYS = new Set([
  "eulName_erase_sign_noRep",
]);

/**
 * Returns a shallow copy of fieldValues with office/agent/representative fields
 * cleared so they are never overlaid (or highlighted) on an individual pre-printed PDF.
 * Does NOT touch customer data, dates, amounts, delegated matters, assigneeStamp, or customerSignature.
 */
export function stripOfficeAndAgentFieldsForStaffPdf(
  templateKey: string,
  fieldValues: Record<string, any>
): Record<string, any> {
  const keys =
    OFFICE_AGENT_BINDING_KEYS_BY_TEMPLATE[templateKey] ||
    new Set(["delegateeName", "staffName", "staffEmail", "staffPhone"]);
  if (!keys || keys.size === 0) return fieldValues;

  const next: Record<string, any> = { ...fieldValues };
  for (const key of keys) {
    if (OFFICE_AGENT_BOOLEAN_KEYS.has(key)) {
      next[key] = false;
    } else if (key in next) {
      next[key] = "";
    }
  }
  return next;
}

export function isOfficeAgentBindingKey(templateKey: string, bindingKey: string): boolean {
  const keys = OFFICE_AGENT_BINDING_KEYS_BY_TEMPLATE[templateKey];
  return !!keys && keys.has(bindingKey);
}

// Simple short-lived in-memory cache per templateDocId so repeated previews stay snappy
// while uploads/replacements/deletions immediately reflect fresh files.
const staffPdfListCache = new Map<string, { data: StaffTemplatePdfMap; ts: number }>();
const CACHE_TTL_MS = 15_000;

export function invalidateStaffTemplatePdfCache(templateDocId?: string): void {
  if (templateDocId) {
    staffPdfListCache.delete(templateDocId);
  } else {
    staffPdfListCache.clear();
  }
}

async function resolveTemplateDocId(templateKeyOrId: string): Promise<string | null> {
  const trimmed = (templateKeyOrId || "").trim();
  if (!trimmed) return null;
  const docInfo = await findTemplateDocument(trimmed);
  return docInfo?.id || null;
}

function normalizeRecord(staffUid: string, raw: any): StaffTemplatePdfRecord | null {
  if (!raw || typeof raw !== "object") return null;
  const driveFileId = String(raw.driveFileId || "").trim();
  if (!driveFileId) return null;
  const fileName = String(raw.fileName || "").trim();
  if (!fileName) return null;
  return {
    staffUid: String(raw.staffUid || staffUid),
    ...(raw.staffName ? { staffName: String(raw.staffName) } : {}),
    fileName,
    mimeType: "application/pdf",
    driveFileId,
    ...(raw.driveFolderId ? { driveFolderId: String(raw.driveFolderId) } : {}),
    fileData:
      raw.fileData && typeof raw.fileData === "string"
        ? raw.fileData
        : `/api/drive-action?action=GET_IMAGE&fileId=${driveFileId}`,
    ...(typeof raw.fileSize === "number" ? { fileSize: raw.fileSize } : {}),
    updatedAt: String(raw.updatedAt || new Date().toISOString()),
    updatedBy: String(raw.updatedBy || ""),
    ...(raw.updatedByName ? { updatedByName: String(raw.updatedByName) } : {}),
  };
}

/**
 * Fetches a single staff member's individual writable PDF for a template.
 * Returns null if none is registered or staffUid is empty / STAMP_NONE_VALUE.
 */
export async function getStaffTemplatePdf(
  templateKeyOrId: string,
  staffUid?: string | null,
  options?: { knownTemplateDocId?: string | null; bypassCache?: boolean }
): Promise<StaffTemplatePdfRecord | null> {
  const normalizedUid = (staffUid || "").trim();
  if (!normalizedUid || normalizedUid === STAMP_NONE_VALUE) return null;

  const docId = options?.knownTemplateDocId || (await resolveTemplateDocId(templateKeyOrId));
  if (!docId) return null;

  if (!options?.bypassCache) {
    const cached = staffPdfListCache.get(docId);
    if (cached && Date.now() - cached.ts < CACHE_TTL_MS) {
      return cached.data[normalizedUid] || null;
    }
  }

  try {
    const snap = await getDoc(doc(db, "document_templates", docId, STAFF_PDFS_SUBCOLLECTION, normalizedUid));
    if (!snap.exists()) return null;
    return normalizeRecord(normalizedUid, snap.data());
  } catch (err) {
    console.warn(`[StaffTemplatePdf] Failed to fetch staff PDF (${docId}/${normalizedUid}):`, err);
    return null;
  }
}

/**
 * Lists all registered individual PDFs for a template document.
 * Safe for all authenticated users (read access is allowed by Firestore rules).
 */
export async function listStaffTemplatePdfs(
  templateKeyOrId: string,
  options?: { knownTemplateDocId?: string | null; bypassCache?: boolean }
): Promise<StaffTemplatePdfMap> {
  const docId = options?.knownTemplateDocId || (await resolveTemplateDocId(templateKeyOrId));
  if (!docId) return {};

  if (!options?.bypassCache) {
    const cached = staffPdfListCache.get(docId);
    if (cached && Date.now() - cached.ts < CACHE_TTL_MS) {
      return { ...cached.data };
    }
  }

  try {
    const snap = await getDocs(collection(db, "document_templates", docId, STAFF_PDFS_SUBCOLLECTION));
    const map: StaffTemplatePdfMap = {};
    snap.forEach((docSnap) => {
      const rec = normalizeRecord(docSnap.id, docSnap.data());
      if (rec) {
        map[docSnap.id] = rec;
      }
    });
    staffPdfListCache.set(docId, { data: map, ts: Date.now() });
    return { ...map };
  } catch (err) {
    console.warn(`[StaffTemplatePdf] Failed to list staff PDFs for '${docId}':`, err);
    return {};
  }
}

/**
 * Uploads (or replaces) a staff member's individual PDF for a template.
 * Admin-only (enforced by Firestore rules via isRoleAdmin()).
 */
export async function saveStaffTemplatePdf(params: {
  templateDocId: string;
  templateCategory: string;
  templateName: string;
  staffUid: string;
  staffName?: string;
  file: File;
  updatedBy: string;
  updatedByName?: string;
  previousDriveFileId?: string;
  onProgress?: (progress: number) => void;
  signal?: AbortSignal;
}): Promise<StaffTemplatePdfRecord> {
  const {
    templateDocId,
    templateCategory,
    templateName,
    staffUid,
    staffName,
    file,
    updatedBy,
    updatedByName,
    previousDriveFileId,
    onProgress,
    signal,
  } = params;

  const trimmedName = (file.name || "").trim();
  const isPdf =
    file.type === "application/pdf" || trimmedName.toLowerCase().endsWith(".pdf");
  if (!isPdf) {
    throw new Error("PDF 파일(.pdf)만 등록할 수 있습니다.");
  }

  const folderTemplateName = `${templateName || "Template"}_개별_${staffName || staffUid}`;
  const driveFile = await uploadTemplateToDrive(
    file,
    templateCategory || "기타",
    folderTemplateName,
    onProgress,
    signal
  );

  if (!driveFile?.id) {
    throw new Error("Google Drive 업로드 결과를 확인하지 못했습니다.");
  }

  const record: StaffTemplatePdfRecord = {
    staffUid,
    ...(staffName ? { staffName } : {}),
    fileName: trimmedName || "staff_template.pdf",
    mimeType: "application/pdf",
    driveFileId: driveFile.id,
    ...(driveFile.folderId ? { driveFolderId: driveFile.folderId } : {}),
    fileData: `/api/drive-action?action=GET_IMAGE&fileId=${driveFile.id}`,
    ...(typeof file.size === "number" ? { fileSize: file.size } : {}),
    updatedAt: new Date().toISOString(),
    updatedBy,
    ...(updatedByName ? { updatedByName } : {}),
  };

  try {
    await setDoc(
      doc(db, "document_templates", templateDocId, STAFF_PDFS_SUBCOLLECTION, staffUid),
      record
    );
  } catch (err) {
    // Best-effort cleanup of newly uploaded Drive file if Firestore save fails
    try {
      await deleteFileFromDrive(driveFile.id);
    } catch {
      // ignore cleanup error
    }
    throw err;
  }

  // Delete previous Drive file after new Firestore record is safely saved
  if (previousDriveFileId && previousDriveFileId !== driveFile.id) {
    try {
      await deleteFileFromDrive(previousDriveFileId);
    } catch (cleanupErr) {
      console.warn("[StaffTemplatePdf] Previous Drive file deletion failed:", cleanupErr);
    }
  }

  invalidateStaffTemplatePdfCache(templateDocId);
  return record;
}

/**
 * Deletes a staff member's individual PDF record and best-effort deletes its Drive file.
 * Admin-only (enforced by Firestore rules via isRoleAdmin()).
 */
export async function deleteStaffTemplatePdf(params: {
  templateDocId: string;
  staffUid: string;
  driveFileId?: string;
}): Promise<void> {
  const { templateDocId, staffUid, driveFileId } = params;
  await deleteDoc(
    doc(db, "document_templates", templateDocId, STAFF_PDFS_SUBCOLLECTION, staffUid)
  );
  if (driveFileId) {
    try {
      await deleteFileFromDrive(driveFileId);
    } catch (err) {
      console.warn("[StaffTemplatePdf] Drive file deletion failed:", err);
    }
  }
  invalidateStaffTemplatePdfCache(templateDocId);
}
