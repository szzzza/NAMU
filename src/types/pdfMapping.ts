export type PdfFieldAlign = "left" | "center" | "right";

export type PdfFieldType = "text" | "text-array" | "table" | "numbered-list" | "erase" | "check";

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
  lineHeight?: number;       // used for text-array or table
  rowSpacing?: number;       // used for table
  tableColumns?: PdfTableColumn[]; // used for table
  maxWidth?: number;
  maxHeight?: number;
  autoWrap?: boolean;
  wrapOffsetY?: number;
  indentWidth?: number;
  eraseRect?: { width: number; height: number };
  bindingKey?: string;
  isCustom?: boolean;
  isDuplicate?: boolean;
};

export type PdfTemplateMapping = {
  templateKey: string;
  version: number;
  fields: PdfFieldMapping[];
};
