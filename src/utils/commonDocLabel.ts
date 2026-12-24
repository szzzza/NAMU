export const NO_DATE_LABEL = "날짜 없음";

export interface CommonDocLabelInput {
  id?: string;
  customerId?: string;
  documentType?: string;
  documentSide?: string | null;
  uploadedAt?: unknown;
  version?: number;
  status?: string;
  driveFileId?: string;
}

const kstDateFormatter = new Intl.DateTimeFormat("en-US", {
  timeZone: "Asia/Seoul",
  year: "2-digit",
  month: "2-digit",
  day: "2-digit",
});

function parseUploadedAtDate(value: unknown): Date | null {
  if (value === null || value === undefined || value === "") return null;

  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value;
  }

  if (typeof value === "string") {
    const trimmed = value.trim();
    if (!trimmed) return null;
    const d = new Date(trimmed);
    return Number.isNaN(d.getTime()) ? null : d;
  }

  if (typeof value === "number") {
    if (!Number.isFinite(value)) return null;
    const d = new Date(value);
    return Number.isNaN(d.getTime()) ? null : d;
  }

  if (typeof value === "object") {
    const obj = value as Record<string, unknown>;
    if (typeof obj.toDate === "function") {
      try {
        const d = (obj.toDate as () => Date)();
        return d instanceof Date && !Number.isNaN(d.getTime()) ? d : null;
      } catch {
        return null;
      }
    }
    if (typeof obj.seconds === "number") {
      const nanos = typeof obj.nanoseconds === "number" ? obj.nanoseconds : 0;
      const d = new Date(obj.seconds * 1000 + Math.floor(nanos / 1e6));
      return Number.isNaN(d.getTime()) ? null : d;
    }
    if (typeof obj._seconds === "number") {
      const nanos = typeof obj._nanoseconds === "number" ? obj._nanoseconds : 0;
      const d = new Date(obj._seconds * 1000 + Math.floor(nanos / 1e6));
      return Number.isNaN(d.getTime()) ? null : d;
    }
  }

  return null;
}

/**
 * Formats an `uploadedAt` value into a 6-digit YYMMDD date string in Korea Standard Time (Asia/Seoul).
 * Returns `null` when the value is missing or cannot be parsed as a valid date.
 */
export function formatKstYYMMDD(uploadedAt: unknown): string | null {
  const date = parseUploadedAtDate(uploadedAt);
  if (!date) return null;

  const parts = kstDateFormatter.formatToParts(date);
  const year = parts.find((p) => p.type === "year")?.value;
  const month = parts.find((p) => p.type === "month")?.value;
  const day = parts.find((p) => p.type === "day")?.value;

  if (!year || !month || !day) return null;
  return `${year}${month}${day}`;
}

function getIdentityKey(doc: CommonDocLabelInput): string | null {
  if (doc.id) return `id:${doc.id}`;
  if (doc.driveFileId) return `drive:${doc.driveFileId}`;
  return null;
}

function getGroupKey(doc: CommonDocLabelInput, dateKey: string): string {
  const customerKey = (doc.customerId || "").trim();
  const typeKey = (doc.documentType || "").trim();
  let sideKey = "";
  if (typeKey === "alien_registration_card") {
    sideKey =
      doc.documentSide === "front"
        ? "front"
        : doc.documentSide === "back"
          ? "back"
          : "single";
  }
  return `${customerKey}|${typeKey}|${sideKey}|${dateKey}`;
}

function isSameDoc(a: CommonDocLabelInput, b: CommonDocLabelInput): boolean {
  if (a === b) return true;
  if (a.id && b.id) return a.id === b.id;
  if (a.driveFileId && b.driveFileId) return a.driveFileId === b.driveFileId;
  return false;
}

/**
 * Returns the display date label for a common document (passport, ARC, profile_image):
 * - Formatted as `YYMMDD` in KST (Asia/Seoul) based on `uploadedAt`.
 * - Returns `"날짜 없음"` when `uploadedAt` is missing or invalid.
 * - When multiple documents of the same customer and type (and same side for ARC)
 *   are uploaded on the same KST date, appends `-2`, `-3`, ... starting from the second upload.
 */
export function getCommonDocDateLabel(
  target: CommonDocLabelInput | null | undefined,
  allDocs?: CommonDocLabelInput[]
): string {
  if (!target) return NO_DATE_LABEL;

  const targetDateKey = formatKstYYMMDD(target.uploadedAt);
  if (!targetDateKey) return NO_DATE_LABEL;

  if (!allDocs || allDocs.length === 0) {
    return targetDateKey;
  }

  const targetGroupKey = getGroupKey(target, targetDateKey);
  const seenKeys = new Set<string>();
  const group: Array<{ doc: CommonDocLabelInput; timeMs: number }> = [];
  let targetIncluded = false;

  const tryAdd = (candidate: CommonDocLabelInput, isTarget: boolean) => {
    if (!isTarget && candidate.status === "deleted") return;
    const candidateDate = parseUploadedAtDate(candidate.uploadedAt);
    if (!candidateDate) return;
    const candidateDateKey = formatKstYYMMDD(candidateDate);
    if (!candidateDateKey) return;
    if (getGroupKey(candidate, candidateDateKey) !== targetGroupKey) return;

    const idKey = getIdentityKey(candidate);
    if (idKey) {
      if (seenKeys.has(idKey)) return;
      seenKeys.add(idKey);
    } else if (group.some((item) => item.doc === candidate)) {
      return;
    }

    if (isTarget || isSameDoc(candidate, target)) {
      targetIncluded = true;
    }

    group.push({ doc: candidate, timeMs: candidateDate.getTime() });
  };

  for (const doc of allDocs) {
    if (doc) tryAdd(doc, isSameDoc(doc, target));
  }

  if (!targetIncluded) {
    tryAdd(target, true);
  }

  if (group.length <= 1) {
    return targetDateKey;
  }

  group.sort((a, b) => {
    if (a.timeMs !== b.timeMs) return a.timeMs - b.timeMs;
    const vA = typeof a.doc.version === "number" ? a.doc.version : 0;
    const vB = typeof b.doc.version === "number" ? b.doc.version : 0;
    if (vA !== vB) return vA - vB;
    return (a.doc.id || "").localeCompare(b.doc.id || "");
  });

  const idx = group.findIndex((item) => isSameDoc(item.doc, target));
  if (idx <= 0) return targetDateKey;
  return `${targetDateKey}-${idx + 1}`;
}
