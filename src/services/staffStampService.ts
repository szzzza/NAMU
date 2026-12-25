import { PDFDocument, PDFImage } from "pdf-lib";
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  setDoc,
} from "firebase/firestore";
import { db, handleFirestoreError, OperationType } from "../firebase";
import { Task, UserProfile, UserRole } from "../types";
import { PdfFieldMapping } from "../types/pdfMapping";

export const STAFF_STAMPS_COLLECTION = "staff_stamps";
export const STAMP_NONE_VALUE = "__none__";
export const MAX_STAMP_DIMENSION = 400;
export const MAX_STAMP_DATA_URL_LENGTH = 550000;

export interface StaffStampRecord {
  uid: string;
  imageDataUrl: string;
  fileName: string;
  width?: number;
  height?: number;
  updatedAt: string;
  updatedBy: string;
  updatedByName?: string;
}

export type StaffStampMap = Record<string, StaffStampRecord>;

export function canSelectAnyStaffStamp(role?: UserRole | null): boolean {
  return role === "admin" || role === "manager";
}

export function isStampAdminRole(role?: UserRole | null): boolean {
  return role === "admin";
}

/**
 * Checks whether a PDF field mapping targets the staff stamp image slot.
 */
export function isAssigneeStampField(mapping: PdfFieldMapping): boolean {
  const bKey = (mapping.bindingKey || "").trim();
  const fKey = (mapping.fieldKey || "").trim();
  return bKey === "assigneeStamp" || fKey === "assigneeStamp";
}

/**
 * Checks whether a template mapping configuration includes an enabled assigneeStamp field.
 */
export function templateHasAssigneeStampMapping(
  mappings?: PdfFieldMapping[] | null
): boolean {
  if (!mappings || !Array.isArray(mappings)) return false;
  return mappings.some((m) => m.enabled && isAssigneeStampField(m));
}

/**
 * Resolves the default stamp owner UID based strictly on the user's saved role:
 * - employee: always self (profile.uid), regardless of task assignee
 * - manager / admin: task.assignedStaffId if set, otherwise self (profile.uid)
 */
export function resolveDefaultStampOwnerUid(params: {
  profile?: UserProfile | null;
  assignedStaffId?: string | null;
}): string {
  const { profile, assignedStaffId } = params;
  if (!profile?.uid) return STAMP_NONE_VALUE;

  if (!canSelectAnyStaffStamp(profile.role)) {
    return profile.uid;
  }

  const trimmedAssignee = (assignedStaffId || "").trim();
  return trimmedAssignee || profile.uid;
}

/**
 * Resolves the display name of the selected stamp owner.
 * Never falls back to another staff member's name.
 */
export function resolveStampOwnerName(params: {
  ownerUid?: string | null;
  users?: UserProfile[];
  profile?: UserProfile | null;
  task?: Pick<Task, "assignedStaffId" | "assignedStaffName"> | null;
}): string {
  const { ownerUid, users = [], profile, task } = params;
  const uid = (ownerUid || "").trim();
  if (!uid || uid === STAMP_NONE_VALUE) return "";

  const matchedUser = users.find((u) => u.uid === uid);
  if (matchedUser?.displayName?.trim()) {
    return matchedUser.displayName.trim();
  }
  if (profile && profile.uid === uid && profile.displayName?.trim()) {
    return profile.displayName.trim();
  }
  if (task && task.assignedStaffId === uid && task.assignedStaffName?.trim()) {
    return task.assignedStaffName.trim();
  }
  return "";
}

/**
 * Reads a single staff stamp document by staff uid.
 * Safe for employee reading their own stamp and for manager/admin reading any stamp.
 */
export async function getStaffStamp(
  uid: string
): Promise<StaffStampRecord | null> {
  const cleanUid = (uid || "").trim();
  if (!cleanUid || cleanUid === STAMP_NONE_VALUE) return null;

  try {
    const snap = await getDoc(doc(db, STAFF_STAMPS_COLLECTION, cleanUid));
    if (!snap.exists()) return null;
    const data = snap.data() as StaffStampRecord;
    if (!data?.imageDataUrl) return null;
    return {
      ...data,
      uid: data.uid || snap.id,
    };
  } catch (err) {
    handleFirestoreError(
      err,
      OperationType.GET,
      `${STAFF_STAMPS_COLLECTION}/${cleanUid}`
    );
    return null;
  }
}

