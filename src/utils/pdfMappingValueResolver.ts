import { PdfFieldMapping } from "../types/pdfMapping";

/**
 * Resolves the value of a PDF mapping field from the fieldValues dictionary.
 * 
 * Required priority:
 * 1. fieldValues[mapping.fieldKey]
 * 2. fieldValues[mapping.bindingKey], when bindingKey exists
 * 3. undefined
 */
export function resolvePdfMappingValue(
  mapping: PdfFieldMapping,
  fieldValues: Record<string, any>
): any {
  let rawVal: any;
  if (fieldValues[mapping.fieldKey] !== undefined) {
    rawVal = fieldValues[mapping.fieldKey];
  } else if (mapping.bindingKey && fieldValues[mapping.bindingKey] !== undefined) {
    rawVal = fieldValues[mapping.bindingKey];
  } else {
    return undefined;
  }

  if (mapping.type === "check") {
    if (mapping.checkConditionValue !== undefined && mapping.checkConditionValue !== "") {
      const targetVal = String(mapping.checkConditionValue).trim();
      if (typeof rawVal === "boolean") {
        return rawVal;
      }
      if (typeof rawVal === "string") {
        return (
          rawVal.trim() === targetVal ||
          rawVal.trim().toLowerCase() === targetVal.toLowerCase()
        );
      }
      if (Array.isArray(rawVal)) {
        return rawVal.some((item) => String(item).trim() === targetVal);
      }
      return String(rawVal) === targetVal;
    }

    if (typeof rawVal === "boolean") return rawVal;
    if (typeof rawVal === "string") {
      const lower = rawVal.trim().toLowerCase();
      return (
        lower === "true" ||
        lower === "y" ||
        lower === "yes" ||
        lower === "1" ||
        lower === "v" ||
        lower === "o" ||
        lower === "체크"
      );
    }
    return Boolean(rawVal);
  }

  return rawVal;
}
