export type OcrStatus =
  | 'not_started'
  | 'pending'
  | 'processing'
  | 'completed'
  | 'failed'
  | 'needs_review';

export interface OcrResult {
  documentType: 'passport' | 'alien_registration_card';
  customerDocumentId: string;
  fields: Record<string, unknown>;
  confidence?: number;
  processedAt?: string;
  engine?: string;
}

export type OcrBox2D = [number, number, number, number]; // [ymin, xmin, ymax, xmax] normalized 0~1000

export interface OcrFieldLocation {
  imageIndex: number; // 0-based index into viewer images
  box_2d: OcrBox2D;   // [ymin, xmin, ymax, xmax] normalized 0~1000
}

export interface PassportOcrData {
  surname?: string;
  givenNames?: string;
  fullName?: string;
  passportNumber?: string;
  nationality?: string;
  birthDate?: string;
  sex?: string;
  passportExpiryDate?: string;
  passportIssueDate?: string;
  passportIssueDateConfidence?: "high" | "medium" | "low";
  passportIssueDateWarnings?: string[];
  mrzRaw?: string;
  mrzValid?: boolean;
  fieldValidation?: Record<string, boolean>;
  fieldConfidence?: Record<string, "high" | "medium" | "low">;
  fieldLocations?: Record<string, OcrFieldLocation>;
  recognitionSource?: "local" | "ai";
  uncertainFields?: string[];
  failureReason?: "mrz_not_found" | "checksum_mismatch" | "auth_error" | "server_error" | "cancelled";
  previewDataUrl?: string;
  previewImages?: string[];
  aiErrorMessage?: string;
}

export function normalizeBox2d(raw: any): OcrBox2D | null {
  if (!Array.isArray(raw) || raw.length !== 4) return null;
  const nums = raw.map((v) => Number(v));
  if (nums.some((n) => !Number.isFinite(n))) return null;
  const clamp = (n: number) => Math.max(0, Math.min(1000, Math.round(n)));
  const ymin = clamp(nums[0]);
  const xmin = clamp(nums[1]);
  const ymax = clamp(nums[2]);
  const xmax = clamp(nums[3]);
  if (ymax <= ymin || xmax <= xmin) return null;
  if (ymax - ymin < 4 || xmax - xmin < 4) return null;
  return [ymin, xmin, ymax, xmax];
}

