import {
  DocumentPreviewItem,
  openDocumentPreview,
} from "./documentPreviewStore";

export interface SortablePreviewItem extends DocumentPreviewItem {
  /** Stable identifier used to locate the clicked item after sorting. */
  key?: string;
  /** Optional category/slot metadata used for customer document priority sorting. */
  category?: string;
  docCategory?: string;
  documentType?: string;
  slot?: string;
  /** Optional explicit order fallback when two items share the same rank. */
  sortOrder?: number;
}

/**
 * Customer document priority order:
 *   0: 프로필 사진 (Profile photo / ID photo)
 *   1: 체크리스트 (Checklist)
 *   2: 외국인등록증 (Residence card / ARC / 거소증 / 영주증)
 *   3: 여권 (Passport)
 *   4: 추가 첨부 (Everything else)
 */
export function getCustomerDocumentRank(entry: {
  category?: string;
  docCategory?: string;
  documentType?: string;
  slot?: string;
  name?: string;
}): number {
  const catRaw = [
    entry.category,
    entry.docCategory,
    entry.documentType,
    entry.slot,
  ]
    .filter(Boolean)
    .join(" ")
    .toLowerCase()
    .replace(/[\s_-]+/g, "");
  const nameRaw = (entry.name || "").toLowerCase().replace(/[\s_-]+/g, "");
  const combined = `${catRaw} ${nameRaw}`;

  // 1. Check explicit checklist first
  if (
    catRaw.includes("체크리스트") ||
    catRaw.includes("checklist") ||
    catRaw.includes("구직신청") ||
    nameRaw.includes("체크리스트") ||
    nameRaw.includes("checklist") ||
    nameRaw.includes("구직신청")
  ) {
    return 1;
  }

  // 2. Check photo explicitly before passport (so "여권 사진"/"여권용 사진" ranks as Profile Photo = 0)
  const isProfilePhotoKeyword = (s: string) =>
    s.includes("프로필사진") ||
    s.includes("프로필") ||
    s.includes("증명사진") ||
    s.includes("얼굴사진") ||
    s.includes("표준규격사진") ||
    s.includes("여권사진") ||
    s.includes("여권용사진") ||
    s.includes("profilephoto") ||
    s.includes("idphoto") ||
    s === "profile" ||
    s === "photo";

  if (isProfilePhotoKeyword(catRaw) || isProfilePhotoKeyword(nameRaw)) {
    return 0;
  }

  // 3. Residence card / ARC / 거소증 / 영주증
  if (
    combined.includes("외국인등록증") ||
    combined.includes("등록증") ||
    combined.includes("거소증") ||
    combined.includes("거소신고증") ||
    combined.includes("영주증") ||
    combined.includes("국내거소") ||
    combined.includes("residencecard") ||
    combined.includes("foreignregistration") ||
    catRaw === "arc" ||
    /(?:^|[^a-z])arc(?:[^a-z]|$)/i.test(entry.name || "")
  ) {
    return 2;
  }

  // 4. Passport
  if (combined.includes("여권") || combined.includes("passport")) {
    return 3;
  }

  // 5. Additional attachments
  return 4;
}

/**
 * Converts a Firestore/Drive file record, File object, or pending wrapper into a SortablePreviewItem.
 */
export function toPreviewItemFromFile(
  raw: any,
  overrides?: Partial<SortablePreviewItem>
): SortablePreviewItem {
  if (!raw) {
    return { ...overrides };
  }

  const isNativeFile = typeof File !== "undefined" && raw instanceof File;
  const isNativeBlob = typeof Blob !== "undefined" && raw instanceof Blob;
  const wrappedBlob =
    !isNativeFile && !isNativeBlob && typeof Blob !== "undefined" && raw.file instanceof Blob
      ? raw.file
      : undefined;

  const blob = isNativeFile || isNativeBlob ? raw : raw.blob || wrappedBlob;
  const name =
    overrides?.name ||
    raw.name ||
    raw.fileName ||
    raw.originalName ||
    raw.title ||
    (isNativeFile ? raw.name : wrappedBlob instanceof File ? wrappedBlob.name : undefined);

  const mimeType =
    overrides?.mimeType ||
    raw.mimeType ||
    raw.type ||
    (blob instanceof Blob && blob.type ? blob.type : undefined);

  const driveFileId = overrides?.driveFileId ?? raw.driveFileId ?? undefined;
  const url =
    overrides?.url ??
    (blob
      ? undefined
      : raw.url || raw.data || raw.fileData || raw.webViewLink || undefined);

  const key =
    overrides?.key ||
    raw.key ||
    raw.id ||
    driveFileId ||
    (raw.file instanceof File ? `file:${raw.file.name}:${raw.file.size}:${raw.file.lastModified}` : undefined) ||
    (isNativeFile ? `file:${raw.name}:${raw.size}:${raw.lastModified}` : undefined) ||
    url ||
    name;

  return {
    key,
    name,
    subtitle: overrides?.subtitle ?? raw.subtitle,
    mimeType,
    driveFileId,
    url,
    blob,
    fallbackUrl: overrides?.fallbackUrl ?? raw.webViewLink ?? raw.fallbackUrl,
    downloadOnly:
      overrides?.downloadOnly ??
      (raw.useFor === "download" || raw.downloadOnly === true),
    allowDownload:
      overrides?.allowDownload ??
      (raw.useFor === "preview" ? false : raw.allowDownload !== false),
    category: overrides?.category ?? raw.category,
    docCategory: overrides?.docCategory ?? raw.docCategory,
    documentType: overrides?.documentType ?? raw.documentType,
    slot: overrides?.slot ?? raw.slot,
    sortOrder: overrides?.sortOrder ?? raw.sortOrder,
  };
}

