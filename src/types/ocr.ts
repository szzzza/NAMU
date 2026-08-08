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
}