/**
 * Lists all registered staff stamps. Only callable by manager or admin per firestore.rules.
 */
export async function listAllStaffStamps(): Promise<StaffStampMap> {
  try {
    const snap = await getDocs(collection(db, STAFF_STAMPS_COLLECTION));
    const map: StaffStampMap = {};
    snap.forEach((docSnap) => {
      const data = docSnap.data() as StaffStampRecord;
      if (data?.imageDataUrl) {
        map[docSnap.id] = {
          ...data,
          uid: data.uid || docSnap.id,
        };
      }
    });
    return map;
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, STAFF_STAMPS_COLLECTION);
    return {};
  }
}

/**
 * Loads only the stamps the signed-in staff member is allowed to read:
 * - employee: fetches ONLY staff_stamps/{profile.uid}
 * - manager / admin: fetches all registered stamps
 */
export async function loadAccessibleStaffStamps(
  profile?: UserProfile | null
): Promise<StaffStampMap> {
  if (!profile?.uid) return {};
  if (canSelectAnyStaffStamp(profile.role)) {
    return listAllStaffStamps();
  }
  const own = await getStaffStamp(profile.uid);
  return own ? { [profile.uid]: own } : {};
}

function hasPngSignature(bytes: Uint8Array): boolean {
  return (
    bytes.length >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  );
}

/**
 * Validates that a file is a real PNG image and resizes if larger than MAX_STAMP_DIMENSION
 * while preserving alpha transparency.
 */
export async function processStampPngFile(file: File): Promise<{
  imageDataUrl: string;
  fileName: string;
  width: number;
  height: number;
}> {
  if (!file) {
    throw new Error("도장 이미지 파일을 선택해주세요.");
  }

  const lowerName = (file.name || "").toLowerCase();
  if (file.type !== "image/png" && !lowerName.endsWith(".png")) {
    throw new Error("투명 PNG 파일(.png)만 등록할 수 있습니다.");
  }

  const rawBuffer = await file.arrayBuffer();
  const rawBytes = new Uint8Array(rawBuffer);
  if (!hasPngSignature(rawBytes)) {
    throw new Error("올바른 PNG 이미지 파일이 아닙니다.");
  }

  const objectUrl = URL.createObjectURL(new Blob([rawBytes], { type: "image/png" }));
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error("이미지를 불러오지 못했습니다."));
      el.src = objectUrl;
    });

    const srcW = img.naturalWidth || img.width;
    const srcH = img.naturalHeight || img.height;
    if (!srcW || !srcH) {
      throw new Error("유효하지 않은 이미지 크기입니다.");
    }

    const scale = Math.min(
      1,
      MAX_STAMP_DIMENSION / srcW,
      MAX_STAMP_DIMENSION / srcH
    );
    const outW = Math.max(1, Math.round(srcW * scale));
    const outH = Math.max(1, Math.round(srcH * scale));

    const canvas = document.createElement("canvas");
    canvas.width = outW;
    canvas.height = outH;
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      throw new Error("이미지 처리를 시작할 수 없습니다.");
    }

    // Keep background completely transparent
    ctx.clearRect(0, 0, outW, outH);
    ctx.drawImage(img, 0, 0, outW, outH);

    const imageDataUrl = canvas.toDataURL("image/png");
    if (!imageDataUrl.startsWith("data:image/png;base64,")) {
      throw new Error("PNG 변환에 실패했습니다.");
    }
    if (imageDataUrl.length > MAX_STAMP_DATA_URL_LENGTH) {
      throw new Error(
        "도장 이미지 용량이 너무 큽니다. 더 작은 PNG 파일로 등록해주세요."
      );
    }

    const safeFileName = (file.name || "stamp.png").trim().slice(0, 200);
    return {
      imageDataUrl,
      fileName: safeFileName,
      width: outW,
      height: outH,
    };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

/**
 * Registers or replaces a staff member's stamp image (admin only).
 */
