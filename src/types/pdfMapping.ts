export type PdfFieldAlign = "left" | "center" | "right";

export type PdfFieldType = "text" | "text-array" | "table" | "numbered-list" | "erase" | "check" | "image" | "IMAGE";

export type PdfTableColumn = {
  key: string;
  x: number;
  maxWidthChars?: number;
  lineHeight?: number;
  align?: PdfFieldAlign;
  verticalAlign?: "top" | "middle" | "bottom";
};

export type PdfFieldMapping = {
  id: string;
  fieldKey: string;
  pageIndex: number;
  x: number;
  y: number;
  fontSize: number;
  enabled: boolean;
  align?: PdfFieldAlign;
  verticalAlign?: "top" | "middle" | "bottom";
  type?: PdfFieldType;
  width?: number;            // image rect width
  height?: number;           // image rect height
  lineHeight?: number;       // used for text-array or table
  rowSpacing?: number;       // used for table
  tableColumns?: PdfTableColumn[]; // used for table
  maxWidth?: number;
  maxHeight?: number;
  autoWrap?: boolean;
  wrapOffsetY?: number;
  indentWidth?: number;
  eraseRect?: { width: number; height: number };
  imageRect?: { width: number; height: number };
  bindingKey?: string;
  checkConditionValue?: string;
  checkStyle?: "check" | "circle" | "cross" | "box";
  isCustom?: boolean;
  isDuplicate?: boolean;
  labelKo?: string;
  isCustomInput?: boolean;
  aiSuggested?: boolean;
  aiConfidence?: "high" | "medium" | "low";
  aiReason?: string;
};

export interface PdfSignatureUsage {
  customerId: string;
  signatureFileId: string;
  signatureVersion: number;
  capturedAt: string;
  usedAt: string;
  templateId?: string;
  templateVersionId?: string;
}

export type PdfTemplateMapping = {
  templateKey: string;
  version: number;
  fields: PdfFieldMapping[];
};

export type PdfTemplateVersionStatus = "draft" | "needs_review" | "active" | "archived";

export interface PdfPageDimension {
  pageIndex: number;
  width: number;
  height: number;
  rotation?: number;
}

export interface PdfSourceInfo {
  fileType: "drive" | "builtin" | "storage" | "data_url";
  fileName: string;
  driveFileId?: string;
  driveFolderId?: string;
  fileData?: string;
  webViewLink?: string;
  pageCount: number;
  pageDimensions?: PdfPageDimension[];
  fileSize?: number;
  uploadedAt: string;
  uploadedBy: string;
  uploadedByName?: string;
}

export interface PdfTemplateVersion {
  id: string; // e.g. "v1", "v2", or specific version ID
  templateId: string;
  versionNumber: number;
  status: PdfTemplateVersionStatus;
  isMappingConfirmed: boolean;
  confirmedAt?: string | null;
  confirmedBy?: string | null;
  confirmedByName?: string | null;
  activatedAt?: string | null;
  activatedBy?: string | null;
  activatedByName?: string | null;
  pdfSource: PdfSourceInfo;
  mapping: PdfTemplateMapping;
  pageCount: number;
  memo?: string;
  changeSummary?: string;
  baseVersionId?: string | null;
  baseVersionNumber?: number | null;
  isProtected?: boolean;
  createdAt: string;
  createdBy: string;
  createdByName?: string;
  updatedAt: string;
  updatedBy: string;
}

export interface DocumentTemplateVersionMeta {
  versionManagementEnabled?: boolean;
  activeVersionId?: string | null;
  activeVersionNumber?: number | null;
  latestVersionNumber?: number;
  hasPendingReviewVersion?: boolean;
  versionCount?: number;
  activeVersionMapping?: PdfTemplateMapping | null;
  activeVersionPdfSource?: PdfSourceInfo | null;
}