/**
 * Deduplicates preview items while preserving the first occurrence.
 */
export function dedupePreviewItems<T extends SortablePreviewItem>(items: T[]): T[] {
  const seenDriveIds = new Set<string>();
  const seenBlobs = new Set<Blob>();
  const seenUrls = new Set<string>();
  const result: T[] = [];

  for (const item of items) {
    if (!item) continue;
    const hasContent = Boolean(item.driveFileId || item.url || item.blob);
    if (!hasContent) continue;

    if (item.driveFileId) {
      if (seenDriveIds.has(item.driveFileId)) continue;
      seenDriveIds.add(item.driveFileId);
    } else if (item.blob) {
      if (seenBlobs.has(item.blob)) continue;
      seenBlobs.add(item.blob);
    } else if (item.url) {
      const normalizedUrl = item.url.trim();
      if (seenUrls.has(normalizedUrl)) continue;
      seenUrls.add(normalizedUrl);
    }

    result.push(item);
  }

  return result;
}

/**
 * Single shared sorter for ALL customer document previews:
 *   프로필 사진 > 체크리스트 > 외국인등록증 > 여권 > 추가 첨부
 * Within the same rank, preserves relative order (or optional sortOrder).
 */
export function sortCustomerDocuments<T extends SortablePreviewItem>(
  items: T[]
): T[] {
  const deduped = dedupePreviewItems(items);
  return deduped
    .map((item, idx) => ({
      item,
      idx,
      rank: getCustomerDocumentRank(item),
    }))
    .sort((a, b) => {
      if (a.rank !== b.rank) return a.rank - b.rank;
      if (
        typeof a.item.sortOrder === "number" &&
        typeof b.item.sortOrder === "number" &&
        a.item.sortOrder !== b.item.sortOrder
      ) {
        return a.item.sortOrder - b.item.sortOrder;
      }
      return a.idx - b.idx;
    })
    .map(({ item }) => item);
}

/**
 * Finds the index of a clicked target item inside a prepared preview list.
 */
function findTargetIndex(
  sorted: SortablePreviewItem[],
  target?: SortablePreviewItem | string | number
): number {
  if (typeof target === "number") {
    return Math.max(0, Math.min(target, Math.max(0, sorted.length - 1)));
  }
  if (!target) return 0;

  if (typeof target === "string") {
    const idx = sorted.findIndex(
      (item) =>
        item.key === target ||
        item.driveFileId === target ||
        item.url === target ||
        item.name === target
    );
    return idx >= 0 ? idx : 0;
  }

  const idx = sorted.findIndex((item) => {
    if (target.key && item.key && item.key === target.key) return true;
    if (target.driveFileId && item.driveFileId && item.driveFileId === target.driveFileId) {
      return true;
    }
    if (target.blob && item.blob && item.blob === target.blob) return true;
    if (target.url && item.url && item.url === target.url) return true;
    return false;
  });
  return idx >= 0 ? idx : 0;
}

/**
 * Opens the unified preview modal for customer documents using the single shared
 * priority order: 프로필 사진 > 체크리스트 > 외국인등록증 > 여권 > 추가 첨부.
 */
export function openCustomerDocumentPreview(
  items: SortablePreviewItem[],
  target?: SortablePreviewItem | string | number
): void {
  const sorted = sortCustomerDocuments(items);
  if (sorted.length === 0) return;
  const initialIndex = findTargetIndex(sorted, target);
  openDocumentPreview(sorted, initialIndex);
}

/**
 * Opens the unified preview modal for non-customer attachment lists (receipts,
 * guide post attachments, templates, company files, document history, etc.),
 * preserving the exact displayed list order and staying within that list.
 */
export function openDocumentListPreview(
  items: DocumentPreviewItem[],
  targetIndex = 0
): void {
  const valid = items.filter(
    (item) => item && (item.driveFileId || item.url || item.blob)
  );
  if (valid.length === 0) return;
  const clamped = Math.max(0, Math.min(targetIndex, valid.length - 1));
  openDocumentPreview(valid, clamped);
}