export async function saveStaffStamp(params: {
  uid: string;
  file: File;
  adminProfile: UserProfile;
}): Promise<StaffStampRecord> {
  const { uid, file, adminProfile } = params;
  if (!isStampAdminRole(adminProfile?.role)) {
    throw new Error("도장은 admin 권한만 등록·교체할 수 있습니다.");
  }
  const cleanUid = (uid || "").trim();
  if (!cleanUid || !/^[a-zA-Z0-9_-]{1,128}$/.test(cleanUid)) {
    throw new Error("올바르지 않은 직원 ID입니다.");
  }

  const processed = await processStampPngFile(file);
  const record: StaffStampRecord = {
    uid: cleanUid,
    imageDataUrl: processed.imageDataUrl,
    fileName: processed.fileName,
    width: processed.width,
    height: processed.height,
    updatedAt: new Date().toISOString(),
    updatedBy: adminProfile.uid,
    ...(adminProfile.displayName
      ? { updatedByName: adminProfile.displayName.slice(0, 100) }
      : {}),
  };

  try {
    await setDoc(doc(db, STAFF_STAMPS_COLLECTION, cleanUid), record);
    return record;
  } catch (err) {
    handleFirestoreError(
      err,
      OperationType.WRITE,
      `${STAFF_STAMPS_COLLECTION}/${cleanUid}`
    );
    throw err;
  }
}

/**
 * Deletes a staff member's stamp document (admin only).
 */
export async function deleteStaffStamp(params: {
  uid: string;
  adminProfile: UserProfile;
}): Promise<void> {
  const { uid, adminProfile } = params;
  if (!isStampAdminRole(adminProfile?.role)) {
    throw new Error("도장은 admin 권한만 삭제할 수 있습니다.");
  }
  const cleanUid = (uid || "").trim();
  if (!cleanUid) {
    throw new Error("올바르지 않은 직원 ID입니다.");
  }

  try {
    await deleteDoc(doc(db, STAFF_STAMPS_COLLECTION, cleanUid));
  } catch (err) {
    handleFirestoreError(
      err,
      OperationType.DELETE,
      `${STAFF_STAMPS_COLLECTION}/${cleanUid}`
    );
    throw err;
  }
}

function decodePngDataUrlToBytes(dataUrl: string): Uint8Array {
  const prefix = "data:image/png;base64,";
  if (!dataUrl || !dataUrl.startsWith(prefix)) {
    throw new Error("Invalid PNG data URL");
  }
  const base64 = dataUrl.slice(prefix.length);
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

/**
 * Embeds the selected staff member's transparent PNG stamp into the PDFDocument
 * and assigns it to fieldValues["assigneeStamp"].
 * Never substitutes another staff member's stamp if missing.
 */
export async function injectAssigneeStampIfAvailable(params: {
  pdfDoc: PDFDocument;
  mappingFields: PdfFieldMapping[];
  fieldValues: Record<string, any>;
  ownerUid?: string | null;
  preloadedStamps?: StaffStampMap;
}): Promise<{
  hasStampField: boolean;
  stampRecord: StaffStampRecord | null;
  embedded: boolean;
}> {
  const { pdfDoc, mappingFields, fieldValues, ownerUid, preloadedStamps } =
    params;

  const hasStampField = templateHasAssigneeStampMapping(mappingFields);
  if (!hasStampField) {
    return { hasStampField: false, stampRecord: null, embedded: false };
  }

  const cleanUid = (ownerUid || "").trim();
  if (!cleanUid || cleanUid === STAMP_NONE_VALUE) {
    fieldValues["assigneeStamp"] = null;
    return { hasStampField: true, stampRecord: null, embedded: false };
  }

  let stampRecord: StaffStampRecord | null = null;
  if (preloadedStamps && Object.prototype.hasOwnProperty.call(preloadedStamps, cleanUid)) {
    stampRecord = preloadedStamps[cleanUid] || null;
  } else {
    stampRecord = await getStaffStamp(cleanUid);
  }

  if (!stampRecord?.imageDataUrl) {
    fieldValues["assigneeStamp"] = null;
    return { hasStampField: true, stampRecord: null, embedded: false };
  }

  try {
    const pngBytes = decodePngDataUrlToBytes(stampRecord.imageDataUrl);
    const pdfImage: PDFImage = await pdfDoc.embedPng(pngBytes);
    fieldValues["assigneeStamp"] = pdfImage;
    return { hasStampField: true, stampRecord, embedded: true };
  } catch (err) {
    console.warn("[staffStampService] Failed to embed staff stamp PNG:", err);
    fieldValues["assigneeStamp"] = null;
    return { hasStampField: true, stampRecord, embedded: false };
  }
}
